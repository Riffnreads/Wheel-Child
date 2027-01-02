/* Reading rewards are derived from committed progress and kept out of personal saves. */
(function () {
  'use strict';

  const emptyState = {revision: 0, wheel: [], winner: '', current: ''};
  const changed = () => new Error('This changed on another device. Review the latest state and try again.');
  const percent = (book, progress) => progress
    ? (progress.mode === 'pages' ? 100 * progress.value / book.pages : progress.value / 10) : 0;
  const amount = (book, mode, value) => value * (mode === 'pages' ? 1000 : book.pages);
  const isActive = book => !!(book?.startedAt && !book.archivedAt && !book.removedAt);
  const isOnHold = book => !!(book?.startedAt && book.archivedAt && !book.removedAt && !book.deletedAt);
  const canMarkDnf = progress => !!(progress && !progress.completedAt &&
    (Object.hasOwn(progress,'start') || progress.revision !== 0 || progress.value !== 0));
  const titleKey = title => 'title-' + title.toLowerCase().replace(/ +/g,' ').replace(/^ | $/g,'')
    .replaceAll('%','%25').replaceAll('/','%2f');
  const rewardEligible = (book, read) => book.rewardEligible===true && (read?.start||0)<=book.pages*750;

  const milestones = (peak, pages) => Math.floor(peak / (pages * 250));
  const completionXP = pages => pages < 100 ? 25 : pages < 200 ? 75 : pages < 400 ? 150
    : pages < 600 ? 200 : pages < 800 ? 250 : 300;
  const evolutionUnits = pages => pages <= 250 ? 1 : pages < 600 ? 2 : pages < 800 ? 3 : 4;
  const bookTitle = title => title.trim().normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
  const sameBookIdentity = (book,title,author) =>
    bookTitle(book.title)===bookTitle(title) && bookTitle(book.author)===bookTitle(author);
  const reAddDetails = book => bookTitle(book.author)
    ? book.title+' by '+book.author+' ('+book.pages+' pages)'
    : book.title+' (Author not set · '+book.pages+' pages)';
  const retainHistory = 'Saved progress, DNF, completed reads, rewards and Lounge discussions stay with the original record.';
  const blankRewards = {xp: 0, completed: 0, units: 0, serial: 0};
  async function bookIdentity(title,author){
    const identity=JSON.stringify([title,author].map(text=>text.trim().normalize('NFC').toLowerCase()));
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
    return Array.from(new Uint8Array(digest),part=>part.toString(16).padStart(2,'0')).join('');
  }


  function rewards(snapshot, ledger, earned, usesReads, evolutionLimit = Infinity) {
    const care = window.wc287SharedCare;
    const current = care.project(snapshot, ledger);
    if (!earned) return current;
    const floor = care.project(earned.baseline, ledger);
    const higher = floor.level > current.level || (floor.level === current.level && floor.xp > current.xp);
    const balance = higher ? floor : current;
    const baseEvolution = current.evolution || floor.evolution;
    const evolutionFloor = floor.evolution || baseEvolution;
    const known = (field, increment) => {
      const values = [baseEvolution?.[field], evolutionFloor?.[field]].filter(Number.isFinite);
      return values.length ? {[field]: Math.max(...values) + increment} : {};
    };
    const total = window.wc287SharedCare.addReward({
      xp: balance.xp, cycle: balance.level - 1, tokens: Math.max(current.tokens, floor.tokens)
    }, earned.xp);
    const evolution = baseEvolution && {
      ...known('progress', usesReads ? earned.completed : earned.units / 2),
      ...known('completed', earned.completed),
      ...known('eligible', earned.completed)
    };
    if (evolution) evolution.progress = Math.min(evolution.progress, evolutionLimit);
    return {...current, xp: total.xp, level: total.cycle + 1, tokens: total.tokens,
      evolution, stage: Math.max(current.stage, floor.stage)};

  }


  function connect({db, doc, collection, query, where, onSnapshot, getDocs, runTransaction, serverTimestamp}, group, uid, isCurrent = () => true) {
    const root = ['wcGroups', group];
    const stateRef = doc(db, ...root, 'readingState', 'current');
    const bookRef = id => doc(db, ...root, 'readingBooks', id);
    const removedTitle = title => doc(db, ...root, 'readingRemovedTitles', titleKey(title));
    const entryRef = id => doc(db,...root,'readingWheelEntries',id);
    const progressRef = book => doc(db, ...root, 'readingProgress', book + '_' + uid);
    const booksRef = collection(db, ...root, 'readingBooks');
    const audioRefList = collection(db, ...root, 'readingAudio');
    const progressRefList = collection(db, ...root, 'readingProgress');
    const watchDocs = (ref, onData, onError, options) => onSnapshot(ref,
      snapshot => onData(snapshot.docs.map(entry => ({...entry.data(options), id: entry.id}))), onError);

    function change(revision, update) {
      return runTransaction(db, async tx => {
        const state = (await tx.get(stateRef)).data();
        if (state?.revision !== revision) throw changed();
        const next = await update(tx, state);
        if(next)tx.update(stateRef, {...next, revision: revision + 1});
      });
    }

    const audioBooks=collection(db,...root,'readingAudioBooks');
    const audioBook=id=>doc(db,...root,'readingAudioBooks',id);
    const listenTitle=name=>doc(db,...root,'readingAudioTitles',titleKey(name));
    const printTitle=name=>doc(db,...root,'readingCanonicalTitles',titleKey(name));
    async function readTitle(tx,title,id) {
      const lock=(await tx.get(printTitle(title))).data();
      if(lock&&lock.book!==id)throw Error('This title already has a saved print record. Open that original read.');
      return !lock;
    }
    async function readAudioTitle(tx,id,title,author) {
      const canonical=await bookIdentity(title,author);
      const [oldAudio,oldPrint,retired,exactPrint]=await Promise.all([
        tx.get(listenTitle(title)),tx.get(printTitle(title)),tx.get(removedTitle(title)),tx.get(bookRef(canonical))
      ]);
      if(oldPrint.exists()||retired.exists()||exactPrint.exists())throw Error('Use the original book or restore the archived read.');
      if(oldAudio.exists()&&oldAudio.data().book!==id)throw Error('Use the original audiobook for this title.');
      return oldAudio.exists();
    }
    function createAudio(tx,id,title,author) {
      tx.set(listenTitle(title),{book:id});
      tx.set(audioBook(id),{title,author,archived:false,revision:1});
    }
    const audioCatalog={
      list:(receive,denied)=>window.WheelChildAudiobooks.watchServer(
        {onSnapshot},audioBooks,snapshot=>receive(snapshot.docs.map(entry=>({id:entry.id,...entry.data()}))),denied),
      add:(id,title,author)=>runTransaction(db,async tx=>{
        const ref=audioBook(id), prior=await tx.get(ref);
        if(!isCurrent()||prior.exists())throw changed();
        if(await readAudioTitle(tx,id,title,author))throw Error('Use the original audiobook for this title.');
        createAudio(tx,id,title,author);
      }),
      // Keep the legacy print current pointer intact. Only consume the actual
      // Wheel winner, with optional removal governed by wheel-list permission.
      startWinner:(id,title,author,wheel,revision,remove)=>change(revision,async(tx,state)=>{
        if(!isCurrent()||state.winner!==wheel)throw changed();
        const [entry,print,currentAudio]=await Promise.all([
          tx.get(entryRef(wheel)),tx.get(bookRef(wheel)),tx.get(audioBook(id))
        ]);
        if(!entry.exists()||print.exists()||!sameBookIdentity(entry.data(),title,author))throw changed();
        const linked=await readAudioTitle(tx,id,title,author);
        if(currentAudio.exists()){
          if(!linked||currentAudio.data().archived||!sameBookIdentity(currentAudio.data(),title,author))
            throw Error('Restore or open the original audiobook first.');
        }else{
          if(linked)throw changed();
          createAudio(tx,id,title,author);
        }
        return {winner:'',wheel:remove?state.wheel.filter(item=>item!==wheel):state.wheel};
      }),
      archive:(book,archived)=>runTransaction(db,async tx=>{
        const ref=audioBook(book.id), prior=(await tx.get(ref)).data();
        if(!isCurrent()||prior?.revision!==book.revision)throw changed();
        tx.update(ref,{archived,revision:prior.revision+1});
      })
    };

    return {
      state(onData, onError) {
        return onSnapshot(stateRef, {includeMetadataChanges: true}, snapshot =>
          onData(snapshot.data() || null, snapshot.metadata?.fromCache === true), onError);
      },
      // A pending removal must not look like a restored book while the timestamp resolves.
      books: (onData, onError) => onSnapshot(booksRef,{includeMetadataChanges:true},snapshot=>
        onData(snapshot.docs.map(entry=>({...entry.data({serverTimestamps:'estimate'}),id:entry.id})),
          !snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites),onError),
      wheelEntries: (onData,onError)=>watchDocs(collection(db,...root,'readingWheelEntries'),onData,onError),
      async enterWheel(revision,title,author,editId,confirmedRecord=null) {
        const normalized=bookTitle(title);
        if(!normalized)throw new Error('Enter a book title.');
        const id=editId||await bookIdentity(title,author);
        return change(revision,async (tx,state)=>{
          if(editId&&!state.wheel.includes(editId))throw changed();
          if(!editId&&state.wheel.length>=30)throw new Error('The Wheel List holds up to 30 books.');
          const load=id=>tx.get(entryRef(id)).then(entry=>entry.data()||
            tx.get(bookRef(id)).then(book=>book.data()));
          const entries=await Promise.all(state.wheel.filter(id=>id!==editId).map(load));
          if(entries.some(entry=>entry&&bookTitle(entry.title)===normalized))
            throw new Error('This title is already on the Wheel List.');
          const ref=entryRef(id);
          const existing=(await tx.get(ref)).data();
          const linked=(await tx.get(bookRef(id))).data();
          const retired=await tx.get(removedTitle(confirmedRecord?.title||title));
          if(confirmedRecord&&retired.data()?.book!==confirmedRecord.id)throw changed();
          if(retired.exists()){
            const originalId=retired.data().book;
            const original=originalId===id?linked:(await tx.get(bookRef(originalId))).data();
            if(original?.deletedAt){
              if(editId||!sameBookIdentity(original,title,author))
                throw new Error('A deleted record reserves this title. Use its original title and author to select it.');
              if(confirmedRecord&&!original.deletedAt.isEqual(confirmedRecord.deletedAt))throw changed();
              if(!bookTitle(original.author)&&!confirmedRecord)
                throw new Error('Select the saved record before queuing this title without an author.');
            }else if(confirmedRecord||!original||!sameBookIdentity(original,title,author)||original.removedAt||editId){
              throw new Error('This title has an earlier record. Check its original details in Bookshelf before adding it to the Wheel.');
            }
            if(state.wheel.includes(originalId))throw new Error('This title is already on the Wheel List.');
            return {wheel:[...state.wheel,originalId]};
          }
          if(linked?.removedAt)throw new Error('Restore this title from Removed books before adding it to the Wheel.');
          if(editId){
            if(!existing&&!linked)throw changed();
            tx.set(ref,{title,author});
            // Advance the list revision without dropping the winner or changing its identity.
            return {};
          }
          if(state.wheel.includes(id))throw new Error('This title is already on the Wheel List.');
          // An off-wheel entry may have been renamed without changing its original ID.
          const prior=existing||linked;
          const target=prior&&bookTitle(prior.title)!==normalized?crypto.randomUUID():id;
          if(!prior||target!==id)tx.set(entryRef(target),{title,author});
          return {wheel:[...state.wheel,target]};
        });
      },
      myListens:(receive,denied)=>window.WheelChildAudiobooks.watchServer(
        {onSnapshot},query(audioRefList,where('uid','==',uid)),snapshot=>receive(snapshot.docs.map(row=>row.data())),denied),
      mine: (onData, onError) => watchDocs(query(progressRefList, where('uid', '==', uid)), onData, onError),
      progress: (book, onData, onError) => watchDocs(query(progressRefList, where('book', '==', book)), onData, onError),
      history: async book => (await getDocs(query(progressRefList,where('book','==',book)))).docs.map(doc=>doc.data()),
      participation: (book,onData,onError)=>watchDocs(
        query(collection(db,...root,'readingParticipation'),where('book','==',book)),onData,onError),
      audio(book,onData,onError){
        return onSnapshot(query(audioRefList,where('book','==',book)),{includeMetadataChanges:true},snapshot=>{
          if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites)
            onData(snapshot.docs.map(entry=>entry.data()));
        },onError);
      },
      async saveAudio(book,revision,changes,standalone=false){
        let attempted,attached=false;
        const news=window.wcBuddyNewsStore;
        let publish=news?.enabled(uid);
        const run=(denied,serial)=>runTransaction(db,async tx=>{
          const record=(await tx.get(standalone?audioBook(book):bookRef(book))).data();
          const ref=doc(db,...root,'readingAudio',book+'_'+uid);
          const previous=(await tx.get(ref)).data();
          const active=standalone?record?.archived===false:isActive(record);
          const held=standalone?record?.archived===true:isOnHold(record);
          const holdToggle=held&&previous?.format==='audio'&&!previous.meter?.done&&typeof changes.paused==='boolean'
            &&changes.paused!==previous.paused&&Object.keys(changes).every(key=>key==='paused'||key==='format')
            &&(!changes.format||changes.format==='audio');
          if(!isCurrent()||(!active&&!holdToggle)||(previous?.revision||0)!==revision)throw changed();
          const audio=window.WheelChildAudiobooks;
          const value={book,uid,...audio.next(previous,changes)};
          const print=standalone?null:(await tx.get(progressRef(book))).data();
          if(print?.completedAt || print?.dnf)throw changed();
          const basis=standalone?audio.lengthReward(record.reference||value.duration):
            {xp:completionXP(record.pages),units:evolutionUnits(record.pages)};
          value.meter=audio.advanceMeter(previous,value,{finish:changes.finish,
            printFloor:print?milestones(print.peak,record.pages):0,
            eligible:standalone||rewardEligible(record,print),timestamp:serverTimestamp,bonus:basis.xp});
          if(value.meter?.paid){
            const pointer=(await tx.get(doc(db,...root,'companionCare','_current'))).data();
            if(!pointer?.careId)throw Error('The host must connect a companion first.');
            const creature=pointer.careId;
            const summary=doc(db,...root,'readingRewards',creature);
            const marker=doc(db,...root,'readingEvolution',book);
            const prior=(await tx.get(summary)).data()||blankRewards;
            if(denied && serial===prior.serial)throw denied;
            attempted=prior.serial;
            const first=!!changes.finish&&!(await tx.get(marker)).exists();
            const {xp,level,tokens,careXP,stage,evolution}=pointer;
            tx.set(summary,{baseline:prior.baseline||{xp,level,tokens,careXP,stage,evolution:evolution||null},
              audio:true,book,serial:prior.serial+1,xp:prior.xp+value.meter.paid,
              completed:prior.completed+Number(first),units:prior.units+(first?basis.units:0)});
            if(first)tx.set(marker,{uid,creature});
          }
          if(standalone && value.duration && !record.reference)tx.update(audioBook(book),{reference:value.duration});
          if(!isCurrent())throw changed();
          if(publish&&value.meter?.paid){
            const from=Math.max(previous.meter.marks,print?milestones(print.peak,record.pages):0);
            attached=true;
            news.progress(tx,group,uid,book,value.revision,from,value.meter.marks,!!changes.finish,record.title,value.meter.paid,true);
          }
          tx.set(ref,value);
        });
        async function confirmed(){
          try{return await run();}
          catch(error){
            if(error.code!=='permission-denied'||attempted===undefined||!isCurrent())throw error;
            return run(error,attempted);
          }
        }
        try{return await confirmed();}
        catch(error){
          if(!attached||error.code!=='permission-denied'||!isCurrent())throw error;
          publish=false;
          return confirmed();
        }
      },
      audioCatalog(){
        return {...audioCatalog,progress:(id,revision,changes)=>
          this.saveAudio(id,revision,{format:'audio',...changes},true),
          readers:(id,receive,denied)=>this.audio(id,receive,denied)};
      },
      setDnf(book,revision,mark,onHold=false){
        return runTransaction(db,async tx=>{
          const record=(await tx.get(bookRef(book))).data();
          if(!isCurrent()||!(onHold?isOnHold(record):isActive(record)))throw changed();
          const ref=progressRef(book);
          const own=(await tx.get(ref)).data();
          if(!isCurrent()||!canMarkDnf(own)||own.revision!==revision||!!own.dnf===mark)throw changed();
          const next={...own,revision:revision+1};
          if(mark)next.dnf=true;
          else delete next.dnf;
          tx.set(ref,next);
        });
      },
      setParticipation(book,target,active){
        return runTransaction(db,async tx=>{
          if(!isCurrent()||!isActive((await tx.get(bookRef(book))).data()))throw changed();
          tx.set(doc(db,...root,'readingParticipation',book+'_'+target),{book,uid:target,active});
        });
      },
      initialize: () => runTransaction(db, async tx => {
        if (!(await tx.get(stateRef)).exists()) tx.set(stateRef, emptyState);
      }),
      async saveBook(book, data) {
        const id=book?.id||await bookIdentity(data.title,data.author);
        const ref = bookRef(id);
        await runTransaction(db, async tx => {
          const old = (await tx.get(ref)).data();
          if((await tx.get(listenTitle(data.title))).exists())throw Error('Use the existing audiobook. Its position and rewards are preserved.');
          const claim=await readTitle(tx,data.title,id);
          if (book) {
            if (!old || old.startedAt || old.removedAt || ['title','author','pages'].some(key=>old[key]!==book[key])) throw changed();
            if(claim)tx.set(printTitle(data.title),{book:id});
            tx.update(ref, {...data, rewardEligible: old.rewardEligible === true && data.rewardEligible});
          } else {
            if(old?.deletedAt)throw new Error('This title was deleted. Enter its original title, author and page count to re-add it.');
            if(old?.removedAt)throw new Error('Restore this title from Removed books to keep all existing progress.');
            if(old)throw new Error('That book is already on the shelf.');
            const retired = await tx.get(removedTitle(data.title));
            if(retired.exists())throw new Error('An earlier record reserves this title. Use its original title, author and page count, or restore it from Removed books if it was only removed.');
            if(claim)tx.set(printTitle(data.title),{book:id});
            tx.set(ref, {...data, startedAt: null, archivedAt: null});
          }
        });
        return {id,...data};
      },
      toggle(revision, book) {
        return change(revision, (_tx, state) => {
          const removing = state.wheel.includes(book);
          if (!removing && state.wheel.length >= 30) throw new Error('The Wheel List holds up to 30 books.');
          return {
            wheel: removing ? state.wheel.filter(id => id !== book) : [...state.wheel, book],
            winner: removing && state.winner === book ? '' : state.winner
          };
        });
      },
      spin(revision, again = false) {
        // Draw once for this transaction, including Firestore retries.
        const draw = Math.random();
        return change(revision, (_tx, state) => {
          if (Boolean(state.winner) !== again || state.wheel.length < 2) throw changed();
          const choices = again ? state.wheel.filter(id => id !== state.winner) : state.wheel;
          return {winner: choices[Math.floor(draw * choices.length)]};
        });
      },
      clear: revision => change(revision, () => ({winner: ''})),
      start(revision, book, wheelStart=null, expected=null, clearWinner='') {
        return change(revision, async (tx, state) => {
          const replace = wheelStart?.replace || '';
          if ((replace && (state.current !== replace || replace === book)) ||
              (clearWinner && (state.winner !== clearWinner || clearWinner === book))) throw changed();
          const ref = bookRef(book);
          const saved = (await tx.get(ref)).data();
          if(expected&&(!isCurrent()||!saved||['title','author','pages'].some(key=>saved[key]!==expected[key])))throw changed();
          if(wheelStart&&state.winner!==book)throw changed();
          if(saved){
            const reAdd=wheelStart?.deletedAt;
            if(isActive(saved)||wheelStart&&wheelStart.pages!==saved.pages||
               (reAdd?!saved.deletedAt?.isEqual(reAdd)||!sameBookIdentity(saved,wheelStart.title,wheelStart.author):saved.removedAt))throw changed();
            const prior=(await tx.get(removedTitle(saved.title))).data();
            if(reAdd?prior?.book!==book:prior&&prior.book!==book)
              throw new Error('An earlier record for this title has saved history. Use that original record to avoid duplicate rewards.');
            tx.update(ref,{startedAt:saved.startedAt||serverTimestamp(),archivedAt:null,
              ...(reAdd?{removedAt:null,deletedAt:null}:{})});
          }else{
            if(!wheelStart)throw changed();
            const entry=(await tx.get(entryRef(book))).data();
            if(!entry||entry.title!==wheelStart.title||entry.author!==wheelStart.author)throw changed();
            if((await tx.get(listenTitle(entry.title))).exists())throw Error('Open the original audiobook.');
            if(await readTitle(tx,entry.title,book))tx.set(printTitle(entry.title),{book});
            tx.set(ref,{...entry,pages:wheelStart.pages,rewardEligible:wheelStart.rewardEligible,
              startedAt:serverTimestamp(),archivedAt:null});
          }
          if(replace)tx.update(bookRef(replace),{archivedAt:serverTimestamp()});
          return {current:book,winner:state.winner===book||clearWinner?'':state.winner,
            wheel:wheelStart?.remove?state.wheel.filter(id=>id!==book):state.wheel};
        });
      },
      archive(revision, book) {
        return change(revision, async (tx, state) => {
          const ref=bookRef(book);
          if(!isActive((await tx.get(ref)).data()))throw changed();
          tx.update(ref,{archivedAt:serverTimestamp()});
          return state.current===book?{current:''}:null;
        });
      },
      remove(revision, id) {
        return change(revision, async (tx,state) => {
          const ref = bookRef(id);
          const book = (await tx.get(ref)).data();
          if (!book || book.removedAt) throw changed();
          const marker = removedTitle(book.title);
          const previous = (await tx.get(marker)).data();
          if (previous && previous.book!==id) throw new Error('An earlier copy of this title has already been removed.');
          const current = state.current===id;
          tx.update(ref,{removedAt:serverTimestamp(),archivedAt:isActive(book)?serverTimestamp():book.archivedAt});
          if(!previous)tx.set(marker,{book:id});
          if(!current&&!state.wheel.includes(id))return null;
          return {wheel:state.wheel.filter(book=>book!==id),winner:state.winner===id?'':state.winner,
            current:current?'':state.current};
        });
      },
      restore(id) {
        return runTransaction(db,async tx=>{
          const ref=bookRef(id);
          const book=(await tx.get(ref)).data();
          if(!book?.removedAt||book.deletedAt)throw changed();
          tx.update(ref,{removedAt:null});
        });
      },
      async reAdd(record, details) {
        const ref=bookRef(record.id);
        const checkOriginal=async tx=>{
          const original=(await tx.get(ref)).data();
          const marker=(await tx.get(removedTitle(record.title))).data();
          if(!isCurrent()||!original||marker?.book!==record.id||
             !sameBookIdentity(original,details.title,details.author)||original.pages!==details.pages)throw changed();
          return original;
        };
        const alreadyRestored=book=>!book.removedAt&&Object.hasOwn(book,'deletedAt');
        try{
          return await runTransaction(db,async tx=>{
            const original=await checkOriginal(tx);
            if(alreadyRestored(original))return false;
            if(!original.deletedAt?.isEqual(record.deletedAt))throw changed();
            tx.update(ref,{removedAt:null,deletedAt:null});
            return true;
          });
        }catch(error){
          // The second writer may be denied because the first one cleared the tombstone.
          if(error.code!=='permission-denied')throw error;
          return runTransaction(db,async tx=>{
            if(alreadyRestored(await checkOriginal(tx)))return false;
            throw error;
          });
        }
      },
      deleteRecord(id, removal) {
        return runTransaction(db,async tx=>{
          const ref=bookRef(id);
          const book=(await tx.get(ref)).data();
          if(!book?.removedAt||book.deletedAt||!book.removedAt.isEqual(removal))throw changed();
          const marker=removedTitle(book.title);
          const previous=await tx.get(marker);
          if(!previous.exists())tx.set(marker,{book:id});
          tx.update(ref,{deletedAt:serverTimestamp()});
        });
      },
      join(book, mode, value, correction=false) {
        return runTransaction(db, async tx => {
          if(!isCurrent())throw changed();
          const shared = (await tx.get(bookRef(book.id))).data();
          if(!isActive(shared)||shared.pages!==book.pages)throw changed();
          const ref = progressRef(book.id);
          const previous = (await tx.get(ref)).data();
          if(!isCurrent())throw changed();
          const start = amount(book,mode,value);
          const baseline = {mode,value,start,peak:start,startedAt:serverTimestamp(),
            completedAt:start===book.pages*1000?serverTimestamp():null};
          if(correction){
            if(!previous||previous.revision!==0||previous.value!==0||previous.peak!==0||
                previous.completedAt||Object.hasOwn(previous,'start'))throw changed();
            tx.update(ref,{...baseline,revision:1});
          }else{
            if(previous)throw changed();
            tx.set(ref,{...baseline,uid,book:book.id,revision:0});
          }
        });
      },
      async save(book, revision, mode, value, finish = false, listening = null) {
        let attempted, creature;
        const news=window.wcBuddyNewsStore;
        let publish=news?.enabled(uid), attached=false;
        const transact = (denied, previous) => runTransaction(db, async tx => {
          attempted = undefined;
          if (!isCurrent()) throw changed();
          const ref = progressRef(book.id);
          const old = (await tx.get(ref)).data();
          if (old?.revision !== revision || old.completedAt || old.dnf) throw changed();
          const units = amount(book, mode, value);
          const seconds = Math.max(0, Math.floor((Date.now() - old.startedAt.toMillis()) / 1000));
          const start=old.start||0;
          const remaining=Math.max(0,units-start);
          if (start<=book.pages*750&&(remaining > seconds * 25 || (units === book.pages * 1000 &&
              (seconds < 3600 || remaining > (seconds - seconds % 60) * 25)))) {
            const required = units === book.pages * 1000
              ? Math.max(3600, Math.ceil(remaining / 1500) * 60)
              : Math.ceil(remaining / 25);
            const minutes = Math.max(1, Math.ceil((required - seconds) / 60));
            throw new Error('This is ahead of the reading-time limit. Try again in about ' +
              minutes + (minutes === 1 ? ' minute.' : ' minutes.') + ' Your saved progress and rewards are unchanged.');
          }
          const currentBook = (await tx.get(bookRef(book.id))).data();
          if (!isActive(currentBook) || currentBook.pages !== book.pages) throw changed();
          const peak = Math.max(old.peak, units);
          const floor = Math.max(milestones(old.peak,book.pages), listening?.meter?.marks || 0);
          const xp = rewardEligible(currentBook,old) && !(listening?.meter?.origin*4>listening?.meter?.length*3)
            ? 25 * Math.max(0,milestones(peak, book.pages) - floor)
              + (finish ? completionXP(book.pages) : 0)
            : 0;
          if (xp) {
            const pointer = (await tx.get(doc(db, ...root, 'companionCare', '_current'))).data();
            if (!pointer?.careId) throw new Error('The host needs to open this Buddy Read once to connect the shared companion before rewards can be earned.');
            if (creature && creature !== pointer.careId) throw changed();
            creature = pointer.careId;
            const summaryRef = doc(db, ...root, 'readingRewards', creature);
            const markerRef = doc(db, ...root, 'readingEvolution', book.id);
            const before = (await tx.get(summaryRef)).data() || blankRewards;
            const first = finish && !(await tx.get(markerRef)).exists();
            const {xp: baseXP, level, tokens, careXP, stage, evolution} = pointer;
            const baseline = before.baseline || {xp:baseXP, level, tokens, careXP, stage, evolution:evolution || null};
            attempted = JSON.stringify([before.serial, baseline]);
            if (denied && attempted === previous) throw denied;
            if (!isCurrent()) throw changed();
            tx.set(summaryRef, {
              baseline,
              xp: before.xp + xp,
              completed: before.completed + Number(first),
              units: before.units + (first ? evolutionUnits(book.pages) : 0),
              serial: before.serial + 1,
              book: book.id
            });
            if (first) tx.set(markerRef, {uid, creature: pointer.careId});
          }
          if (!isCurrent()) throw changed();
          if(publish && (finish || milestones(peak,book.pages)>floor)){
            attached=true;
            news.progress(tx,group,uid,book.id,revision+1,floor,
              milestones(peak,book.pages),finish,currentBook.title,xp);
          }
          tx.update(ref, {
            mode, value, peak, revision: revision + 1,
            completedAt: finish ? serverTimestamp() : null
          });
        });
        // Preserve the original ledger-conflict retry before dropping an optional row.
        // Two readers can cross the same threshold on different devices at once.
        const saveWithRetry = async () => {
          try { return await transact(); }
          catch (error) {
            if (error.code !== 'permission-denied' || attempted === undefined || !isCurrent()) throw error;
            return transact(error, attempted);
          }
        };
        try { return await saveWithRetry(); }
        catch(error){
          if(!attached || error.code!=='permission-denied' || !isCurrent())throw error;
          publish=false;
          return saveWithRetry();
        }
      }
    };
  }

  const element = (name, text) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    return node;
  };

  function showWheelResult(book, actions, returnFocus, wheelFrame) {
    if(document.querySelector('dialog[open]'))return null;
    const dialog=element('dialog');
    dialog.className='wc210-dialog wc-wheel-result-dialog';
    dialog.setAttribute('aria-label','Wheel result');
    const close=element('button','×');
    close.type='button';
    close.className='wc-wheel-result-close';
    close.setAttribute('aria-label','Close wheel result');
    close.onclick=()=>dialog.close();
    const heading=element('h2','Your next read');
    dialog.append(close,heading,element('p',book.title));
    if(book.author)dialog.append(element('small',book.author));
    const buttons=element('div');
    buttons.className='wc-wheel-result-actions';
    for(const [label,run] of actions){
      const control=element('button',label);
      control.type='button';
      control.onclick=()=>{dialog.close();run();};
      buttons.append(control);
    }
    dialog.append(buttons);
    document.body.append(dialog);
    dialog.addEventListener('close',()=>{
      // A following start-position dialog keeps its own focus.
      dialog.remove();
      if(!document.querySelector('dialog[open]'))returnFocus?.()?.focus({preventScroll:true});
    },{once:true});
    dialog.showModal();
    if(wheelFrame){
      function position(){
        const radius=dialog.getBoundingClientRect().height/2;
        const wheel=wheelFrame.getBoundingClientRect();
        const center=wheel.top+wheel.height/2;
        dialog.style.top=`${Math.max(radius+8,Math.min(innerHeight-radius-8,center))}px`;
      }
      const wheel=wheelFrame.getBoundingClientRect();
      if(wheel.top<0||wheel.bottom>innerHeight)wheelFrame.scrollIntoView({block:'center',behavior:'instant'});
      position();
      window.addEventListener('resize',position);
      dialog.addEventListener('close',()=>window.removeEventListener('resize',position),{once:true});
    }
    return dialog;
  }

  // Solo and Buddy use the same painted face. Rotation and winner selection stay with each mode.
  function paintWheelFace(count, winningIndex = -1) {
    if (!count) return 'radial-gradient(circle, #673d71, #2a193d 72%)';
    const colors = ['#583321', '#38271f', '#5e303c', '#2c211d', '#633e2b', '#492c43'];
    const slices = [];
    for (let index = 0; index < count; index += 1) {
      const start = index * 360 / count;
      const end = (index + 1) * 360 / count;
      const divider = start + .65;
      const chosen = index === winningIndex;
      const color = colors[index % colors.length];
      const edge = chosen ? '#f4d28e' : '#ba9765';
      slices.push(chosen
        ? `${edge} ${start}deg ${divider}deg, #a36967 ${divider}deg, #79505e ${(start + end) / 2}deg, #a36967 ${end}deg`
        : `${edge} ${start}deg ${divider}deg, ${color} ${divider}deg ${end}deg`);
    }
    return 'radial-gradient(circle closest-side, #160d2ac7, #180d2900 52%, #efd29515 88%, #100818a8), ' +
      `conic-gradient(${slices.join(', ')})`;
  }

  // Visual only. Emission points stay outside the rim and never affect the draw.
  function showWheelSparks(frame, started = performance.now()) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'wc-wheel-sparks';
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d');
    if (!context) return;
    frame.append(canvas);

    const emissionPeriod = 72;
    const lifetime = 440;
    const emissionEnd = 4650;
    const emitters = [-1.38, -.63, .91, 2.08, 3.24, 3.86];
    const vary = (index, seed) => ((Math.sin(index * 67.6 + seed * 31.7) * 43758.5453) % 1 + 1) % 1;
    function animate(now) {
      const elapsed = now - started;
      if (!frame.isConnected || !frame.classList.contains('wc209-spinning') ||
          frame.closest('[hidden]') || reduced.matches || elapsed >= emissionEnd + lifetime) {
        canvas.remove();
        return;
      }
      const {width, height} = canvas.getBoundingClientRect();
      const ratio = Math.min(devicePixelRatio, 2);
      const pixels = Math.round(width * ratio);
      const rows = Math.round(height * ratio);
      if (pixels !== canvas.width || rows !== canvas.height) {
        canvas.width = pixels;
        canvas.height = rows;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const radius = frame.getBoundingClientRect().width / 2 + 1;
      const first = Math.max(0, Math.ceil((elapsed - lifetime) / emissionPeriod));
      const last = Math.floor(Math.min(elapsed, emissionEnd) / emissionPeriod);
      for (let pulse = first; pulse <= last; pulse += 1) {
        const birth = pulse * emissionPeriod;
        const velocity = Math.pow(Math.max(0, 1 - birth / emissionEnd), 1.45);
        const life = (elapsed - birth) / lifetime;
        for (let stream = 0; stream < 3; stream += 1) {
          const index = pulse * 3 + stream;
          if (vary(index, 2) > .3 + velocity * .7) continue;
          const angle = emitters[(pulse + 2 * stream) % emitters.length] + (vary(index, 3) - .5) * .18;
          const radialX = Math.cos(angle), radialY = Math.sin(angle);
          const tangentX = -radialY, tangentY = radialX;
          const outward = (19 + 28 * velocity) * life;
          const sideways = (28 + 42 * velocity) * life;
          const x = width / 2 + radialX * (radius + outward) + tangentX * sideways;
          const y = height / 2 + radialY * (radius + outward) + tangentY * sideways;
          const length = (7 + velocity * (12 + 14 * vary(index, 4))) * (1 - .48 * life);
          const endX = x + (tangentX * .8 + radialX * .4) * length;
          const endY = y + (tangentY * .8 + radialY * .4) * length;
          const opacity = (1 - life) * (.45 + velocity * .5);
          const streak = context.createLinearGradient(x, y, endX, endY);
          streak.addColorStop(0, 'rgba(255,142,28,0)');
          streak.addColorStop(.68, `rgba(255,177,55,${opacity})`);
          streak.addColorStop(1, `rgba(255,237,170,${opacity})`);
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(endX, endY);
          context.lineCap = 'round';
          context.strokeStyle = streak;
          context.shadowColor = '#ffae39';
          context.shadowBlur = (3 + 5 * velocity) * ratio;
          context.lineWidth = 1.1 + 1.5 * velocity;
          context.stroke();
        }
      }
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }

  window.WheelChildReading = {bookIdentity,connect, percent, rewards, showWheelResult, paintWheelFace, showWheelSparks, mount({wheelPanel, bookPanel, service, can, members, local, localBooks, readerName, viewer, groupId, isHost, resolveReaderName, onBooks, onCurrent}) {
    let closed = false, state, books = [], mine = [], readers = [], wheelEntries = [];
    let selectedBook='', preferredBook='', subscribedBook, stopProgress, initPending = false, busy = false, loungeKey;
    let stopAudio, audioDialog, audioReady=false, audioEntries=[];
    const audioTracking=window.WheelChildAudiobooks;
    const audioFor=uid=>audioEntries.find(entry=>entry.uid===uid);
    let readingLoad = 'connecting', readingTimer, stopState;
    const wheelDraft={title:'',author:''};
    let rotation=0, wheelMotion, wheelTween, wheelTimer, winnerDialog, winnerRights, revealWinner=false, pendingWinnerPopup=false;
    const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let mineReady=false;
    const wheel = element('div'), shelf = element('div');
    wheel.className = shelf.className = 'wc292-reading';
    wheelPanel.append(wheel);
    bookPanel.append(shelf);
    const audioRoot=element('div');
    shelf.append(audioRoot);
    let listens=[],chosenListen='',pendingListen='',catalogReady=false,booksReady=false,listeningHistory=new Map();
    const listenForMe=id=>listeningHistory.get(id);
    const finished=id=>listenForMe(id)?.meter?.done||mineFor(id)?.completedAt;
    const pickListen=id=>{pendingListen=id;chosenListen=id;draw();};
    const audioShelf=audioTracking?.mountShelf(audioRoot,service.audioCatalog(),{
      canManage:()=>can('books'),viewer,readerName,choose:pickListen,
      conflicts:title=>!booksReady||!catalogReady||books.some(book=>bookTitle(book.title)===bookTitle(title)),
      catalog:(items,ready)=>{catalogReady=ready;listens=items;if(state)draw();}
    });

    let excluded=new Set(), stopParticipation, progressDialog;
    const expanded=new Map(), historyReaders=new Map();
    const dialogs=new Set();
    const libraryLabel=(key,defaultOpen)=>{
      const details=element('details');
      details.open=expanded.get(key)??defaultOpen;
      details.ontoggle=()=>expanded.set(key,details.open);
      return details;
    };
    function openDialog(heading,content){
      const dialog=element('dialog'), title=element('h3',heading);
      const previous=document.activeElement;
      dialog.className='wc178-dialog wc292-modal';
      title.id='wc292DialogTitle';
      dialog.setAttribute('aria-labelledby',title.id);
      dialog.append(title,content);
      dialogs.add(dialog);
      document.body.append(dialog);
      dialog.addEventListener('close',()=>{
        dialogs.delete(dialog);dialog.remove();
        if(previous?.isConnected)previous.focus();
      },{once:true});
      dialog.showModal();
      return dialog;
    }
    function menu(heading,choices){
      const content=element('div');
      const dialog=openDialog(heading,content);
      for(const [label,callback] of choices){
        const option=action(label,async()=>{dialog.close();await callback();});
        content.append(option);
      }
      const cancel=element('button','Cancel');
      cancel.type='button';cancel.onclick=()=>dialog.close();content.append(cancel);
    }
    function button(label,handler){
      const control=element('button',label);
      control.type='button';control.className='small-btn';control.onclick=handler;
      return control;
    }
    function startPosition(book,correction=false,startBook=null,afterStart=null,startAudio=null){
      const content=element('div');
      content.append(element('p',book.title+(book.pages?' · '+book.pages+' pages':'')));
      const total=book.pages?null:input(content,'Total pages','number','');
      if(total){total.min=1;total.max=100000;total.step=1;}
      const pageCount=()=>book.pages||Number(total?.value);
      const format=element('label','Progress format'),mode=element('select');
      mode.add(new Option('Pages read','pages'));mode.add(new Option('Percentage complete','percent'));
      format.append(mode);content.append(format);
      const value=input(content,'Pages read','number','0');
      const label=value.parentElement;
      label.firstChild.textContent='Pages read';
      value.step='1';value.min='0';
      if(book.pages)value.max=String(book.pages);
      if(total)total.oninput=()=>{if(mode.value==='pages')value.max=total.value;};
      value.setAttribute('aria-label','Pages read');
      mode.onchange=()=>{
        const percentMode=mode.value==='percent';
        const next=Number(value.value)||0;
        const pages=pageCount();
        value.value=String(!pages?0:percentMode?Math.round(next*1000/pages)/10:Math.round(next*pages/100));
        label.firstChild.textContent=percentMode?'Percentage complete':'Pages read';
        value.setAttribute('aria-label',label.firstChild.textContent);
        value.step=percentMode?'0.1':'1';value.max=percentMode?'100':String(pages||'');
      };
      const note=element('p','Already read part of this book? Your starting position will be saved without rewards.');
      note.className='hint';content.append(note);
      const feedback=element('p');
      feedback.setAttribute('role','alert');content.append(feedback);
      const dialog=openDialog('How far are you?',content);
      const choice=total&&startBook&&window.wcEditions?.picker({anchor:total.parentElement,title:{value:book.title},author:{value:book.author||''},pages:total,buddy:true,locked:true,
        valid:()=>!closed&&dialog.open&&can('books')&&state.winner===book.id});
      let confirmed=false;
      const save=button('Start Reading',async()=>{
        const pages=pageCount();
        const entered=Number(value.value);
        const scale=mode.value==='pages'?1:10;
        const measured=Math.round(entered*scale);
        if(!Number.isSafeInteger(pages)||pages<1||pages>100000||!value.value.trim()||
           !Number.isFinite(entered)||entered<0||entered>(mode.value==='pages'?pages:100)||
           Math.abs(entered*scale-measured)>.00001){
          feedback.textContent='Enter a valid starting position.';return;
        }
        const onShelf={...book,pages};
        const units=amount(onShelf,mode.value,measured);
        if(units>pages*750&&!confirmed){
          const finished=units===pages*1000;
          dialog.querySelector('h3').textContent=finished?'Already finished?':'Over 75% complete';
          note.textContent=finished?'This will save a completed read without XP, Pages or evolution credit.':
           'This read starts over 75% and will be tracked without XP, Pages or evolution credit.';
          format.hidden=true;label.hidden=true;if(total)total.parentElement.hidden=true;
          if(listen)listen.hidden=true;if(choice)choice.block.hidden=true;
          save.textContent=finished?'Add to Past Reads':'Add Anyway';
          confirmed=true;return;
        }
        save.disabled=true;feedback.textContent='Saving starting position…';
        try{
          if(startBook){await startBook(onShelf);startBook=null;}
          await service.join(onShelf,mode.value,measured,correction);
          progressStatus.textContent='Starting position saved · '+percent(onShelf,{mode:mode.value,value:measured}).toFixed(1)+'%. No rewards were awarded.';
          dialog.close();
          afterStart?.();
        }catch(error){
          feedback.textContent=error.code==='permission-denied'
            ? 'The starting position could not be saved. Refresh Wheel Child and check that you are still participating.' : error.message;
        }finally{save.disabled=false;}
      });
      const cancel=button('Cancel',()=>dialog.close());
      const listen=startAudio&&button('Start audiobook',async()=>{
        if(confirmed)return;
        const length=total?.value.trim()?pageCount():null;
        if(length!==null&&(!Number.isSafeInteger(length)||length<1||length>100000)){
          feedback.textContent='Enter a valid total page count, or leave it blank for duration-based rewards.';return;
        }
        listen.disabled=true;save.disabled=true;
        let printStarted=false;
        try{
          const values=await audioTracking.setup(dialog,book.title);
          if(!values||closed||!dialog.open||!can('books'))return;
          if(length===null)await startAudio(values);
          else{
            const onShelf={...book,pages:length};
            await startBook(onShelf);startBook=null;printStarted=true;
            await service.join(onShelf,'pages',0);
            await service.saveAudio(book.id,0,values);
            afterStart?.();
          }
          dialog.close();
        }catch(error){
          if(printStarted){
            dialog.close();afterStart?.();
            notify('Book started with the known page count. Choose Track as audiobook to finish setting up listening.');
          }else feedback.textContent=error.message;
        }finally{listen.disabled=false;save.disabled=false;}
      });
      content.append(save);
      if(listen){
        content.append(listen,element('small','For audiobooks, enter the page count if known; otherwise leave it blank.'));
      }
      content.append(cancel);
    }
    const manager = (book,options) => {
      const control=button('⋯',()=>{if(!busy&&!closed)menu(book.title,options);});
      control.classList.add('wc-overflow-button');
      control.disabled=busy;
      controls.push(control);
      control.setAttribute('aria-label','Manage '+book.title);
      return control;
    };
    const controls = [];
    const status = element('p');
    status.setAttribute('role', 'status');
    shelf.before(status);
    status.className = 'wc292-reading wc292-reading-status';
    const progressStatus = element('p');
    progressStatus.setAttribute('role', 'status');
    progressStatus.className = 'wc292-progress-status';
    const wheelStatus = status.cloneNode();
    wheel.before(wheelStatus);

    const notify = message => {
      if (!closed) status.textContent = wheelStatus.textContent = message;
    };
    const unlisten = [];
    const unavailable = () => notify('Shared reading is unavailable. Check your connection or access.');
    async function performAction(perform, feedback) {
      if(busy||closed)return;
      busy=true;
      controls.forEach(control=>{control.disabled=true;});
      const report=feedback ? message=>{if(!closed)progressStatus.textContent=message;} : notify;
      report(feedback?'Saving shared progress…':'');
      try {
        const message=await perform();
        if(feedback)report(message);
      } catch(error) {
        report(error.code==='permission-denied'
          ? 'This update was denied. Check that you still have permission.'
          : error.code==='unavailable'
            ? 'Your connection dropped. Reconnect and try again. Your last saved progress is still shown.'
            : error.message);
      } finally {
        busy=false;
        if(!closed)draw();
      }
    }
    const action = (label, perform, feedback) => {
      const button=element('button',label);
      button.type='button';
      button.disabled=busy;
      button.onclick=()=>performAction(perform,feedback);
      controls.push(button);
      return button;
    };
    const bookById = id => books.find(book => book.id === id);
    const wheelEntry = id => {
      const saved=bookById(id),entry=wheelEntries.find(entry=>entry.id===id);
      return saved&&entry&&!Object.hasOwn(saved,'deletedAt') ? {...saved,...entry} : saved||entry;
    };
    const mineFor = id => mine.find(entry => entry.book === id);
    function savedReadStatus(book){
      const own=mineFor(book.id);
      const personal=own?.completedAt?'Completed for you':own?.dnf?'DNF for you':own
        ? 'Your saved progress: '+percent(book,own).toFixed(1)+'%' : 'No saved progress for you';
      const shared=book.startedAt?'Previously started':'Previously on shelf';
      return ' Saved status: '+shared+' · '+personal+'.';
    }

    const canInitialize = () => ['books', 'wheelList', 'wheel'].some(can);
    function hydrate() {
      if (readingLoad !== 'missing' || initPending || !canInitialize()) return;
      initPending = true;
      service.initialize().catch(error => {
        if (closed || readingLoad === 'ready') return;
        initPending = false;
        readingLoad = error.code === 'permission-denied' ? 'setup-denied' : 'setup-failed';
        draw();
      });
    }

    function input(parent, text, type, value) {
      const label = element('label', text);
      const field = element('input');
      field.type = type;
      field.value = value;
      label.append(field);
      parent.append(label);
      return field;
    }

    const openBookshelf=id=>{
      if(id){pendingListen='';chosenListen='';preferredBook=id;draw();}
      wheelPanel.parentElement.querySelector('[data-tab="library"]')?.click();
    };
    function spinWheel(again, revision=state?.revision) {
      if(closed||!can('wheel')||wheelMotion||revision!==state?.revision)throw changed();
      return service.spin(revision,again);
    }
    const listenFor=entry=>listens.find(item=>sameBookIdentity(item,entry.title,entry.author));
    async function beginAudioWinner(entry,id,revision,known=null,values=null) {
      if(closed||!can('books')||!booksReady||!catalogReady||state?.winner!==id||state.revision!==revision)throw changed();
      if(books.some(book=>bookTitle(book.title)===bookTitle(entry.title)))
        throw Error('A print record already exists for this title. Open or restore the original book to keep its reading history.');
      if(listens.some(book=>bookTitle(book.title)===bookTitle(entry.title)&&!sameBookIdentity(book,entry.title,entry.author)))
        throw Error('This title has an earlier audiobook with different author details. Review the saved record first.');
      const audioId=known?.id||await audioTracking.standaloneId(entry.title,entry.author);
      const remove=can('wheelList')&&localStorage.getItem('wc210-remove-on-start')!=='false';
      await service.audioCatalog().startWinner(audioId,entry.title,entry.author,id,revision,remove);
      if(values&&!known&&!closed){
        try{await service.audioCatalog().progress(audioId,0,values);}
        catch{if(!closed)notify('Book added. Check your saved position and choose Begin listening if needed.');}
      }
      pickListen(audioId);openBookshelf();
    }
    function startWinner(id,revision) {
      if(closed||busy||!can('books')||!mineReady||state?.winner!==id||state.revision!==revision)return;
      if(!booksReady||!catalogReady){notify('Reading history is still connecting. Try again when the shelf is loaded.');return;}
      const entry=wheelEntry(id);
      if(!entry||(entry.removedAt&&!entry.deletedAt))return;
      const listen=listenFor(entry);
      if(listen){
        if(listen.archived){notify('Restore this title from Archived audiobooks first.');return;}
        return performAction(()=>beginAudioWinner(entry,id,revision,listen));
      }
      if(isActive(bookById(id))){openBookshelf(id);return;}
      if(books.some(book=>book.id!==id&&bookTitle(book.title)===bookTitle(entry.title))){
        notify('This title already has a saved print history. Open or restore that record from Bookshelf.');return;
      }
      if(listens.some(book=>bookTitle(book.title)===bookTitle(entry.title))){
        notify('This title already has an audiobook with different author details. Review the original record.');return;
      }
      const start=book=>{
        if(closed||!can('books'))throw changed();
        const known=local&&localBooks().some(item=>bookTitle(item.title)===bookTitle(book.title));
        const remove=can('wheelList')&&localStorage.getItem('wc210-remove-on-start')!=='false';
        return service.start(revision,id,{...book,remove,rewardEligible:!known});
      };
      if(entry.deletedAt){
        return performAction(async()=>{
          const message='Re-add '+reAddDetails(entry)+' and open the original shared read?'+savedReadStatus(entry)+' '+retainHistory;
          if(!await window.wc244Confirm(message))return;
          if(state?.winner!==id||state.revision!==revision)throw changed();
          await start(entry);
          openBookshelf(id);
        });
      }
      if(mineFor(id)) {
        return performAction(async()=>{
          if(!await window.wc244Confirm('Resume '+entry.title+'? Everyone keeps their saved progress.'))return;
          await start(entry);
          openBookshelf(id);
        });
      }
      startPosition(entry,false,start,()=>openBookshelf(id),!bookById(id)?values=>beginAudioWinner(entry,id,revision,null,values):null);
    }
    function presentWheelWinner() {
      const id=state?.winner, entry=wheelEntry(id);
      if(closed||wheelPanel.hidden||!entry||wheelMotion)return;
      const revision=state.revision;
      const actions=[];
      if(can('wheel')&&state.wheel.length>=2)actions.push(['Spin Again',()=>performAction(()=>spinWheel(true,revision))]);
      if(can('books')&&mineReady&&(!entry.removedAt||entry.deletedAt))actions.push([
        listenFor(entry)?'Open audiobook':entry.deletedAt?'Re-add and start':isActive(bookById(id))?'Open Current Read':'Start Buddy Read',()=>startWinner(id,revision)]);
      winnerRights=[can('wheel'),can('books')].join();
      winnerDialog=showWheelResult(entry,actions,()=>wheel.querySelector('[data-wc292-focus="wheel-result"]'),wheel.querySelector('.wheel-frame'));
    }
    function settleWheel(next) {
      // Initial hydration restores the result without replaying a spin.
      if(!state&&next?.winner){
        rotation=360-(next.wheel.indexOf(next.winner)+.5)*360/next.wheel.length;
      }
      if(!state||!next?.winner||state.winner===next.winner||
         !next.wheel.every((id,index)=>id===state.wheel[index])||next.wheel.length!==state.wheel.length){
        if(wheelMotion?.winner!==next?.winner||state?.wheel.join()!==next?.wheel.join()){
          clearTimeout(wheelTimer);wheelMotion=null;pendingWinnerPopup=false;
        }
        return;
      }
      clearTimeout(wheelTimer);
      const index=next.wheel.indexOf(next.winner);
      const center=(index+.5)*360/next.wheel.length;
      const offset=((360-center-rotation%360)%360+360)%360;
      const duration=reduceMotion.matches?50:5100;
      wheelMotion={winner:next.winner,from:rotation,to:rotation+2160+offset,started:performance.now(),duration};
      rotation=wheelMotion.to;
      wheelTimer=setTimeout(()=>{
        wheelMotion=null;
        if(closed)return;
        revealWinner=true;
        pendingWinnerPopup=!wheelPanel.hidden;
        draw();
      },duration);
    }

    function wheelView() {
      const entries = state.wheel.map(wheelEntry).filter(Boolean);
      const heading = element('h2', 'THE WHEEL');
      heading.className='wc292-wheel-heading';
      const hint = element('p','Add books to your Wheel List, then let fate choose your next read.');
      hint.className='muted';
      const wrap = element('div');
      wrap.className = 'wheel-wrap';
      wrap.setAttribute('aria-hidden', 'true');
      const frame = element('div');
      frame.className = 'wheel-frame';
      const face = element('div');
      face.className = 'wheel-face';
      const pointer = element('div');
      pointer.className = 'wheel-pointer';
      const center = wheelPanel.querySelector('#wheelFace .wheel-center').cloneNode(true);
      frame.append(face, pointer, center);
      wrap.append(frame);
      const segment = 360 / entries.length;
      const winnerIndex = entries.findIndex(book => book.id === state.winner);
      const angleAtRest=winnerIndex>=0?360-segment*(winnerIndex+.5):rotation;
      const animating=wheelMotion&&entries.length===state.wheel.length;
      face.style.background = paintWheelFace(entries.length, wheelMotion ? -1 : winnerIndex);
      entries.forEach((book, index) => {
        const limit = entries.length <= 4 ? 24 : entries.length <= 10 ? 19 : entries.length <= 20 ? 15 : 12;
        const characters = Array.from(book.title);
        const label = element('span', characters.length > limit ? characters.slice(0,limit-1).join('')+'…' : book.title);
        label.className = 'wheel-label';
        label.title = book.title;
        const angle = (index + 0.5) * segment;
        const radians = angle * Math.PI / 180;
        const tilt = ((angle - 90 + angleAtRest) % 360 + 360) % 360;
        label.style.width=entries.length>20?'27%':entries.length>10?'31%':'34%';
        label.style.left = 50 + 30 * Math.sin(radians) + '%';
        label.style.top = 50 - 30 * Math.cos(radians) + '%';
        label.style.transform = `translate(-50%,-50%) rotate(${angle - 90 + (tilt > 90 && tilt < 270 ? 180 : 0)}deg)`;
        label.style.fontSize = entries.length > 20 ? 'clamp(7px,1.8vw,10px)' :
          entries.length > 10 ? 'clamp(9px,2vw,12px)' : 'clamp(11px,2.5vw,15px)';
        face.append(label);
      });
      face.style.transform=`rotate(${angleAtRest}deg)`;
      if(animating&&!reduceMotion.matches&&typeof face.animate==='function'){
        frame.classList.add('wc209-spinning');
        wheelTween=face.animate([
          {transform:`rotate(${wheelMotion.from}deg)`},
          {transform:`rotate(${wheelMotion.to}deg)`}
        ],{duration:5000,easing:'cubic-bezier(.12,.75,.12,1)'});
        wheelTween.currentTime=Math.min(5000,performance.now()-wheelMotion.started);
        showWheelSparks(frame, wheelMotion.started);
      }
      if(revealWinner){frame.classList.add('wc209-chosen');revealWinner=false;}
      const result = element('p', wheelMotion?'The wheel is choosing…':winnerIndex>=0?'Your next read: '+entries[winnerIndex].title:
        state.winner?'Loading the selected title…':entries.length===0?'Add books to your Wheel List to get started.':
        entries.length===1?'Add one more book to spin.':'READY TO SPIN?');
      result.className='wheel-result';
      result.setAttribute('aria-live','polite');
      wheel.append(heading);
      if(can('wheelList'))wheel.append(hint);
      wheel.append(wrap,result);
      if(can('wheel')){
        const spin=action(wheelMotion?'Spinning…':'Spin the wheel',()=>spinWheel(false));
        spin.className='wc292-spin';
        spin.disabled=busy||Boolean(wheelMotion)||entries.length!==state.wheel.length||entries.length<2||Boolean(state.winner);
        wheel.append(spin);
        if(state.winner&&!wheelMotion)wheel.append(action('Clear selection',()=>service.clear(state.revision)));
      }
      if(winnerIndex>=0&&!wheelMotion){
        const view=button('View result',presentWheelWinner);
        view.dataset.wc292Focus='wheel-result';
        wheel.append(view);
        const winner=entries[winnerIndex];
        if(can('books')&&mineReady&&(!winner.removedAt||winner.deletedAt)){
          const id=state.winner,revision=state.revision;
          const start=button(listenFor(winner)?'Open audiobook':winner.deletedAt?'Re-add and start':isActive(bookById(id))?'Open Current Read':'Start Buddy Read',()=>startWinner(id,revision));
          start.disabled=busy;
          wheel.append(start);
        }
      }
      const listHeading = element('h2','WHEEL LIST');
      listHeading.className = 'wc292-wheel-list-heading';
      const count = element('span', ` (${state.wheel.length}/30)`);
      count.className = 'muted';
      listHeading.append(count);
      wheel.append(listHeading);

      if(can('wheelList')){
        const preference=element('label','Remove selected book when starting a read');
        preference.className='wc210-pref';
        const remove=element('input');
        remove.type='checkbox';remove.checked=localStorage.getItem('wc210-remove-on-start')!=='false';
        remove.onchange=()=>window.wcAdventureGuard.setItem('wc210-remove-on-start',String(remove.checked));
        preference.prepend(remove);
        const row=element('form');row.className='add-row wc292-wheel-fields';
        const label=element('label','Add a book');
        label.htmlFor='wcSharedWheelTitle';
        const title=element('input');
        title.id=label.htmlFor;title.value=wheelDraft.title;
        const author=element('input');
        author.setAttribute('aria-label','Author (optional)');author.value=wheelDraft.author;
        title.maxLength=author.maxLength=120;
        title.placeholder='Book title';author.placeholder='Author (optional)';
        title.dataset.wc292Focus='wheel-title';author.dataset.wc292Focus='wheel-author';
        const add=action('Add +',async()=>{
          const revision=state.revision;
          const name=title.value.trim(),writer=author.value.trim();
          let confirmedRecord=null;
          if(!writer){
            const matches=books.filter(item=>item.deletedAt&&sameBookIdentity(item,name,writer));
            if(matches.length>1)throw new Error('More than one saved record matches. Check the original details in Bookshelf.');
            if(matches.length===1){
              if(!can('books')||!mineReady)throw new Error('A book manager must select the saved record before it can be queued.');
              confirmedRecord=matches[0];
              const message='Queue the saved record for '+reAddDetails(confirmedRecord)+'?'+savedReadStatus(confirmedRecord)
                +' It stays off the shelf until a book manager confirms the Wheel result.';
              if(!await window.wc244Confirm(message))return;
              if(closed||!can('books')||!can('wheelList')||state.revision!==revision)throw changed();
            }
          }
          await service.enterWheel(revision,name,writer,null,confirmedRecord);
          wheelDraft.title=wheelDraft.author='';
        });
        add.classList.add('wc292-add-title');
        add.disabled=busy||Boolean(wheelMotion)||state.wheel.length>=30;
        const submitTitle=add.onclick;
        add.onclick=()=>{
          if(add.disabled)return;
          if(!title.value.trim()){
            result.textContent='Enter a book title first.';
            title.focus();
            return;
          }
          return submitTitle();
        };
        title.oninput=()=>{wheelDraft.title=title.value;};
        author.oninput=()=>{wheelDraft.author=author.value;};
        row.onsubmit=event=>{event.preventDefault();if(!add.disabled)add.click();};
        for(const field of [title,author])field.onkeydown=event=>{
          if(event.key==='Enter'&&!event.isComposing){event.preventDefault();if(!add.disabled)add.click();}
        };
        row.append(title,author,add);wheel.append(preference,label,row);
      }

      const list = element('ul');
      list.className = 'tbr-list wc-wheel-list';
      list.setAttribute('aria-label','Wheel List');
      for (const [index,book] of entries.entries()) {
        const row = element('li');
        const name=element('span',(index+1)+'. '+book.title);
        if(book.author){const author=element('span',book.author);author.className='wc210-author';name.append(author);}
        row.append(name);
        const options=[];
        if(can('wheelList')&&!book.deletedAt)options.push(['Edit Book Details',()=>editWheelEntry(book)]);
        if(can('wheelList'))options.push(['Remove from wheel',()=>service.toggle(state.revision,book.id)]);
        if(options.length){const dots=manager(book,options);dots.className='wc210-dots';dots.disabled=busy||Boolean(wheelMotion);row.append(dots);}
        list.append(row);
      }
      wheel.append(list);
    }

    function editWheelEntry(entry){
      const fields=element('div');
      const title=input(fields,'Book title','text',entry.title),author=input(fields,'Author (optional)','text',entry.author||'');
      title.maxLength=author.maxLength=120;
      if(bookById(entry.id))fields.append(element('p','This edits the Wheel label. The shared bookshelf keeps its existing record and progress.'));
      const dialog=openDialog('Edit Book Details',fields), feedback=element('p');
      feedback.setAttribute('role','alert');
      const save=button('Save',async()=>{
        if(!title.value.trim()){feedback.textContent='Enter a book title.';return;}
        save.disabled=true;
        try{
          await service.enterWheel(state.revision,title.value.trim(),author.value.trim(),entry.id);
          dialog.close();
        }catch(error){feedback.textContent=error.message;}
        finally{save.disabled=false;}
      });
      fields.append(feedback,save,button('Cancel',()=>dialog.close()));
    }

    // Keep draft fields in place while other readers' snapshots arrive.
    const editor = element('form'), title = input(editor,'Book title','text',''), author = input(editor,'Author','text',''),
      pages = input(editor,'Total pages','number','');
    title.maxLength = author.maxLength = 120;
    pages.min = 1; pages.max = 100000; pages.step = 1;
    let editing = null;
    editor.addEventListener('submit', event => event.preventDefault());

    const tracking = element('input');
    tracking.type = 'checkbox';
    const trackingLabel = element('label', 'Track only (already read or reward history unknown)');
    trackingLabel.className = 'wc292-tracking';
    trackingLabel.prepend(tracking);

    function openBookEditor(book=null){
      editor.querySelector('.edition-controls')?.remove();
      editing=book;
      title.value=book?.title||'';author.value=book?.author||'';pages.value=book?.pages??'';
      tracking.checked=!!book&&book.rewardEligible!==true;
      editor.querySelectorAll('button,.wc292-copy, .wc292-book-editor-status').forEach(node=>node.remove());
      editor.className='wc292-book-editor';
      const previous = !editing && local && localBooks();
      if (previous?.length) {
        const label=element('label','Copy details from your previous local wheel');
        label.className='wc292-copy';
        const select=element('select');
        select.add(new Option('Choose a local title',''));
        previous.forEach((entry,index)=>select.add(new Option(entry.title,String(index))));
        select.onchange=()=>{
          if(select.value==='')return;
          const entry=previous[Number(select.value)];
          choice?.clear();title.value=entry.title;author.value=entry.author;pages.value='';tracking.checked=true;pages.focus();
        };
        label.append(select);editor.prepend(label);
      }
      tracking.disabled=!!editing&&editing.rewardEligible!==true;
      editor.append(trackingLabel);
      const feedback=element('p');
      feedback.className='wc292-book-editor-status';
      feedback.setAttribute('role','alert');
      const dialog=openDialog(editing?'Edit Book Details':'Add Book',editor);
      const choice=window.wcEditions?.picker({anchor:pages.parentElement,title,author,pages,buddy:true,valid:()=>!closed&&dialog.open&&can('books')&&editing===book});
      dialog.addEventListener('close',()=>choice?.dispose(),{once:true});
      const save=button(editing?'Save book details':'Add shared book',async()=>{
        const name=title.value.trim(),writer=author.value.trim(),pageInput=pages.value.trim(),count=Number(pageInput);
        if(!name){
          feedback.textContent='Enter a title.';return;
        }
        if(!booksReady||!catalogReady){
          feedback.textContent='The saved bookshelf is still connecting. Try again in a moment.';return;
        }
        if(listens.some(item=>bookTitle(item.title)===bookTitle(name))){
          feedback.textContent='This title already has a saved audiobook. Open or restore it to preserve progress.';return;
        }
        const sameTitle=books.filter(item=>item.id!==editing?.id&&bookTitle(item.title)===bookTitle(name));
        const matches=sameTitle.filter(item=>bookTitle(item.author)===bookTitle(writer));
        if(sameTitle.length!==matches.length){
          feedback.textContent='A saved print record with this title has different author details. Review the earlier record first.';return;
        }
        if(matches.length){
          const original=matches.length===1?matches[0]:null;
          if(editing||!original?.deletedAt){
            feedback.textContent='That book already exists. Check the shelf or Removed books.';return;
          }
          const useSavedPages=!writer&&!pageInput;
          if(!useSavedPages&&count!==original.pages){
            feedback.textContent='To re-add the deleted book, use its original title, author and page count ('+original.pages+' pages).';return;
          }
          if(!mineReady){
            feedback.textContent='Your saved reading status is still loading. Try again in a moment.';return;
          }
          save.disabled=true;
          try{
            const message='Re-add '+reAddDetails(original)+' to the shelf?'+savedReadStatus(original)+' '+retainHistory;
            if(!await window.wc244Confirm(message))return;
            if(closed||!can('books')||!dialog.open)throw changed();
            const restored=await service.reAdd(original,{title:name,author:writer,pages:original.pages});
            dialog.close();
            notify(restored?'Original book re-added. Its saved reading history was kept.':'The original book is already on the shelf.');
          }catch(error){feedback.textContent=error.message;}
          finally{save.disabled=false;}
          return;
        }
        if(!Number.isSafeInteger(count)||count<1||count>100000){
          feedback.textContent='Enter a total of 1–100,000 pages.';return;
        }
        const knownLocal=local&&localBooks().some(item=>bookTitle(item.title)===bookTitle(name));
        save.disabled=true;
        try{
          const item=await service.saveBook(editing,{title:name,author:writer,pages:count,rewardEligible:!tracking.checked&&!knownLocal});
          dialog.close();notify(editing?'Book details saved.':'Book added to this adventure.');
          if(!editing&&!state.winner&&!books.some(isActive)){
            await service.start(state.revision,item.id);
            startPosition(item,false,null,()=>{preferredBook=item.id;draw();});
          }
        }catch(error){feedback.textContent=error.code==='permission-denied'?
          'The title could not be saved. Refresh Wheel Child and check your book permissions. Your existing reading history is unchanged.':error.message;}
        finally{save.disabled=false;}
      });
      editor.append(feedback,save,button('Cancel',()=>dialog.close()));
    }

    function draftKey(book){
      return 'wc-shared-reading-draft-v1:'+viewer+':'+groupId+':'+book.id;
    }
    const storageHint='Browser storage is unavailable. Allow site storage, then reopen Edit reading. Do not clear your data.';
    function readingDraft(book){
      if(!groupId)return null;
      let raw;
      try{raw=localStorage.getItem(draftKey(book));}
      catch{return {unavailable:true};}
      if(raw===null)return null;
      const invalid={invalid:true,raw};
      let draft;
      try{draft=JSON.parse(raw);}catch{return invalid;}
      const validPages=n=>Number.isInteger(n)&&n>=1&&n<=100000;
      if(!draft||!['pages','percent'].includes(draft.mode)||
         !Number.isSafeInteger(draft.value)||draft.value<0||
         (draft.finish!==undefined&&typeof draft.finish!=='boolean')||
         (draft.revision!==undefined&&(!Number.isSafeInteger(draft.revision)||draft.revision<0))||
         (draft.pages!==undefined&&!validPages(draft.pages))||
         (draft.valuePages!==undefined&&!validPages(draft.valuePages)))return invalid;
      const limit=draft.mode==='percent'?1000:(draft.valuePages??draft.pages??book.pages);
      if(draft.value>limit||(draft.finish&&draft.value!==limit))return invalid;
      return {raw,mode:draft.mode,value:draft.value,finish:draft.finish,revision:draft.revision,pages:draft.pages};
    }
    function draftOwner(book){
      return !closed&&selectedBook===book.id&&members().includes(viewer)&&
        window.wcFirebase?.auth.currentUser?.uid===viewer&&window.wcAccountActions?.getUser()?.uid===viewer&&
        window.wcAdventureGuard?.valid();
    }
    function draftCurrent(book,own,draft){
      const progress=mineFor(book.id),currentBook=bookById(book.id),latest=readingDraft(book);
      return draftOwner(book)&&isActive(currentBook)&&currentBook.pages===book.pages&&
        !currentBook.deletedAt&&!excluded.has(viewer)&&!progress?.completedAt&&
        !progress?.dnf&&progress?.revision===own.revision&&audioFor(viewer)?.format!=='audio'&&
        !draft?.unavailable&&!latest?.unavailable&&latest?.raw===draft?.raw;
    }
    function saveReadingDraft(book,own,draft,mode,value,finish){
      try{
        if(!groupId||draft?.invalid||!draftCurrent(book,own,draft))return false;
        // Editing an offline copy never upgrades its evidence, including legacy drafts.
        const revision=draft?draft.revision:own.revision,pages=draft?draft.pages:book.pages;
        // A corrected position can use a new page count while retaining its original base.
        const valuePages=mode==='pages'&&pages!==book.pages?book.pages:undefined;
        localStorage.setItem(draftKey(book),JSON.stringify({mode,value,finish,revision,pages,valuePages,id:crypto.randomUUID()}));
        return true;
      }catch{return false;}
    }
    function clearReadingDraft(book,draft){
      if(typeof draft?.raw!=='string'||!draftOwner(book))return;
      try{if(localStorage.getItem(draftKey(book))===draft.raw)localStorage.removeItem(draftKey(book));}
      catch{/* A confirmed save must not be reported as failed if local cleanup fails. */}
    }
    const position=record=>record.mode==='pages'?'page '+record.value:record.value/10+'%';
    const staleDraft=(d,book,own)=>d&&(!Number.isInteger(d.revision)||d.revision!==own.revision||d.pages!==book.pages);
    function comparison(d,book,own){
      return (navigator.onLine?'Current shared position':'Last known shared position')+' · '+position(own)+' ('+book.pages+' pages). Device draft · '+position(d)+(d.pages?' ('+d.pages+' pages)':'')+'.';
    }
    function editReading(book, own) {
      const form=element('form'), toggle=element('div'), row=element('div');
      form.className='wc292-edit-reading';
      toggle.className='wc187-toggle';
      row.className='wc187-pages';
      const field=input(row,'Pages read','number','');
      const label=field.parentElement;
      field.required=true;
      const total=element('span','of '+book.pages+' pages');
      row.append(total);
      const feedback=element('p');
      feedback.setAttribute('role','status');
      const pagesButton=button('#',()=>changeMode('pages'));
      const percentButton=button('%',()=>changeMode('percent'));
      pagesButton.setAttribute('aria-label','Use pages');
      percentButton.setAttribute('aria-label','Use percentage');
      toggle.append(pagesButton,percentButton);
      const save=element('button','Save reading progress');
      save.type='submit';
      const cancel=button('Cancel',()=>dialog.close());
      form.append(toggle,row,feedback,save,cancel);

      const draft=readingDraft(book);
      const conflict=staleDraft(draft,book,own);
      let blocked=!!(conflict||draft?.finish),mode=draft?.mode||own.mode;
      const options=element('div');
      if(blocked){
        const info=element('p',draft.unavailable?storageHint:
          draft.invalid?'This book’s device draft is damaged or has invalid values. Discarding it permanently removes only this draft. Your shared position will stay unchanged.':
          comparison(draft,book,own)+(draft.finish?" Pending finish. Use “I'm finished!” online to confirm completion.":
          ' The original position or page count changed or could not be verified.'));
        options.append(info);
        if(!draft.unavailable){
          const discard=draft.invalid?'Discard invalid draft':draft.finish?'Discard pending finish':'Keep shared position and discard draft';
          options.append(button(discard,async()=>{
            if(draft.invalid&&!await window.wc244Confirm('Permanently discard only the invalid device draft for '+book.title+'? This cannot be undone.'))return;
            if(!dialog.open||!draftCurrent(book,own,draft)){feedback.textContent=changed().message;return;}
            clearReadingDraft(book,draft);
            if(readingDraft(book)){feedback.textContent='Draft was not discarded.';return;}
            dialog.close();draw();
          }));
          if(!draft.invalid&&!draft.finish)options.append(button('Use draft as correction',()=>{
            if(!dialog.open||!draftCurrent(book,own,draft)){feedback.textContent=changed().message;return;}
            blocked=false;options.hidden=true;
            save.disabled=field.disabled=pagesButton.disabled=percentButton.disabled=false;
            feedback.textContent='Review the correction, then save. Your highest milestone stays recorded.';
            field.focus();
          }));
        }
        form.prepend(options);
        save.disabled=field.disabled=pagesButton.disabled=percentButton.disabled=true;
      }
      function render(value){
        label.firstChild.textContent=mode==='pages'?'Pages read':'Percentage complete';
        field.min=0;
        field.max=mode==='pages'?book.pages:100;
        field.step=mode==='pages'?1:0.1;
        field.value=value;
        total.hidden=mode!=='pages';
        pagesButton.setAttribute('aria-pressed',String(mode==='pages'));
        percentButton.setAttribute('aria-pressed',String(mode==='percent'));
      }
      function changeMode(next){
        if(mode===next)return;
        const value=field.value===''?'':Number(field.value);
        mode=next;
        render(value===''?'':mode==='pages'?Math.round(value*book.pages/100):Math.round(value*1000/book.pages)/10);
        feedback.textContent='';
      }
      render((draft?.value??own.value)/(mode==='percent'?10:1));
      if(draft&&!blocked)feedback.textContent='Offline draft. Save to share it with your Buddy Read.';
      const dialog=openDialog('Edit reading',form);
      progressDialog=dialog;
      dialog.addEventListener('close',()=>{
        if(progressDialog===dialog)progressDialog=null;
        shelf.querySelector('[data-wc292-focus="edit-reading"]')?.focus({preventScroll:true});
      },{once:true});
      field.focus();
      form.onsubmit=async event=>{
        event.preventDefault();
        if(blocked||save.disabled||closed)return;
        if(!dialog.open||!draftCurrent(book,own,draft)){feedback.textContent=changed().message;return;}
        const value=Number(field.value);
        const scaled=mode==='pages'?value:Math.round(value*10);
        save.disabled=field.disabled=pagesButton.disabled=percentButton.disabled=true;
        feedback.textContent='Saving shared progress…';
        try{
          if(!navigator.onLine){
            if(!saveReadingDraft(book,own,draft,mode,scaled,false))throw Error('This device could not store the draft.');
            progressStatus.textContent='Progress saved on this device. Open Edit reading and save to share it online.';
            dialog.close();draw();return;
          }
          await service.save(book,own.revision,mode,scaled,false,audioFor(viewer));
          clearReadingDraft(book,draft);
          if(dialog.open){
            progressStatus.textContent='Progress saved · '+percent(book,{mode,value:scaled}).toFixed(1)+'%.';
            dialog.close();
          }
        }catch(error){
          feedback.textContent=error.code==='permission-denied'
            ? 'This update was denied. Check that you are still a reader and this is still the current book.'
            : error.code==='unavailable'&&dialog.open&&saveReadingDraft(book,own,draft,mode,scaled,false)
              ? 'Progress saved on this device. Reconnect and reopen Edit reading to review it.' : error.message;
        }finally{
          save.disabled=field.disabled=pagesButton.disabled=percentButton.disabled=false;
        }
      };
    }

    function removeBook(book){
      const text='Remove '+book.title+' from this adventure and its Wheel? Reading history and earned rewards will be kept.';
      return window.wc244Confirm(text).then(async ok=>{
        if(!ok)return;
        await service.remove(state.revision,book.id);
        notify('Book removed. Reading history was kept.');
      });
    }

    function available(item){
      return item&&!item.removedAt&&!isActive(item);
    }
    function canStart(item){
      return !closed&&can('books')&&mineReady&&state&&available(item);
    }
    async function startExisting(item,revision){
      const check=()=>{
        if(!canStart(bookById(item.id))||state.revision!==revision)throw changed();
      };
      if(!mineReady)throw new Error('Saved reader progress is still loading. Try again in a moment.');
      check();
      const own=mineFor(item.id);
      const pending=state.winner&&state.winner!==item.id?state.winner:'';
      const clearWinner=pending&&can('wheel')?pending:'';
      const pendingLabel=wheelEntry(pending)?.title||'the selected title';
      const wheelNote=pending?(clearWinner
        ? ' This will clear the pending Wheel result for '+pendingLabel+'. The title stays on the Wheel.'
        : ' The pending Wheel result for '+pendingLabel+' will stay queued.'):'';
      const label=item.startedAt?'Resume':'Start';
      if((own||pending)&&!await window.wc244Confirm(label+' '+item.title+' as a shared read? Everyone keeps their saved progress.'+wheelNote))return;
      const done=()=>{preferredBook=item.id;draw();};
      const start=()=>{
        check();
        if(clearWinner&&!can('wheel'))throw changed();
        return service.start(revision,item.id,null,item,clearWinner);
      };
      if(!own)return startPosition(item,false,start,done);
      await start();
      done();
    }

    async function permanentlyRemove(item){
      const reAdd=bookTitle(item.author)
        ? ' To bring it back later, add the original title, author and page count.'
        : ' To bring it back later, enter the original title with the author blank and choose the saved record.';
      const message='Delete '+item.title+' from the shared catalog? It will disappear from Removed books and the Lounge picker.'+
        reAdd+' Saved progress, completed reads, rewards and discussions will be kept.';
      if(!await window.wc244Confirm(message))return;
      if(closed||!can('books'))throw changed();
      await service.deleteRecord(item.id,item.removedAt);
      notify('Book deleted from the shared catalog. Reading history was kept.');
    }

    // This preference applies to one removal on this device. Restore and re-remove makes it visible again.
    let showHidden=false;
    const hiddenKey=item=>'wc-hidden-removal-v1:'+JSON.stringify([viewer,groupId,item.id]);
    const stamp=item=>item.removedAt.seconds+':'+item.removedAt.nanoseconds;
    function hiddenHere(item){
      try{return !!item.removedAt&&localStorage.getItem(hiddenKey(item))===stamp(item);}
      catch{return false;}
    }
    function toggleHidden(item){
      const current=bookById(item.id);
      if(closed||!can('books')||!current?.removedAt||stamp(item)!==stamp(current))throw changed();
      try{
        if(hiddenHere(item))localStorage.removeItem(hiddenKey(item));
        else{localStorage.setItem(hiddenKey(item),stamp(item));showHidden=false;}
      }catch{throw new Error('This device could not save the visibility preference.');}
    }

    async function changeDnf(item,own){
      const onHold=isOnHold(item);
      const action=own.dnf
        ? (onHold?'Undo DNF for '+item.title+'?':'Resume '+item.title+' from your saved progress? Previously earned rewards won’t repeat.')
        : 'Mark '+item.title+' as Did Not Finish (DNF) for yourself? Your group can see this status. Your progress and earned rewards stay saved.';
      const context=onHold?' The shared book will stay on hold.':own.dnf?'':' Other readers can continue.';
      if(!await window.wc244Confirm(action+context))return;
      const current=bookById(item.id);
      const eligible=onHold?isOnHold(current):selectedBook===item.id&&isActive(current)&&!excluded.has(viewer);
      if(closed||!eligible)throw changed();
      await service.setDnf(item.id,own.revision,!own.dnf,onHold);
      if(closed)return;
      if(onHold)notify(own.dnf?'DNF undone. The shared book is still on hold.':'Marked DNF for you. The shared book is still on hold.');
      else if(selectedBook===item.id)progressStatus.textContent=own.dnf?'Resumed at your saved progress.':'Marked DNF for you only.';
    }

    function bookOptions(item,own){
      const options=[];
      if(can('books')&&!item.deletedAt){
        if(item.removedAt)options.push(['Restore book',async()=>{
          await service.restore(item.id);
          notify('Book restored. Start or resume it from Active reads.');
        }],['Delete Record',()=>permanentlyRemove(item)],
          [hiddenHere(item)?'Unhide on this device':'Hide from Removed books on this device',()=>toggleHidden(item)]);
        else{
          if(!item.startedAt)options.push(['Edit Book Details',()=>openBookEditor(item)]);
          const revision=state.revision;
          if(available(item))options.push([item.startedAt?'Resume shared book':'Start shared book',()=>startExisting(item,revision)]);
          if(isActive(item))options.push(['Archive shared book',()=>service.archive(revision,item.id)]);
          options.push(['Remove Book',()=>removeBook(item)]);
        }
      }
      if(isOnHold(item)){
        const listen=listenForMe(item.id);
        if(listen&&!listen.meter?.done)options.push([listen.paused?'Undo DNF':'DNF for me',()=>changeHeldListen(item,listen)]);
        else if(!listen&&canMarkDnf(own))options.push([own.dnf?'Undo DNF':'DNF for me',()=>changeDnf(item,own)]);
      }
      if(item.id===selectedBook&&isActive(item)&&!finished(item.id)){
        if(own?.dnf)return [...options,['Resume my read',()=>changeDnf(item,own)]];
        if(audioFor(viewer)?.format!=='audio'){
          if(own?.revision===0&&own?.value===0&&!Object.hasOwn(own,'start'))options.push(
            ['Set starting position',()=>startPosition(item,true)]);
          else if(canMarkDnf(own)&&!excluded.has(viewer))options.push(['DNF for me',()=>changeDnf(item,own)]);
        }
        options.push([excluded.has(viewer)?'Join this read':'Sit out this book',
          ()=>service.setParticipation(item.id,viewer,excluded.has(viewer))]);
      }
      return options;
    }

    function progressBars(book,own,participants){
      const roster=element('ul');
      roster.className='wc292-reader-progress';
      roster.setAttribute('aria-label','Reader progress');
      const shown=[viewer,...participants.filter(uid=>uid!==viewer)];
      for(const uid of shown){
        const row=element('li'), label=uid===viewer?'Your progress':readerName(uid)+' progress';
        const entry=uid===viewer?own:readers.find(entry=>entry.uid===uid);
        const heading=element('div');heading.className='row';
        const tracking=audioFor(uid);
        heading.append(element('strong',label+(tracking?.meter?.done?' · Finished':tracking?.paused?' · DNF':'')));
        const audio=tracking?.format==='audio';
        const amount=audio?audioTracking.percent(tracking):entry?percent(book,entry):0;
        heading.append(element('span',amount===null?'Duration unknown':amount.toFixed(1)+'%'));
        const units=audio?audioTracking.position(tracking):
          entry?.mode==='pages'?entry.value+' / '+book.pages+' pages':'';
        if(units)row.append(heading,element('small',units));
        else row.append(heading);
        if(amount===null){roster.append(row);continue;}
        const bar=element('div'),fill=element('div');
        bar.className='bar';fill.className='fill';fill.style.width=amount+'%';
        bar.setAttribute('role','progressbar');
        bar.setAttribute('aria-label',label);
        bar.setAttribute('aria-valuenow',String(amount));
        bar.append(fill);row.append(bar);roster.append(row);
      }
      return roster;
    }

    function readingPartners(book,memberIds){
      const partners=libraryLabel('partners',false);
      partners.className='wc292-partners';
      partners.append(element('summary','Reading Partners'));
      for(const uid of memberIds.filter(uid=>uid!==viewer)){
        const row=element('div');
        const inactive=excluded.has(uid);
        const dnf=audioFor(uid)?.paused||readers.some(entry=>entry.uid===uid&&entry.dnf);
        row.append(element('span',readerName(uid)+(dnf?' · DNF':inactive?' · Sitting out':'')));
        if(can('books')&&!dnf)row.append(action(inactive?'Add reader':'Remove reader',()=>service.setParticipation(book.id,uid,inactive)));
        partners.append(row);
      }
      return partners;
    }

    async function changeHeldListen(item,record){
      const message=record.paused?'Undo your DNF? The shared book will remain archived.':
        'Mark this audiobook Did Not Finish for yourself? Your saved position is retained; the shared book stays archived.';
      if(!await window.wc244Confirm(message))return;
      if(item.id.startsWith('listen-'))await service.audioCatalog().progress(item.id,record.revision,{paused:!record.paused});
      else await service.saveAudio(item.id,record.revision,{paused:!record.paused});
    }
    function historySection(title,items,kind){
      const section=libraryLabel(kind,true);
      section.className='wc292-history';
      section.append(element('summary',title));
      if(kind==='removed'){
        const count=items.filter(hiddenHere).length;
        if(count){
          section.append(button(showHidden?'Hide again':'Show hidden ('+count+')',()=>{showHidden=!showHidden;draw();}));
          if(!showHidden)items=items.filter(item=>!hiddenHere(item));
        }
      }
      const list=element('ul');
      list.className='tbr-list';
      list.setAttribute('aria-label',kind==='library'?'Shared catalogue and archive':title);
      for(const item of items){
        const own=mineFor(item.id), row=element('li'), info=element('div');
        info.append(element('strong',item.title));
        const parts=[item.author],listen=listenForMe(item.id);
        if(listen){
          parts.push(listen.meter?.done?'Finished · '+listen.meter.done.toDate().toLocaleDateString():listen.paused?'DNF':'Listening');
          parts.push(audioTracking.position(listen));
        }else if(own?.completedAt){
          parts.push(new Date(own.completedAt.toMillis()).toLocaleDateString());
          const known=historyReaders.get(item.id);
          if(known?.length)parts.push('Read with '+known.join(', '));
          if(!historyReaders.has(item.id)){
            historyReaders.set(item.id,null);
            service.history(item.id).then(entries=>Promise.all(entries.filter(entry=>entry.uid!==viewer)
              .map(entry=>resolveReaderName(entry.uid)))).then(names=>{
                historyReaders.set(item.id,names);draw();
              }).catch(()=>historyReaders.set(item.id,[]));
          }
        }else if(own)parts.push((own.dnf?'DNF · ':isActive(item)?'Your progress: ':'On Hold · ')+percent(item,own).toFixed(1)+'%');
        else if(item.archivedAt)parts.push('Archived');
        const meta=element('small',parts.filter(Boolean).join(' · '));
        meta.className='muted';
        info.append(meta);row.append(info);
        const options=item.id.startsWith('listen-')?
          (item.archived?(listen&&!listen.meter?.done?[[listen.paused?'Undo DNF':'DNF for me',()=>changeHeldListen(item,listen)]]:[])
           :[['Open audiobook',()=>pickListen(item.id)]]):bookOptions(item,own);
        if(options.length)row.append(manager(item,options));
        list.append(row);
      }
      if(!items.length)list.append(element('li',kind==='removed'?'All removed books are hidden on this device.':'No reads yet.'));
      section.append(list);shelf.append(section);
    }

    function audioControls(book, own, record) {
      const section=element('div');
      const current=()=>!closed&&selectedBook===book.id&&!excluded.has(viewer);
      const save=changes=>{
        if(!current())throw changed();
        return service.saveAudio(book.id,record?.revision||0,changes);
      };
      if(record?.format==='audio'){
        section.append(element('p',audioTracking.listeningStatus(record,rewardEligible(book,own))));
        if(record.meter?.done)return section;
        const finish=audioTracking.finishControl(record,save);
        if(finish&&!own?.dnf)section.append(finish);
        if(!record.paused&&!own?.dnf)section.append(action('Switch to pages or percentage',async()=>{
          if(await window.wc244Confirm('Return to your saved pages or percentage? Listening progress stays saved.'))
            await save({format:'print',paused:false});
        }));
        if(!own?.dnf) section.append(action(record.paused?'Resume my listen':'DNF my listen',async()=>{
          const message=record.paused?'Resume from your saved listening position?':
            'Mark this audiobook as Did Not Finish for yourself? Your group can see this status. Your position stays saved.';
          if(await window.wc244Confirm(message))await save({paused:!record.paused});
        }));
      }
      if(!record?.paused&&!own?.dnf){
        const label=record?.format==='audio'?'Edit listening progress':'Track as audiobook';
        const edit=button(label,()=>{
          audioDialog=audioTracking.edit({title:book.title,record,current,save});
        });
        edit.dataset.wc292Focus='audio-tracking';
        section.append(edit);
      }
      return section;
    }

    function shelfView() {
      const heading=element('h2','Currently Reading');
      heading.className='wc292-current-heading';
      shelf.append(heading);
      const hint=element('p','Start a Wheel result or add a book to this Buddy Read.');
      hint.className='hint';shelf.append(hint);
      const activeBooks=[...books.filter(isActive),...listens.filter(item=>!item.archived)];
      const book=chosenListen?null:activeBooks.find(item=>item.id===selectedBook);
      const active=element('div'), label=element('label','Active reads ('+activeBooks.length+')');
      active.className='wc-active-read-row';
      const select=element('select');
      select.dataset.wc292Focus='active-read-picker';
      if(!book&&!chosenListen)select.add(new Option('No active book','current'));
      for(const item of activeBooks){
        select.add(new Option((item.id.startsWith('listen-')?'Audio · ':'')+item.title+(item.author?' · '+item.author:''),item.id));
      }
      const revision=state.revision;
      const choices=books.filter(canStart);
      for(const item of choices)select.add(new Option((item.startedAt?'Resume · ':'Start · ')+item.title+
        (item.author?' · '+item.author:''),item.id));
      select.value=chosenListen||book?.id||'current';
      select.disabled=activeBooks.length+choices.length===0;
      select.onchange=()=>{
        const id=select.value;
        if(activeBooks.some(item=>item.id===id)){
          if(id.startsWith('listen-')){pickListen(id);return;}
          pendingListen='';chosenListen='';preferredBook=id;draw();return;
        }
        select.value=chosenListen||book?.id||'current';
        const item=choices.find(item=>item.id===id);
        if(item)performAction(()=>startExisting(item,revision));
      };
      if(activeBooks.length)hint.textContent='Choose an active read to view or update your progress. Other readers keep their own selection.';
      else if(choices.length)hint.textContent='Choose a book below to start or resume the shared read.';
      else if(!can('books'))hint.textContent='A host or book manager can start a shared read.';
      if(state.winner){
        const wheelHint=element('p','The Wheel selected '+(wheelEntry(state.winner)?.title||'a book')+'.');
        wheelHint.className='hint';shelf.append(wheelHint);
      }
      label.htmlFor='wcSharedActiveRead';
      select.id=label.htmlFor;
      active.append(select);
      if(can('books'))active.append(button('+ Add book',()=>openBookEditor()));
      shelf.append(label,active);
      if(book){
        const own=mineFor(book.id), memberIds=members(), sittingOut=excluded.has(viewer);
        const audioRecord=audioFor(viewer), listening=audioRecord?.format==='audio';
        const summary=element('div'), details=element('div');
        summary.className='wc183-read-summary';
        const title=element('strong',book.title), author=element('small',(book.author?book.author+' · ':'')+book.pages+' pages');
        title.className='wc292-current-title';
        author.className='wc292-current-author';
        details.append(title,author);
        summary.append(details);
        if(!listening&&!sittingOut&&!own?.dnf&&!own?.completedAt){
          const edit=button(own?'Edit reading':'Begin my read',()=>own?editReading(book,own):startPosition(book));
          edit.className='wc292-edit-button';
          edit.dataset.wc292Focus='edit-reading';
          summary.append(edit);
        }
        const options=bookOptions(book,own);
        if(options.length)summary.append(manager(book,options));
        shelf.append(summary);
        const card=element('section');
        card.setAttribute('aria-label','Currently reading');
        if(audioReady&&!sittingOut&&!own?.completedAt)card.append(audioControls(book,own,audioRecord));
        if(audioRecord?.paused)card.append(element('p','Did Not Finish · Your listening position is saved.'));
        if(own?.dnf)card.append(element('p','Did Not Finish · Your progress and rewards are saved.'),
          action('Resume my read',()=>changeDnf(book,own)));
        else if(sittingOut)card.append(element('p','You are sitting out this book.'),action('Join this read',()=>service.setParticipation(book.id,viewer,true)));
        else if(own?.completedAt)card.append(element('p','You finished this book.'));
        if(!listening&&!rewardEligible(book,own))card.append(element('p','Tracking only. This read does not award shared companion rewards.'));
        card.append(progressStatus);
        const draft=readingDraft(book);
        if(draft&&!listening&&!own?.completedAt)card.append(element('p',draft.unavailable?storageHint:draft.invalid?'Invalid device draft · open Edit reading to review.':
          draft.finish?"Pending finish · confirm online with “I'm finished!”":'Device draft · '+position(draft)+' · review in Edit reading.'));
        if(window.wcBuddyNewsStore?.enabled(viewer)){
          const evidence=window.WheelChildBuddyNews.checkpoints({groupId,viewer,book,memberIds,readerName,
            current:()=>!closed&&selectedBook===book.id&&members().join(',')===memberIds.join(',')});
          card.append(evidence);
        }
        card.append(progressBars(book,own,memberIds.filter(uid=>!excluded.has(uid)&&!readers.some(entry=>entry.uid===uid&&entry.dnf))));
        const milestones=element('p','Eligible reading milestones at 25%, 50%, 75% and 100% contribute to the shared Pages reward bar.');
        milestones.className='muted';card.append(milestones,readingPartners(book,memberIds));
        if(own&&!listening&&!own.completedAt&&!own.dnf&&!sittingOut){
          const finish=action("I'm finished!",async()=>{
            if(draft?.unavailable)throw Error(storageHint);
            if(!draftCurrent(book,own,draft))throw changed();
            if(draft?.invalid)throw Error('Open Edit reading to review the invalid device draft first.');
            const review=draft?comparison(draft,book,own)+' '+(staleDraft(draft,book,own)?'The draft may be outdated. ':'')+'Replace the draft and finish at 100%?':'Finish '+book.title+'?';
            if(!await window.wc244Confirm(review))return '';
            if(!draftCurrent(book,own,draft))throw changed();
            const last=own.mode==='pages'?book.pages:1000;
            if(!navigator.onLine){
              if(!saveReadingDraft(book,own,draft,own.mode,last,true))throw Error('This device could not store the draft.');
              return 'Finish saved on this device. Confirm again online to finish the shared read.';
            }
            try{await service.save(book,own.revision,own.mode,last,true,audioFor(viewer));}
            catch(error){
              if(error.code==='unavailable'&&saveReadingDraft(book,own,draft,own.mode,last,true)){
                return 'Finish saved on this device. Confirm again online to finish the shared read.';
              }
              throw error;
            }
            clearReadingDraft(book,draft);
            return 'Read finished and saved.';
          },true);
          finish.className='wc187-link';card.append(finish);
        }
        shelf.append(card);
      }else if(!chosenListen)shelf.append(element('p','There is no current shared book.'));
      shelf.append(audioRoot);
      shelf.append(element('hr'));
      const visible=[...books.filter(item=>!item.removedAt||finished(item.id)),
        ...listens.map(item=>({...item,archivedAt:item.archived}))];
      historySection('Reads for This Adventure',visible.filter(item=>!item.removedAt&&!item.archivedAt&&!listenForMe(item.id)?.paused&&!finished(item.id)),'library');
      historySection('Past Reads',visible.filter(item=>finished(item.id)),'past');
      historySection('Unfinished Reads',visible.filter(item=>(item.archivedAt||listenForMe(item.id)?.paused)&&!finished(item.id)&&!item.removedAt),'unfinished');
      const removed=books.filter(item=>item.removedAt&&!item.deletedAt);
      if(can('books')&&removed.length)historySection('Removed books',removed,'removed');
      if(isHost()){
        const prototype=libraryLabel('developer',false);
        prototype.append(element('summary','Prototype testing: completion timer'));
        const note=element('p','For testing the completed-book archive without waiting for the completion timer. Shared reading uses the server timer; use a Solo Adventure or a local emulator for this test.');
        note.className='hint';
        const tool=button('Make current book eligible to finish');
        tool.disabled=true;
        prototype.append(note,tool);shelf.append(prototype);
      }
    }

    function draw() {
      if (closed) return;
      if(pendingListen&&listens.some(item=>item.id===pendingListen&&!item.archived)){
        chosenListen=pendingListen;pendingListen='';
      }
      if(!listens.some(item=>item.id===chosenListen&&!item.archived))chosenListen='';
      if(!chosenListen&&!books.some(isActive))chosenListen=listens.find(item=>!item.archived)?.id||'';
      audioShelf?.select(chosenListen);
      const current=state&&(listens.find(item=>item.id===chosenListen)||books.find(item=>item.id===preferredBook&&isActive(item))||
        books.find(item=>item.id===selectedBook&&isActive(item))||
        books.find(item=>item.id===state.current&&isActive(item))||books.find(isActive));
      selectedBook=chosenListen?'':current?.id||'';
      if(selectedBook&&preferredBook===selectedBook)preferredBook='';
      subscribeToCurrentBook(selectedBook);
      onBooks?.([...books,...listens.map(item=>({...item,archivedAt:item.archived}))],chosenListen||selectedBook);
      const nextKey=current?.id||'';
      if(nextKey!==loungeKey){loungeKey=nextKey;onCurrent?.(current||null);}
      const focused=document.activeElement;
      const focusRoot=wheel.contains(focused)?wheel:shelf;
      const restore=focusRoot.contains(focused)&&focused.dataset.wc292Focus;
      controls.length=0;
      wheelTween?.cancel();
      wheel.replaceChildren();
      shelf.replaceChildren();
      if (!document.body.dataset.wc292LocalTab) wheelPanel.parentElement.querySelectorAll('.wc292-return').forEach(node=>node.remove());
      if (!state) {
        readingPlaceholder(wheel, 'Wheel List');
        readingPlaceholder(shelf, 'bookshelf');
      } else {
        wheelView();
        shelfView();
        shelf.append(element('p','Eligible reading earns shared companion XP per reader and one evolution credit per book.'));
      }
      if(restore)focusRoot.querySelector('[data-wc292-focus="'+restore+'"]')?.focus({preventScroll:true});
      else if(editor.contains(focused)&&focused.isConnected)focused.focus({preventScroll:true});
      if(pendingWinnerPopup&&(!can('books')||mineReady)&&wheelEntry(state?.winner)){
        pendingWinnerPopup=false;
        presentWheelWinner();
      }
    }

    function readingPlaceholder(panel, feature) {
      const text = {
        connecting: 'Connecting to the shared ' + feature + '…',
        slow: 'The shared ' + feature + ' is taking longer to load. Check your connection and try again.',
        missing: initPending ? 'Setting up this Buddy Read’s shared ' + feature + '…'
          : 'This Buddy Read’s shared ' + feature + ' hasn’t been set up yet. Ask the host to open this same Buddy Read from My Adventures.',
        denied: 'This account can’t access the shared ' + feature + '. Check that the Buddy Read invitation is still accepted.',
        failed: 'The shared ' + feature + ' could not load. Check your connection and try again.',
        'setup-denied': 'This account doesn’t have permission to set up the shared ' + feature + '. Ask the host to open this same Buddy Read.',
        'setup-failed': 'The shared ' + feature + ' could not be set up. Check your connection and try again.'
      };
      const status = element('p', text[readingLoad] || text.connecting);
      status.setAttribute('role', 'status');
      panel.append(status);
      if (['slow', 'denied', 'failed', 'setup-denied', 'setup-failed'].includes(readingLoad)) {
        const retry = button('Retry shared reading', watchSharedReading);
        retry.dataset.wc292Focus = 'retry-reading';
        panel.append(retry);
      }
    }

    function receiveReadingState(next, fromCache) {
      if (closed || (!next && fromCache)) return;
      clearTimeout(readingTimer);
      readingLoad = next ? 'ready' : 'missing';
      if (next?.revision !== state?.revision) {
        winnerDialog?.close();
        settleWheel(next);
      }
      state = next;
      hydrate();
      draw();
    }

    function subscribeToCurrentBook(id) {
      if (id !== subscribedBook) {
        stopProgress?.(); stopParticipation?.(); readers=[]; excluded=new Set(); progressDialog?.close();
        stopAudio?.(); audioDialog?.close(); audioReady=false; audioEntries=[];
        progressStatus.textContent=''; subscribedBook=id;
        const selected=subscribedBook;
        stopProgress=selected ? service.progress(selected,entries=>{
          if (closed || subscribedBook!==selected) return;
          readers=entries; draw();
        },unavailable) : null;
        stopAudio=selected&&audioTracking ? service.audio(selected,entries=>{
          if(closed||subscribedBook!==selected)return;
          audioEntries=entries;audioReady=true;draw();
        },()=>{
          if(closed||subscribedBook!==selected)return;
          audioDialog?.close();audioReady=false;audioEntries=[];draw();
        }) : null;
        stopParticipation=selected?service.participation(selected,entries=>{
          if(closed||subscribedBook!==selected)return;
          excluded=new Set(entries.filter(item=>!item.active).map(item=>item.uid));draw();
        },unavailable):null;
      }
    }

    function watchReadingState() {
      stopState?.();
      clearTimeout(readingTimer);
      readingLoad = 'connecting';
      initPending = false;
      readingTimer = setTimeout(() => {
        if (closed || readingLoad !== 'connecting' || state) return;
        readingLoad = 'slow';
        draw();
      }, 8000);
      stopState = service.state(receiveReadingState, error => {
        if (closed) return;
        clearTimeout(readingTimer);
        readingLoad = error.code === 'permission-denied' ? 'denied' : 'failed';
        winnerDialog?.close();
        settleWheel(null);
        state = undefined;
        subscribeToCurrentBook(null);
        draw();
      });
      draw();
    }

    function watchSharedReading() {
      unlisten.splice(0).forEach(stop => stop());
      subscribeToCurrentBook(null);
      notify('');
      watchReadingState();
      booksReady=false;
      unlisten.push(service.books((entries,ready)=>{books=entries;booksReady=ready;draw();},()=>{booksReady=false;unavailable();}));
      unlisten.push(service.wheelEntries(entries=>{wheelEntries=entries;draw();},unavailable));
      if(audioTracking&&service.myListens)unlisten.push(service.myListens(entries=>{
        listeningHistory=new Map(entries.filter(item=>item.format==='audio').map(item=>[item.book,item]));
        draw();
      },()=>{listeningHistory.clear();draw();}));
      unlisten.push(service.mine(entries=>{
        mine=entries;mineReady=true;
        if(mineFor(selectedBook)?.dnf)progressDialog?.close();
        draw();
      },unavailable));
    }

    watchSharedReading();

    return {
      refresh(){audioShelf?.refresh();if(winnerDialog?.open&&winnerRights!==[can('wheel'),can('books')].join())winnerDialog.close();hydrate();draw();},
      close(){
        closed=true; clearTimeout(readingTimer); stopState?.(); clearTimeout(wheelTimer); wheelTween?.cancel(); winnerDialog?.close(); onCurrent?.(null,true); stopProgress?.(); stopParticipation?.(); stopAudio?.(); audioDialog?.close(); dialogs.forEach(dialog=>dialog.close()); unlisten.forEach(stop=>stop());
        wheel.remove(); shelf.remove(); audioShelf?.close(); audioRoot.remove(); status.remove(); wheelStatus.remove();
        wheelPanel.parentElement.querySelectorAll('.wc292-return').forEach(node=>node.remove());
        delete document.body.dataset.wc292LocalTab;
      }
    };
  }};
}());
