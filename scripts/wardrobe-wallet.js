(() => {
  'use strict';

  const canManageCosmetics = (scope, roster) => roster
    ? !roster.closedAt && roster.memberIds?.includes(scope.uid)
      && (roster.hostId === scope.uid || roster.adminPermissions?.[scope.uid]?.cosmetics === true)
    : !!(scope?.host || scope?.manageCosmetics);

  const funds = wallet => wallet.opening + wallet.earned - wallet.spent;
  const booksKey = title => 'b~' + title.trim().toLowerCase().replace(/\s+/g, ' ').replace(/%/g, '%25').replace(/\//g, '%2f');
  const marks = (position, pages) => Math.floor(position / (pages * 250));
  const completion = pages => pages < 100 ? 25 : pages < 200 ? 75 : pages < 400 ? 150 : pages < 600 ? 200 : pages < 800 ? 250 : 300;
  const barTokens = xp => {
    const bars = xp < 100 ? 0 : xp < 225 ? 1 : xp < 375 ? 2 : xp < 550 ? 3 : 4 + Math.floor((xp - 550) / 200);
    return bars < 8 ? [0, 10, 25, 50, 80, 115, 155, 200][bars] : 250 + (bars - 8) * 50;
  };

  function connect({db, doc, getDocFromServer, collection, query, where, limit, getDocs, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp, currentScope}) {
    let enrollment = false, purchases = false, unlockUid = '', behemoth = false;
    let pilotUid = '';
    const soloModes = new Map();
    const soloModeKey = scope => scope.uid + '/' + scope.adventure;
    const protectedSolo = scope => enabled && !!scope && !scope.group && soloModes.get(soloModeKey(scope)) !== 'legacy';
    let enabled = localStorage.getItem('wc-protected-wallets') === 'v1';
    async function configure(uid) {
      if (uid && uid !== unlockUid) {
        unlockUid = uid;
        behemoth = false;
        getDocFromServer(unlockRef(uid)).then(snap=>{
          if(unlockUid===uid){behemoth=snap.exists();document.dispatchEvent(new Event('wc:wardrobe-unlock'));}
        }).catch(()=>{});
      }
      pilotUid = '';
      try {
        const config = (await getDocFromServer(doc(db, 'wcWardrobeSettings', 'cutover'))).data();
        enrollment = config?.enroll === true;
        purchases = config?.purchases === true;
        if (config?.enabled && !enabled) {
          enabled = true;
          localStorage.setItem('wc-protected-wallets', 'v1');
          document.dispatchEvent(new Event('wc:wardrobe-ready'));
        }
        if (uid && enrollment) {
          const account = await getDocFromServer(wallet({id:'s~'+uid}));
          if (uid === unlockUid && account.exists()) pilotUid = uid;
        }
      } catch { enrollment = false; purchases = false; }
    }
    const zero = (uid, adventure, group, initialCreature, createdBy, slot) => ({uid, adventure, group, initialCreature, createdBy, slot, opening: 0, earned: 0, spent: 0,
      revision: 0, source: '', product: '', stage: 'open', provenance: 'new'});

    const unlockRef = uid => doc(db,'wcWardrobeUnlocks',uid);
    const wallet = scope => doc(db, 'wcWardrobeWallets', scope.id);
    const sourceKey = (scope,creature=scope.creature) => scope.group?creature:scope.adventure+'~'+creature;
    const source = (scope, creature = scope.creature) => doc(wallet(scope), 'sources', sourceKey(scope,creature));
    const appearance = scope => doc(wallet(scope),'appearance',sourceKey(scope));
    const soloAdventure = (uid,id) => doc(wallet({id:'s~'+uid}),'soloAdventures',id);
    const decor = scope => doc(wallet(scope),'decor',scope.group?'current':scope.adventure);
    const bookKey = (scope,title) => scope.adventure+'~'+booksKey(title);
    const grant = (uid, product) => doc(db, 'wcWardrobeGrants', uid + '~' + product);
    const group = scope => doc(db, 'wcGroups', scope.group);
    const same = (scope, active) => active && scope.uid === active.uid && scope.id === active.id && scope.adventure === active.adventure && scope.creature === active.creature;
    const check = scope => {
      if (!same(scope, currentScope())) throw Error('The account, adventure or companion changed.');
    };
    const guarded = async (scope, work, enrollNew = false) => {
      if (enabled && enrollNew) await enroll(scope, scope.newAdventure, false);
      for (let attempt=0;attempt<3;attempt++) {
        let revision;
        try {
          const outcome=await runTransaction(db,async tx=>{
            check(scope);
            const account=(await tx.get(wallet(scope))).data();
            if(!account){
              if(enabled&&enrollNew&&scope.newAdventure)throw Error('Wallet enrollment is still in progress. Please retry.');
              if (enrollNew && !scope.group) soloModes.set(soloModeKey(scope),'legacy');
              return {legacy:true};
            }
            revision=account.revision;
            if(enrollNew&&!scope.group){
              const adventure=(await tx.get(soloAdventure(scope.uid,scope.adventure))).data();
              if(!adventure){
                soloModes.set(soloModeKey(scope),'legacy');
                return {legacy:true};
              }
              soloModes.set(soloModeKey(scope),'protected');
              if(adventure.stage!=='active')throw Error('This adventure has been deleted.');
            }
            const result=await work(tx,account);
            check(scope);
            return result;
          });
          check(scope);
          return outcome;
        } catch(error) {
          // A conflicting atomic write can be ruled against the newer wallet before
          // Firestore labels it a retry. Retry only on proof of a committed revision.
          if(error.code!=='permission-denied'||attempt===2||!Number.isInteger(revision))throw error;
          check(scope);
          const latest=await getDocFromServer(wallet(scope)).catch(()=>null);
          if(!(latest?.data()?.revision>revision))throw error;
        }
      }

    };

    async function certify(scope) {
      if (behemoth || !scope?.host || scope.species !== 'leviathan') return;
      try {
        const certified=await guarded(scope,async tx=>{
          const ref=unlockRef(scope.uid);
          if (!(await tx.get(ref)).exists()) tx.set(ref,{wallet:scope.id,creature:sourceKey(scope)});
          return true;
        });
        if (certified===true&&unlockUid===scope.uid) {
          behemoth=true;
          document.dispatchEvent(new Event('wc:wardrobe-unlock'));
        }
      } catch {}
    }
    function soloHappiness(source,now) {
      const last=source.updated?.toMillis?source.updated.toMillis():source.updated;
      return Math.max(0,source.happy-Math.max(0,now-last));
    }
    function credit(tx, scope, account, old, xp, changes, creature = scope.creature) {
      tx.update(source(scope, creature), {xp, ...changes});
      const delta = barTokens(xp) - barTokens(old.xp);
      if (delta) tx.update(wallet(scope), {earned: account.earned + delta, revision: account.revision + 1, source: sourceKey(scope,creature)});
      return delta;
    }

    function settle(scope, creature) {
      if (!enabled || !scope.group) return Promise.resolve();
      if (!creature) return getDocs(collection(wallet(scope), 'sources')).then(async result => {
        for (const entry of result.docs) await settle(scope, entry.id);
      });
      return guarded(scope, async (tx, account) => {
        const old = (await tx.get(source(scope, creature))).data();
        if (!old) return;
        const root = ['wcGroups', scope.group];
        const care = (await tx.get(doc(db, ...root, 'companionCare', creature))).data()?.earned;
        const reading = (await tx.get(doc(db, ...root, 'readingRewards', creature))).data()?.xp || 0;
        if (care < old.careAt || reading < old.readAt) throw Error('Companion reward history needs review.');
        const xp = old.xpAt + care - old.careAt + reading - old.readAt;
        if (xp > old.xp) credit(tx, scope, account, old, xp, {}, creature);
      });
    }

    let sharedTimer, sharedVersion;
    function sharedUpdated(care, reading) {
      const scope = currentScope();
      if (!enabled || !scope?.group || !scope.host || !care) return;
      const key = [scope.uid,scope.id,scope.creature,care.earned,reading?.xp || 0].join('/');
      if (sharedVersion === key) return;
      sharedVersion = key;
      clearTimeout(sharedTimer);
      sharedTimer = setTimeout(() => {
        if (!same(scope,currentScope())) return;
        settle(scope,scope.creature).then(() => {
          if(reading?.completed>=10&&care.happiness>=777600000)certify(scope);
        }).catch(() => {
          if (sharedVersion === key) sharedVersion = '';
        });
      },250);
    }

    async function load(scope) {
      const grants = query(collection(db, 'wcWardrobeGrants'), where('uid', '==', scope.uid));
      const [walletResult, grantsResult, adventureResult] = await Promise.allSettled([
        getDocFromServer(wallet(scope)), getDocs(grants),
        scope.group ? null : getDocFromServer(soloAdventure(scope.uid,scope.adventure))
      ]);
      check(scope);
      const registered = scope.group || adventureResult.status === 'fulfilled' && adventureResult.value.data()?.stage === 'active';
      const account = registered && walletResult.status === 'fulfilled' ? walletResult.value.data() : null;
      return {
        balance: account ? funds(account) : null,
        open: purchases && account?.stage === 'open',
        owned: new Set(grantsResult.status === 'fulfilled' ? grantsResult.value.docs.map(entry => entry.data().product) : [])
      };
    }

    function watchOwned(uid, publish, fail) {
      const grants = query(collection(db, 'wcWardrobeGrants'), where('uid', '==', uid), limit(251));
      return onSnapshot(grants, {includeMetadataChanges:true}, snapshot => {
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          if (snapshot.size > 250) return fail();
          publish(new Set(snapshot.docs.map(entry => entry.data().product)));
        }
      }, fail);
    }

    function buy(scope, product, price) {
      return guarded(scope, async (tx, account) => {
        if (!scope.group && (await tx.get(soloAdventure(scope.uid,scope.adventure))).data()?.stage !== 'active') {
          throw Error('This adventure is not enrolled for purchases.');
        }
        if (!purchases || !canManageCosmetics(scope) || account.stage !== 'open') throw Error('Purchases are unavailable for this adventure.');
        if (!scope.group && window.WheelChildSharedChapter?.exclusive(product)) {
          throw Error('Shared Chapter purchases use a Buddy Read wallet.');
        }
        const receipt = doc(db, 'wcWardrobeReceipts', scope.id + '~' + product);
        if ((await tx.get(receipt)).exists()) return {owned: true};
        if ((await tx.get(grant(scope.uid, product))).exists()) return {owned: true};
        const roster = scope.group ? (await tx.get(group(scope))).data() : null;
        if (scope.group && (!roster || !canManageCosmetics(scope, roster))) throw Error('Shared Shop permission is required.');
        if (funds(account) < price) throw Error('There are not enough tokens.');
        const recipients = roster ? roster.memberIds : [scope.uid];
        tx.set(receipt, {wallet: scope.id, product, price, actor: scope.uid, recipients, newRecipient: scope.uid, at: serverTimestamp()});
        tx.update(wallet(scope), {spent: account.spent + price, product, revision: account.revision + 1});
        tx.set(doc(db, 'wcWardrobePurchaseLinks', scope.uid), {wallet: scope.id, product});
        for (const uid of recipients) tx.set(grant(uid, product), {uid, product});
        return {owned: true};
      });
    }

    function equip(scope, type, product, species) {
      return guarded(scope, async tx => {
        if (!canManageCosmetics(currentScope())) throw Error('Shared Shop permission is required.');
        if (scope.group && !canManageCosmetics(scope, (await tx.get(group(scope))).data() || {})) {
          throw Error('Shared Shop permission is required.');
        }
        if (type === 'aura' || type === 'banner') {
          tx.set(decor(scope), {[type]:product}, {merge:true});
          return;
        }
        const ref = appearance(scope);
        const before = (await tx.get(ref)).data();
        tx.set(ref, {costume: before?.costume || '', backdrop: before?.backdrop || '', [type]: product, species});
      });
    }

    async function discoveredCalf(uid, groups = []) {
      if (!(await getDocFromServer(unlockRef(uid))).exists()) return false;
      const discovered = async id => {
        const sources = collection(db,'wcWardrobeWallets',id,'sources');
        const proof = await getDocsFromServer(query(sources,where('species','==','behemoth'),limit(1)));
        return !proof.empty;
      };
      if (await discovered('s~'+uid).catch(()=>false)) return true;
      for (const groupId of groups) {
        if (await discovered('g~'+groupId).catch(()=>false)) return true;
      }
      return false;
    }

    function icons(uid) {
      const ref = collection(db, 'wcWardrobeGrants');
      return getDocs(query(ref, where('uid', '==', uid))).then(snap => new Set(snap.docs.map(row=>row.data().product)));
    }

    function selectIcon(uid, groupId, product) {
      const ref = groupId ? doc(db, 'wcWardrobeGroupIcons', groupId) : doc(db, 'wcWardrobeProfileIcons', uid);
      return runTransaction(db, async tx => {
        tx.set(ref, {product});
      });
    }

    function watchEmote(scope, receive, onError) {
      const ref = doc(db, 'wcWardrobeSceneEmotes', scope.group);
      let initial = true;
      return onSnapshot(ref, {includeMetadataChanges: true}, snap => {
        if (!same(scope, currentScope()) || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const first = initial;
        initial = false;
        if (snap.exists()) receive(snap.data(), first);
      }, onError);
    }

    function sendEmote(scope, product, currentView) {
      const ref = doc(db, 'wcWardrobeSceneEmotes', scope.group);
      const id = crypto.randomUUID();
      const pressed = Date.now();
      return runTransaction(db, async tx => {
        check(scope);
        const roster = (await tx.get(group(scope))).data();
        const last = (await tx.get(ref)).data();
        if (!currentView()) throw Error('Open the companion scene to send an emote.');
        if (last?.id === id) return;
        if (pressed - (last?.cooldowns?.[scope.uid]?.toMillis() ?? 0) < 3000) {
          throw Error('Wait a moment before sending another emote.');
        }
        const cooldowns = Object.fromEntries(Object.entries(last?.cooldowns || {})
          .filter(([uid]) => roster?.memberIds.includes(uid)));
        cooldowns[scope.uid] = serverTimestamp();
        tx.set(ref, {id, pressed, product, actor: scope.uid, creature: scope.creature,
          at: serverTimestamp(), cooldowns});
      });
    }

    function watchIcon(uid, groupId, publish) {
      const ref = groupId ? doc(db, 'wcWardrobeGroupIcons', groupId) : doc(db, 'wcWardrobeProfileIcons', uid);
      return onSnapshot(ref, {includeMetadataChanges: true}, snap => {
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) publish(snap.data()?.product || '', true);
      }, () => publish('', false));
    }

    async function readFavoriteLook(scope) {
      if (!enabled) return {};
      const [outfit, decoration] = await Promise.all([
        getDocFromServer(appearance(scope)), getDocFromServer(decor(scope))
      ]);
      const worn = outfit.data() || {};
      return {costume:worn.costume,backdrop:worn.backdrop,aura:decoration.data()?.aura};
    }

    async function readOwned(uid) {
      const ref = collection(db,'wcWardrobeGrants');
      const snapshot = await getDocsFromServer(query(ref,where('uid','==',uid),limit(251)));
      if(snapshot.size > 250 || snapshot.metadata.hasPendingWrites) throw Error('Ownership unavailable.');
      return new Set(snapshot.docs.map(row=>row.data().product));
    }

    function watch(scope, publish, publishBalance) {
      if (!enabled) return () => {};
      function subscribe(ref, next, failed = () => next(null)) {
        return onSnapshot(ref, {includeMetadataChanges: true}, snap => {
          if (same(scope, currentScope()) && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites) next(snap.data());
        }, () => {
          if (same(scope, currentScope())) failed();
        });
      }
      const outfit = subscribe(appearance(scope), data => publish({costume:data?.costume || '',backdrop:data?.backdrop || ''}));
      let account, active = !!scope.group;
      const refreshBalance = () => publishBalance(active && account ? funds(account) : null);
      const balance = subscribe(wallet(scope), data => {
        account = data;
        refreshBalance();
      });
      const registration = scope.group ? null : subscribe(soloAdventure(scope.uid,scope.adventure), data => {
        active = data?.stage === 'active';
        soloModes.set(soloModeKey(scope),active ? 'protected' : 'legacy');
        refreshBalance();
      }, () => {
        active = false;
        refreshBalance();
      });
      const decoration = subscribe(decor(scope), data => publish({aura:data?.aura || '',banner:data?.banner || ''}));
      return () => { outfit(); balance(); registration?.(); decoration(); };
    }

    async function soloCare(scope, action) {
      if (!enabled) return {legacy: true};
      let reached=false;
      const result=await guarded(scope, async (tx, account) => {
        const old = (await tx.get(source(scope))).data();
        if (!old) throw Error('This companion is awaiting wallet enrollment.');
        const rule = window.wc287SharedCare.rules[action];
        const prior = old.care[action];
        if (Date.now() - (prior?.toMillis ? prior.toMillis() : prior || 0) < rule.ms) return {xp: 0};
        const changes={action,care:{...old.care,[action]:serverTimestamp()}};
        if (old.species==='leviathan'&&old.updated) {
          // The rules bound this checkpoint to server time. The separate
          // server timestamp remains the authoritative cooldown.
          const at=Date.now();
          const happy=Math.min(864000000,soloHappiness(old,at)+rule.happy[0]*8640000);
          Object.assign(changes,{happy,updated:at});
          reached=old.eligible>=10&&happy>=777600000;
        }
        const tokens = credit(tx, scope, account, old, old.xp + rule.xp, changes);
        return {xp: rule.xp, tokens};
      }, true);
      if(reached)await certify(scope);
      return result;
    }

    const audioTitle=(scope,key)=>doc(wallet(scope),'audioTitles',key);
    const listening=(scope,id)=>doc(db,'wcSoloAudio',scope.uid,'adventures',scope.adventure,'books',id);

    async function soloAudio(scope,id,revision,changes,metadata,title,current) {
      const result=await guarded(scope,async(tx,account)=>{
        const ref=listening(scope,id);
        const prior=(await tx.get(ref)).data();
        if(!current() || (prior?.revision||0)!==revision)throw Error('Listening progress changed. Review it again.');
        if(prior&&!prior.walletKey)return {legacy:true};
        const key=prior?.walletKey||bookKey(scope,title||metadata.title);
        const book=(await tx.get(doc(wallet(scope),'books',key))).data();
        const link=(await tx.get(audioTitle(scope,key))).data();
        if(link && link.id!==id)throw Error('Use the original listening record for this title.');
        if(id.startsWith('listen-')?book:!book||book.done)throw Error('Open the original active read for this title.');
        const retired=(await tx.get(doc(wallet(scope),'retiredBooks',key))).data();
        const audio=window.WheelChildAudiobooks;
        const rewardEligible=(!book||book.start<=book.pages*750)&&(retired?.marks||0)<4;
        const value={...prior,...metadata,...audio.next(prior,changes),walletKey:key,creature:sourceKey(scope),credited:0,rewardEligible};
        if(book){value.printTitle=book.title;value.printPages=book.pages;}
        value.peakMinutes=Math.max(prior?.peakMinutes||0,value.minutes);
        value.meter=audio.advanceMeter(prior,value,{finish:changes.finish,
          eligible:rewardEligible,printFloor:Math.max(book?.marks||0,retired?.marks||0),
          timestamp:serverTimestamp,bonus:book?completion(book.pages):audio.lengthReward(prior?.meter?.length||value.duration).xp});
        const xp=value.meter?.paid||0;
        if(xp){
          const old=(await tx.get(source(scope))).data();
          if(!old)throw Error('Select an enrolled companion first.');
          const update={action:'listen',book:key};
          if(old.species==='leviathan'&&Number.isInteger(old.eligible))update.eligible=old.eligible+Number(!!changes.finish);
          credit(tx,scope,account,old,old.xp+xp,update);
        }
        if(!link)tx.set(audioTitle(scope,key),{id});
        if(!current())throw Error('The active reader changed.');
        tx.set(ref,value);
        return {xp};
      });
      if(result.xp&&changes.finish&&scope.species==='leviathan')await certify(scope);
      return result;
    }

    async function soloBook(scope, event) {
      if (!enabled) return {legacy: true};
      const result = await guarded(scope, async (tx, account) => {
        const key = bookKey(scope,event.title);
        const ref = doc(wallet(scope), 'books', key);
        const book = (await tx.get(ref)).data();
        if (event.type === 'resume') {
          if (!book) return {legacy: true};
          return {started: book.started.toMillis(), pages: book.pages, start: book.start,
            position: book.position, marks: book.marks, done: book.done, attempt:book.attempt};
        }
        if (event.type === 'start') {
          if (book && (!event.restart || event.attempt && event.attempt===book.attempt)) {
            return {started:book.started.toMillis()};
          }
          const retired = (await tx.get(doc(wallet(scope),'retiredBooks',key))).data();
          const initial = event.position > event.pages * 750 ? 0 : marks(event.position, event.pages);
          tx.set(ref, {title: book?.title || event.title, pages: event.pages, start: event.position, position: event.position,
            peak: event.position, marks: Math.max(initial,book?.marks || 0,retired?.marks || 0), started: serverTimestamp(),
            done: false, revision: book ? book.revision + 1 : 0, creature: '',
            ...(event.attempt ? {attempt:event.attempt} : {})});
          return {started: Date.now()};
        }
        if (!book || book.pages !== event.pages) throw Error('This book is awaiting wallet reconciliation.');
        if (event.expectedStart && book.started.toMillis() !== event.expectedStart) throw Error('This read changed on another device.');
        if (book.done) return {done: true, xp: 0};
        const peak = Math.max(book.peak, event.position);
        const eligible = book.start <= book.pages * 750;
        const next = eligible ? Math.max(book.marks, marks(peak, book.pages)) : book.marks;
        const done = event.type === 'finish';
        if (book.position === event.position && !done) return {xp: 0};
        const link=(await tx.get(audioTitle(scope,key))).data();
        const audio=link&&(await tx.get(listening(scope,link.id))).data();
        if(audio && audio.format!=='print')throw Error('Return to pages or percentage before saving.');
        const meter=audio?.meter;
        const floor=Math.max(book.marks,meter?.marks||0);
        const xp = eligible && !(meter?.origin*4>meter?.length*3) ? Math.max(0,next-floor) * 25 + (done ? completion(book.pages) : 0) : 0;
        if (xp) {
          const old = (await tx.get(source(scope))).data();
          if (!old) throw Error('This companion is awaiting wallet enrollment.');
          const changes={action:'read',book:key};
          if(old.species==='leviathan'&&Number.isInteger(old.eligible))changes.eligible=old.eligible+Number(done);
          credit(tx, scope, account, old, old.xp + xp, changes);
        }
        tx.update(ref, {position: event.position, peak, marks: next, done, revision:book.revision+1, creature:sourceKey(scope)});
        return {xp, done};
      }, true);
      if(result.done&&scope.species==='leviathan')await certify(scope);
      if (event.type !== 'start' || result.legacy) return result;
      const ref = doc(wallet(scope),'books',bookKey(scope,event.title));
      const server = (await getDocFromServer(ref)).data();
      check(scope);
      return {started:server.started.toMillis(),marks:server.marks};
    }

    const draftKey = scope => 'wc-solo-reading-drafts-v1:' + scope.uid + ':s~' + scope.uid + '~' + scope.adventure;
    function readDrafts(scope) {
      try { return JSON.parse(localStorage.getItem(draftKey(scope)) || '{}'); } catch { return {}; }
    }
    function saveDrafts(scope, drafts) {
      if (Object.keys(drafts).length) localStorage.setItem(draftKey(scope),JSON.stringify(drafts));
      else localStorage.removeItem(draftKey(scope));
    }
    function hasPending(scope,title) {
      return !!readDrafts(scope)[booksKey(title)];
    }
    function deferSolo(scope,event,started) {
      const drafts = readDrafts(scope);
      const key = booksKey(event.title);
      const prior = drafts[key];
      if (!prior && Object.keys(drafts).length >= 32) return false;
      drafts[key] = {...event, creature:scope.creature,attempt:event.attempt||prior?.attempt||'',

        expectedStart:event.type === 'start' || prior?.localStart ? null : started,
        localStart:event.type === 'start' || !!prior?.localStart};
      try { saveDrafts(scope,drafts); return true; } catch { return false; }
    }

    let syncingDrafts = false;
    async function flushSolo(scope) {
      if (syncingDrafts || !enabled || !scope || scope.group || !navigator.onLine) return 0;
      syncingDrafts = true;
      let remaining = 0;
      try {
        for (const [key,draft] of Object.entries(readDrafts(scope))) {
          check(scope);
          if (draft.creature !== scope.creature) { remaining++; continue; }
          try {
            const saved = await soloBook(scope,{type:'resume',title:draft.title});
            if (draft.localStart) {
              // A commit may have succeeded just before its response was lost.
              // Only the same start intent may reuse that verified start.
              if (draft.attempt && saved.attempt===draft.attempt) {
                if (draft.type!=='start') await soloBook(scope,{...draft,expectedStart:saved.started});
              } else if (draft.type !== 'finish') {
                if (!saved.legacy) { remaining++; continue; }
                const started = await soloBook(scope,{...draft,type:'start',restart:false});
                if (started.legacy) { remaining++; continue; }
              }
            } else {
              if (!draft.expectedStart || saved.started !== draft.expectedStart) { remaining++; continue; }
              const synced = await soloBook(scope,draft);
              if (synced.legacy) { remaining++; continue; }
            }
            const latest = readDrafts(scope);
            if (JSON.stringify(latest[key]) === JSON.stringify(draft)) {
              delete latest[key];
              saveDrafts(scope,latest);
            }
          } catch {
            remaining++;
          }
        }
        return remaining;
      } finally { syncingDrafts = false; }
    }

    async function prepareCapacity(tx, uid, id, kind) {
      const ref = doc(db,'wcWardrobeCapacity',uid);
      const slots = (await tx.get(ref)).data()?.slots || {};
      const candidates = Array.from({length:kind==='s'?10:20},(_,index)=>kind+index);
      let slot = candidates.find(name=>!slots[name]);
      if (!slot) {
        for (const name of candidates) {
          const existing = slots[name];
          if (kind==='s') {
            if ((await tx.get(soloAdventure(uid,existing.split('~')[2]))).data()?.stage==='retired') { slot=name; break; }
          } else {
            const id = existing.slice(2);
            try {
              const roster = (await tx.get(group({group:id}))).data();
              if (roster && (roster.hostId !== uid || roster.closedAt)) { slot=name; break; }
            } catch (error) {
              if (error.code !== 'permission-denied') throw error;
              // Access ends when the host leaves. Their own receipt is still readable.
              const departure = await tx.get(doc(db,'wcGroups',id,'hostDepartures',uid));
              if (departure.exists()) { slot=name; break; }
            }
          }
        }
      }
      if (!slot) throw Error(kind==='s'?'You can have up to 10 active Solo adventures.':'You can host up to 20 active Buddy Reads.');
      return {slot,write:()=>tx.set(ref,{slots:{...slots,[slot]:id},slot,wallet:id})};
    }

    async function prepareGroupEnrollment(tx, id, uid) {
      if (!enrollment || !(await tx.get(wallet({id:'s~'+uid}))).exists()) return;
      const scope = {id:'g~'+id};
      const capacity = await prepareCapacity(tx,uid,scope.id,'b');
      return () => {
        capacity.write();
        tx.set(wallet(scope),zero('','',id,'creature-original',uid,capacity.slot));
      };
    }

    async function retireSolo(uid, adventure) {
      if (!enabled) return;
      const ref = soloAdventure(uid,adventure);
      await runTransaction(db,async tx=>{
        const data = (await tx.get(ref)).data();
        if (data && data.stage!=='retired') tx.update(ref,{stage:'retired'});
      });
    }

    async function prepareSharedSource(tx, id, creature, care) {
      if (!enabled) return;
      const scope = {id:'g~'+id,group:id,creature:creature.id};
      const record = (await tx.get(wallet(scope))).data();
      if (!record) return;
      const early = record.provenance === 'new';
      if (!enrollment || care || !early && !creature.wardrobeNew) return {early};
      const ref = source(scope);
      if ((await tx.get(ref)).exists()) return {early};
      return {
        early,
        write: () => tx.set(ref, {species:creature.species,xp:0,xpAt:0,careAt:0,readAt:0})
      };
    }

    function enroll(scope, newAdventure, select = true) {
      if (!enabled || !scope?.host || scope.group) return Promise.resolve();
      return runTransaction(db, async tx => {
        check(scope);
        const ref = wallet(scope);
        const record = await tx.get(ref);
        if (!record.exists()) return;
        const adventureRef=soloAdventure(scope.uid,scope.adventure);
        const adventure=(await tx.get(adventureRef)).data();
        if(!adventure&&(!enrollment||!newAdventure||scope.creature!=='creature-original'))return;
        if(adventure&&adventure.stage!=='active')throw Error('This adventure has been deleted.');
        const next=source(scope);
        const existing=await tx.get(next);
        if(!existing.exists()&&(!enrollment||adventure&&!scope.newCreature))return;
        if(adventure?.creature===scope.creature&&existing.exists())return;
        if(adventure?.creature&&!select)throw Error('The selected companion changed in another tab. Select it again to continue.');
        const key=scope.id+'~'+scope.adventure;
        const capacity=adventure?null:await prepareCapacity(tx,scope.uid,key,'s');
        check(scope);
        if(capacity){
          capacity.write();
          tx.set(adventureRef,{creature:scope.creature,stage:'active',provenance:'new',slot:capacity.slot});
        }else{
          tx.update(adventureRef,{creature:scope.creature});
        }
        if(!existing.exists()){
          const data={species:scope.species,xp:0,action:'',book:'',care:{pet:0,play:0,feed:0}};
          if(scope.species==='leviathan')Object.assign(data,{eligible:0,happy:864000000,updated:serverTimestamp()});
          tx.set(next,data);
        }
      });
    }

    return {load, readOwned, readFavoriteLook, watch, watchOwned, settle, sharedUpdated, buy, equip, soloCare, soloBook, soloAudio, currentScope, configure, protectedSolo, enroll, prepareGroupEnrollment, retireSolo, prepareSharedSource, deferSolo, flushSolo, hasPending, icons, discoveredCalf, selectIcon, watchIcon, watchEmote, sendEmote, enrollmentEnabled:uid=>enrollment && !!uid && pilotUid===uid, protectedActive:()=>enabled, behemothUnlocked:uid=>uid===unlockUid&&behemoth};
  }

  window.WheelChildWallet = {connect};
})();
