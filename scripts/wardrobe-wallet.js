(() => {
  'use strict';

  const funds = wallet => wallet.opening + wallet.earned - wallet.spent;
  const booksKey = title => 'b~' + title.trim().toLowerCase().replace(/\s+/g, ' ').replace(/%/g, '%25').replace(/\//g, '%2f');
  const marks = (position, pages) => Math.floor(position / (pages * 250));
  const completion = pages => pages < 100 ? 25 : pages < 200 ? 75 : pages < 400 ? 150 : pages < 600 ? 200 : pages < 800 ? 250 : 300;
  const barTokens = xp => {
    const bars = xp < 100 ? 0 : xp < 225 ? 1 : xp < 375 ? 2 : xp < 550 ? 3 : 4 + Math.floor((xp - 550) / 200);
    return bars < 8 ? [0, 10, 25, 50, 80, 115, 155, 200][bars] : 250 + (bars - 8) * 50;
  };

  function connect({db, doc, getDocFromServer, collection, query, where, getDocs, onSnapshot, runTransaction, serverTimestamp, currentScope}) {
    let enrollment = false;
    let enabled = localStorage.getItem('wc-protected-wallets') === 'v1';
    async function configure() {
      try {
        const config = (await getDocFromServer(doc(db, 'wcWardrobeSettings', 'cutover'))).data();
        enrollment = config?.enroll === true;
        if (config?.enabled && !enabled) {
          enabled = true;
          localStorage.setItem('wc-protected-wallets', 'v1');
          document.dispatchEvent(new Event('wc:wardrobe-ready'));
        }
      } catch { enrollment = false; }
    }
    const zero = (uid, adventure, group, initialCreature) => ({uid, adventure, group, initialCreature, opening: 0, earned: 0, spent: 0,
      revision: 0, source: '', product: '', stage: group ? 'closed' : 'open', provenance: 'new'});

    const wallet = scope => doc(db, 'wcWardrobeWallets', scope.id);
    const source = (scope, creature = scope.creature) => doc(wallet(scope), 'sources', creature);
    const appearance = scope => doc(wallet(scope), 'appearance', scope.creature);
    const grant = (uid, product) => doc(db, 'wcWardrobeGrants', uid + '~' + product);
    const group = scope => doc(db, 'wcGroups', scope.group);
    const same = (scope, active) => active && scope.uid === active.uid && scope.id === active.id && scope.creature === active.creature;
    const check = scope => {
      if (!same(scope, currentScope())) throw Error('The account, adventure or companion changed.');
    };
    const guarded = async (scope, work, enrollNew = false) => {
      if (enabled && enrollNew && scope.newAdventure) await enroll(scope, true);
      const outcome = await runTransaction(db, async tx => {
        check(scope);
        const account = (await tx.get(wallet(scope))).data();
        if (!account) {
          if (enabled && enrollNew && scope.newAdventure) throw Error('Wallet enrollment is still in progress. Please retry.');
          return {legacy: true};
        }
        const result = await work(tx, account);
        check(scope);
        return result;
      });
      check(scope);
      return outcome;
    };

    function credit(tx, scope, account, old, xp, changes, creature = scope.creature) {
      tx.update(source(scope, creature), {xp, ...changes});
      const delta = barTokens(xp) - barTokens(old.xp);
      if (delta) tx.update(wallet(scope), {earned: account.earned + delta, revision: account.revision + 1, source: creature});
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
        settle(scope,scope.creature).catch(() => {
          if (sharedVersion === key) sharedVersion = '';
        });
      },250);
    }

    async function load(scope) {
      const grants = query(collection(db, 'wcWardrobeGrants'), where('uid', '==', scope.uid));
      const [walletResult, grantsResult] = await Promise.allSettled([
        getDocFromServer(wallet(scope)), getDocs(grants)
      ]);
      check(scope);
      const account = walletResult.status === 'fulfilled' ? walletResult.value.data() : null;
      return {
        balance: account ? funds(account) : null,
        open: account?.stage === 'open',
        owned: new Set(grantsResult.status === 'fulfilled' ? grantsResult.value.docs.map(entry => entry.data().product) : [])
      };
    }

    function buy(scope, product, price) {
      return guarded(scope, async (tx, account) => {
        if (!scope.host || account.stage !== 'open') throw Error('Purchases are unavailable for this adventure.');
        const receipt = doc(db, 'wcWardrobeReceipts', scope.id + '~' + product);
        if ((await tx.get(receipt)).exists()) return {owned: true};
        if ((await tx.get(grant(scope.uid, product))).exists()) return {owned: true};
        const roster = scope.group ? (await tx.get(group(scope))).data() : null;
        if (scope.group && roster?.hostId !== scope.uid) throw Error('Only the host can spend shared tokens.');
        if (funds(account) < price) throw Error('There are not enough tokens.');
        const recipients = roster ? roster.memberIds : [scope.uid];
        tx.set(receipt, {wallet: scope.id, product, price, actor: scope.uid, recipients, newRecipient: scope.uid, at: serverTimestamp()});
        tx.update(wallet(scope), {spent: account.spent + price, product, revision: account.revision + 1});
        for (const uid of recipients) tx.set(grant(uid, product), {uid, product, wallet: scope.id});
        return {owned: true};
      });
    }

    function equip(scope, type, product, species) {
      return guarded(scope, async tx => {
        if (!scope.host) throw Error('Only the host can change shared appearance.');
        const ref = appearance(scope);
        const before = (await tx.get(ref)).data();
        tx.set(ref, {costume: before?.costume || '', backdrop: before?.backdrop || '', [type]: product, species});
      });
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

    function watchIcon(uid, groupId, publish) {
      const ref = groupId ? doc(db, 'wcWardrobeGroupIcons', groupId) : doc(db, 'wcWardrobeProfileIcons', uid);
      return onSnapshot(ref, {includeMetadataChanges: true}, snap => {
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) publish(snap.data()?.product || '');
      }, () => publish(''));
    }

    function watch(scope, publish, publishBalance) {
      if (!enabled) return () => {};
      function subscribe(ref, next) {
        return onSnapshot(ref, {includeMetadataChanges: true}, snap => {
          if (same(scope, currentScope()) && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites) next(snap.data());
        }, () => {
          if (same(scope, currentScope())) next(null);
        });
      }
      const outfit = subscribe(appearance(scope), data => publish(data || {}));
      const balance = subscribe(wallet(scope), data => publishBalance(data ? funds(data) : null));
      return () => { outfit(); balance(); };
    }

    function soloCare(scope, action) {
      if (!enabled) return {legacy: true};
      return guarded(scope, async (tx, account) => {
        const old = (await tx.get(source(scope))).data();
        if (!old) throw Error('This companion is awaiting wallet enrollment.');
        const rule = window.wc287SharedCare.rules[action];
        const prior = old.care[action];
        if (Date.now() - (prior?.toMillis ? prior.toMillis() : prior || 0) < rule.ms) return {xp: 0};
        const tokens = credit(tx, scope, account, old, old.xp + rule.xp, {action, care: {...old.care, [action]: serverTimestamp()}});
        return {xp: rule.xp, tokens};
      }, true);
    }

    function soloBook(scope, event) {
      if (!enabled) return {legacy: true};
      return guarded(scope, async (tx, account) => {
        const key = booksKey(event.title);
        const ref = doc(wallet(scope), 'books', key);
        const book = (await tx.get(ref)).data();
        if (event.type === 'resume') {
          if (!book) return {legacy: true};
          return {started: book.started.toMillis(), pages: book.pages, start: book.start,
            position: book.position, marks: book.marks, done: book.done};
        }
        if (event.type === 'start') {
          if (book && !event.restart) return {started: book.started.toMillis()};
          const initial = event.position > event.pages * 750 ? 0 : marks(event.position, event.pages);
          tx.set(ref, {title: book?.title || event.title, pages: event.pages, start: event.position, position: event.position,
            peak: event.position, marks: Math.max(initial, book?.marks || 0), started: serverTimestamp(),
            done: false, revision: book ? book.revision + 1 : 0, creature: ''});
          return {started: Date.now()};
        }
        if (!book || book.pages !== event.pages) throw Error('This book is awaiting wallet reconciliation.');
        if (book.done) return {done: true, xp: 0};
        const peak = Math.max(book.peak, event.position);
        const eligible = book.start <= book.pages * 750;
        const next = eligible ? Math.max(book.marks, marks(peak, book.pages)) : book.marks;
        const done = event.type === 'finish';
        if (book.position === event.position && !done) return {xp: 0};
        const xp = eligible ? (next - book.marks) * 25 + (done ? completion(book.pages) : 0) : 0;
        if (xp) {
          const old = (await tx.get(source(scope))).data();
          if (!old) throw Error('This companion is awaiting wallet enrollment.');
          credit(tx, scope, account, old, old.xp + xp, {action: 'read', book: key});
        }
        tx.update(ref, {position: event.position, peak, marks: next, done, revision: book.revision + 1, creature: scope.creature});
        return {xp, done};
      }, true);
    }

    function enrollGroup(tx, id, creature) {
      if (enrollment) tx.set(wallet({id: 'g~'+id}), zero('', '', id, creature));
    }

    function enroll(scope, newAdventure) {
      if (!enrollment || !scope?.host) return Promise.resolve();
      return runTransaction(db, async tx => {
        check(scope);
        const record = await tx.get(wallet(scope));
        if (!record.exists() && (!newAdventure || scope.group)) return;
        if (record.exists() && record.data().initialCreature !== scope.creature) return;
        const newSource = source(scope);
        const prior = record.exists() ? await tx.get(newSource) : null;
        if (prior?.exists()) return;
        if (!record.exists()) tx.set(wallet(scope), zero(scope.uid, scope.adventure, '', scope.creature));
        const data = scope.group ? {xp: 0, xpAt: 0, careAt: 0, readAt: 0}
          : {xp: 0, action: '', book: '', care: {pet: 0, play: 0, feed: 0}};
        tx.set(newSource, data);
        check(scope);
      });
    }

    return {load, watch, settle, sharedUpdated, buy, equip, soloCare, soloBook, currentScope, configure, enroll, enrollGroup, icons, selectIcon, watchIcon, enrollmentEnabled:()=>enrollment, protectedActive:()=>enabled};
  }

  window.WheelChildWallet = {connect};
})();
