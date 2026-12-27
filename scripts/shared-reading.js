/* Reading rewards are derived from committed progress and kept out of personal saves. */
(function () {
  'use strict';

  const emptyState = {revision: 0, wheel: [], winner: '', current: ''};
  const changed = () => new Error('This changed on another device. Review the latest state and try again.');
  const percent = (book, progress) => progress
    ? (progress.mode === 'pages' ? 100 * progress.value / book.pages : progress.value / 10) : 0;
  const amount = (book, mode, value) => value * (mode === 'pages' ? 1000 : book.pages);
  const milestones = (peak, pages) => Math.floor(peak / (pages * 250));
  const completionXP = pages => pages < 100 ? 25 : pages < 200 ? 75 : pages < 400 ? 150
    : pages < 600 ? 200 : pages < 800 ? 250 : 300;
  const evolutionUnits = pages => pages <= 250 ? 1 : pages < 600 ? 2 : pages < 800 ? 3 : 4;
  const blankRewards = {xp: 0, completed: 0, units: 0, serial: 0};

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


  function connect({db, doc, collection, query, where, onSnapshot, runTransaction, serverTimestamp}, group, uid, isCurrent = () => true) {
    const root = ['wcGroups', group];
    const stateRef = doc(db, ...root, 'readingState', 'current');
    const bookRef = id => doc(db, ...root, 'readingBooks', id);
    const progressRef = book => doc(db, ...root, 'readingProgress', book + '_' + uid);
    const booksRef = collection(db, ...root, 'readingBooks');
    const progressRefList = collection(db, ...root, 'readingProgress');
    const watchDocs = (ref, onData, onError) => onSnapshot(ref,
      snapshot => onData(snapshot.docs.map(entry => ({...entry.data(), id: entry.id}))), onError);

    function change(revision, update) {
      return runTransaction(db, async tx => {
        const state = (await tx.get(stateRef)).data();
        if (state?.revision !== revision) throw changed();
        const next = await update(tx, state);
        tx.update(stateRef, {...next, revision: revision + 1});
      });
    }

    return {
      state(onData, onError) {
        return onSnapshot(stateRef, snapshot => onData(snapshot.data() || null), onError);
      },
      books: (onData, onError) => watchDocs(booksRef, onData, onError),
      mine: (onData, onError) => watchDocs(query(progressRefList, where('uid', '==', uid)), onData, onError),
      progress: (book, onData, onError) => watchDocs(query(progressRefList, where('book', '==', book)), onData, onError),
      initialize: () => runTransaction(db, async tx => {
        if (!(await tx.get(stateRef)).exists()) tx.set(stateRef, emptyState);
      }),
      async saveBook(book, data) {
        const identity=JSON.stringify([data.title,data.author].map(text=>text.trim().normalize('NFC').toLowerCase()));
        const digest=book ? null : await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
        const id=book?.id||Array.from(new Uint8Array(digest),part=>part.toString(16).padStart(2,'0')).join('');
        const ref = bookRef(id);
        return runTransaction(db, async tx => {
          const old = (await tx.get(ref)).data();
          if (book) {
            if (!old || old.startedAt || ['title','author','pages'].some(key=>old[key]!==book[key])) throw changed();
            tx.update(ref, {...data, rewardEligible: old.rewardEligible === true && data.rewardEligible});
          } else {
            if(old)throw new Error('That book is already on the shelf.');
            tx.set(ref, {...data, startedAt: null, archivedAt: null});
          }
        });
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
      spin(revision) {
        // Keep the client's draw fixed across Firestore transaction retries.
        const draw = Math.random();
        return change(revision, (_tx, state) => {
          if (state.winner || state.wheel.length < 2) throw changed();
          return {winner: state.wheel[Math.floor(draw * state.wheel.length)]};
        });
      },
      clear: revision => change(revision, () => ({winner: ''})),
      start(revision, book) {
        return change(revision, async (tx, state) => {
          if (state.current || (state.winner && state.winner !== book)) throw changed();
          const ref = bookRef(book);
          const saved = (await tx.get(ref)).data();
          if (!saved || (saved.startedAt && !saved.archivedAt)) throw changed();
          tx.update(ref, {startedAt: saved.startedAt || serverTimestamp(), archivedAt: null});
          return {current: book, winner: ''};
        });
      },
      archive(revision, book) {
        return change(revision, (tx, state) => {
          if (state.current !== book) throw changed();
          tx.update(bookRef(book), {archivedAt: serverTimestamp()});
          return {current: ''};
        });
      },
      join(book, mode) {
        return runTransaction(db, async tx => {
          const ref = progressRef(book);
          if ((await tx.get(ref)).exists()) return;
          tx.set(ref, {uid, book, mode, value: 0, peak: 0, startedAt: serverTimestamp(), completedAt: null, revision: 0});
        });
      },
      async save(book, revision, mode, value, finish = false) {
        let attempted, creature;
        const transact = (denied, previous) => runTransaction(db, async tx => {
          attempted = undefined;
          if (!isCurrent()) throw changed();
          const ref = progressRef(book.id);
          const old = (await tx.get(ref)).data();
          if (old?.revision !== revision || old.completedAt) throw changed();
          const units = amount(book, mode, value);
          const seconds = Math.max(0, Math.floor((Date.now() - old.startedAt.toMillis()) / 1000));
          if (units > seconds * 25 || (units === book.pages * 1000 &&
              (seconds < 3600 || units > (seconds - seconds % 60) * 25))) {
            throw new Error('This is ahead of the reading-time limit of 90 pages per hour, with at least one hour before completion.');
          }
          const currentBook = (await tx.get(bookRef(book.id))).data();
          if (!currentBook || currentBook.pages !== book.pages) throw changed();
          const peak = Math.max(old.peak, units);
          const xp = currentBook.rewardEligible === true
            ? 25 * (milestones(peak, book.pages) - milestones(old.peak, book.pages))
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
          tx.update(ref, {
            mode, value, peak, revision: revision + 1,
            completedAt: finish ? serverTimestamp() : null
          });
        });
        try {
          return await transact();
        } catch (error) {
          // A concurrent write can fail the state-dependent rules before the SDK
          // reports a version conflict. Only retry against a changed ledger
          // or a newer shared companion checkpoint during the first award.
          if (error.code !== 'permission-denied' || attempted === undefined || !isCurrent()) throw error;
          return transact(error, attempted);
        }
      }
    };
  }

  const element = (name, text) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    return node;
  };

  window.WheelChildReading = {connect, percent, rewards, mount({wheelPanel, bookPanel, service, can, members, local, localBooks, readerName}) {
    let closed = false, state, books = [], mine = [], readers = [];
    let subscribedBook, stopProgress, initPending = false, activeDraft, wheelChoice = '', busy = false;
    const wheel = element('div'), shelf = element('div');
    wheel.className = shelf.className = 'wc292-reading';
    wheelPanel.append(wheel);
    bookPanel.append(shelf);

    const controls = [];
    const status = element('p');
    status.setAttribute('role', 'status');
    shelf.before(status);
    status.className = 'wc292-reading wc292-reading-status';
    const wheelStatus = status.cloneNode();
    wheel.before(wheelStatus);

    const notify = message => {
      if (!closed) status.textContent = wheelStatus.textContent = message;
    };
    const unlisten = [];
    const unavailable = () => notify('Shared reading is unavailable. Check your connection or access.');
    const action = (label, perform) => {
      const button = element('button', label);
      button.type = 'button';
      button.disabled = busy;
      button.onclick = async () => {
        if (busy || closed) return;
        busy = true;
        controls.forEach(control => {control.disabled = true;});
        notify('');
        try { await perform(); }
        catch (error) {
          notify(error.code === 'permission-denied' ? 'This update is unavailable. Check your access or reload the latest reading state.' : error.message);
        } finally {
          busy = false;
          if (!closed) draw();
        }
      };
      controls.push(button);
      return button;
    };
    const bookById = id => books.find(book => book.id === id);
    const mineFor = id => mine.find(entry => entry.book === id);

    function hydrate() {
      if (state !== null || initPending || !['books','wheel','wheelList'].some(can)) return;
      initPending = true;
      service.initialize().catch(()=>{initPending=false;unavailable();});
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

    function wheelView() {
      const entries = state.wheel.map(bookById).filter(Boolean);
      const heading = element('h2', 'Buddy Wheel');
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
      const colors = ['#48265f','#271b43','#59366d','#34234f','#4e3064','#30203e'];
      const segment = 360 / entries.length;
      const winnerIndex = entries.findIndex(book => book.id === state.winner);
      const rotation = winnerIndex >= 0 ? 360 - segment * (winnerIndex + 0.5) : 0;
      const slices = entries.flatMap((_, index) => {
        const start = index * segment;
        return [`#b99a65 ${start}deg ${start + 0.45}deg`,
          `${colors[index % colors.length]} ${start + 0.45}deg ${(index + 1) * segment}deg`];
      });
      face.style.background = slices.length
        ? `radial-gradient(circle,#100b2088,transparent 58%,#100b2088), repeating-radial-gradient(circle,#e8c58a0b 0px,transparent 1px,transparent 5px), conic-gradient(${slices.join(',')})`
        : 'radial-gradient(circle,#51336a,#251832)';
      entries.forEach((book, index) => {
        const limit = entries.length <= 4 ? 24 : entries.length <= 10 ? 19 : entries.length <= 20 ? 15 : 12;
        const characters = Array.from(book.title);
        const label = element('span', characters.length > limit ? characters.slice(0,limit-1).join('')+'…' : book.title);
        label.className = 'wheel-label';
        label.title = book.title;
        const angle = (index + 0.5) * segment;
        const radians = angle * Math.PI / 180;
        const tilt = (angle - 90 + rotation) % 360;
        label.style.left = 50 + 30 * Math.sin(radians) + '%';
        label.style.top = 50 - 30 * Math.cos(radians) + '%';
        label.style.transform = `translate(-50%,-50%) rotate(${angle - 90 + (tilt > 90 && tilt < 270 ? 180 : 0)}deg)`;
        label.style.fontSize = entries.length > 20 ? 'clamp(7px,1.8vw,10px)' :
          entries.length > 10 ? 'clamp(9px,2vw,12px)' : 'clamp(11px,2.5vw,15px)';
        face.append(label);
      });
      face.style.transform = `rotate(${rotation}deg)`;
      const result = element('p', winnerIndex >= 0 ? 'Selected: '+entries[winnerIndex].title :
        entries.length === 0 ? 'Add books to your Wheel List to get started.' :
        entries.length === 1 ? 'Add one more book to spin.' : 'Ready to spin.');
      result.className = 'wheel-result';
      result.setAttribute('aria-live','polite');
      wheel.append(heading, wrap, result);
      if (can('wheel')) {
        const spin = action('Spin the wheel', () => service.spin(state.revision));
        spin.className = 'wc292-spin';
        spin.disabled = busy || entries.length < 2 || Boolean(state.winner);
        wheel.append(spin);
        if (state.winner) wheel.append(action('Clear selection', () => service.clear(state.revision)));
      }
      if (can('books') && state.winner && !state.current) wheel.append(action('Start selected book', () => service.start(state.revision,state.winner)));
      const listHeading = element('h2','Wheel List');
      listHeading.className = 'wc292-wheel-list-heading';
      const count = element('span', ` (${state.wheel.length}/30)`);
      count.className = 'muted';
      listHeading.append(count);
      wheel.append(listHeading);

      if (can('wheelList')) {
        const label = element('label','Add from the shared bookshelf');
        label.className = 'wc292-wheel-picker';
        const select = element('select');
        select.dataset.wc292Focus = 'wheel-book';
        select.add(new Option('Choose a book',''));
        for (const book of books.filter(book => !state.wheel.includes(book.id))) {
          select.add(new Option(book.title + (book.author ? ' · '+book.author : ''),book.id));
        }
        select.value = wheelChoice;
        if (!select.value) select.value = '';
        const add = action('Add +', async () => {
          await service.toggle(state.revision,select.value);
          wheelChoice = '';
        });
        select.disabled = busy || select.options.length < 2 || state.wheel.length >= 30;
        add.disabled = select.disabled || !select.value;
        select.onchange = () => {
          wheelChoice = select.value;
          add.disabled = busy || !select.value;
        };
        label.append(select);
        const picker = element('div');
        picker.className = 'add-row';
        picker.append(label,add);
        wheel.append(picker);
      }

      const list = element('ol');
      list.className = 'tbr-list';
      list.setAttribute('aria-label','Wheel List');
      for (const book of entries) {
        const row = element('li');
        row.append(element('span',book.title + (book.author ? ' · '+book.author : '')));
        if (can('wheelList')) row.append(action('Remove from wheel',() => service.toggle(state.revision,book.id)));
        list.append(row);
      }
      wheel.append(list);
    }

    // Keep draft fields in place while other readers' snapshots arrive.
    const editor = element('form'), title = input(editor,'Book title','text',''), author = input(editor,'Author','text',''),
      pages = input(editor,'Total pages','number','');
    title.maxLength = author.maxLength = 120;
    pages.min = 1; pages.max = 100000; pages.step = 1;
    let editing = null;
    editor.addEventListener('submit', event => event.preventDefault());

    const bookTitle = title => title.trim().normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
    const tracking = element('input');
    tracking.type = 'checkbox';
    const trackingLabel = element('label', 'Track only (already read or reward history unknown)');
    trackingLabel.className = 'wc292-tracking';
    trackingLabel.prepend(tracking);

    function bookEditor() {
      const data = () => {
        const count = Number(pages.value), name = title.value.trim();
        if (!name || !Number.isSafeInteger(count) || count < 1 || count > 100000) throw new Error('Enter a title and a total of 1–100,000 pages.');
        const writer = author.value.trim();
        if (books.some(book=>book.id!==editing?.id && bookTitle(book.title)===bookTitle(name) &&
          bookTitle(book.author)===bookTitle(writer))) throw new Error('That book is already on the shelf.');
        const knownLocal = local && localBooks().some(entry => bookTitle(entry.title) === bookTitle(name));
        return {title:name,author:writer,pages:count,rewardEligible: !tracking.checked && !knownLocal};
      };
      editor.querySelectorAll('button').forEach(button=>button.remove());
      editor.querySelector('.wc292-copy')?.remove();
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
          title.value=entry.title;author.value=entry.author;pages.value='';tracking.checked=true;pages.focus();
        };
        label.append(select);editor.prepend(label);
      }
      tracking.disabled = Boolean(editing && editing.rewardEligible !== true);
      editor.append(trackingLabel);
      editor.append(action(editing?'Save book details':'Add shared book',async()=>{
        await service.saveBook(editing,data());
        editing=null; tracking.checked=false; title.value=author.value=pages.value='';
      }));
      if (editing) editor.append(action('Cancel edit',()=>{editing=null; tracking.checked=false; title.value=author.value=pages.value='';}));
      shelf.append(editor);
    }

    function progressEditor(book, own) {
      const key = book.id + ':'+(own?.revision ?? 'new');
      if (activeDraft?.key !== key) activeDraft = {key, mode:own?.mode||'pages', value:own ? own.value/(own.mode==='percent'?10:1) : 0};
      const fieldGroup = element('div');
      const label = element('label','Progress format');
      const select = element('select');
      select.add(new Option('Pages','pages'));
      select.add(new Option('Percent','percent'));
      select.value=activeDraft.mode;select.dataset.wc292Focus='format';
      label.append(select);
      fieldGroup.append(label);
      const field = input(fieldGroup,activeDraft.mode==='pages'?'Pages read':'Percentage complete','number',String(activeDraft.value));
      field.setAttribute('aria-label',activeDraft.mode==='pages'?'Pages read':'Percentage complete');
      field.dataset.wc292Focus='value';
      field.min = 0;
      field.max = activeDraft.mode==='pages' ? book.pages : 100;
      field.step = activeDraft.mode==='pages' ? 1 : 0.1;
      field.oninput=()=>{activeDraft.value=field.value;};
      select.onchange=()=>{
        const value=Number(activeDraft.value)||0;
        activeDraft.value=select.value==='pages'?Math.round(value*book.pages/100):Math.round(value*1000/book.pages)/10;
        activeDraft.mode=select.value;
        draw();
      };
      const save = finish => {
        const value = finish ? (activeDraft.mode==='pages' ? book.pages : 100) : Number(activeDraft.value);
        const scaled = activeDraft.mode==='pages' ? value : Math.round(value*10);
        if ((!finish && String(activeDraft.value).trim()==='') || !Number.isFinite(value) ||
            value < 0 || value > Number(field.max) || Math.abs(value*(activeDraft.mode==='pages'?1:10)-scaled)>0.00001 || !Number.isInteger(scaled)) {
          throw new Error('Enter valid progress for this book.');
        }
        return service.save(book,own.revision,activeDraft.mode,scaled,finish);
      };
      fieldGroup.append(action('Save shared progress',()=>save(false)), action('Finish my read',()=>save(true)));
      shelf.append(fieldGroup);
    }

    function shelfView() {
      const heading = element('h2','Shared Bookshelf');
      shelf.append(heading);
      const book = bookById(state.current);
      if (book) {
        const own = mineFor(book.id);
        shelf.append(element('h3',book.title),element('p',(book.author?book.author+' · ':'')+book.pages+' pages'));
        if (book.rewardEligible !== true) shelf.append(element('p','Tracking only. This book does not award shared companion rewards.'));
        if (!own) shelf.append(action('Begin my read',()=>service.join(book.id,'pages')));
        else if (own.completedAt) shelf.append(element('p','You finished this book.'));
        else if (own.startedAt) progressEditor(book,own);
        const roster = element('ul');
        roster.setAttribute('aria-label','Reader progress');
        for (const entry of readers.filter(entry=>members().includes(entry.uid))) {
          roster.append(element('li',readerName(entry.uid)+': '+percent(book,entry).toFixed(1)+'%'+(entry.completedAt?' · Finished':'')));
        }
        shelf.append(roster);
        if (can('books')) shelf.append(action('Archive shared book',()=>service.archive(state.revision,book.id)));
      } else shelf.append(element('p','There is no current shared book.'));
      if (can('books')) bookEditor();
      const list = element('ul');
      list.setAttribute('aria-label','Shared catalogue and archive');
      for (const item of books) {
        const own = mineFor(item.id);
        const row = element('li',item.title+(item.author?' · '+item.author:'') +
          (item.archivedAt?' · Archived':'')+(own?.completedAt?' · Finished by you':own?' · Your progress: '+percent(item,own).toFixed(1)+'%':''));
        if (can('wheelList')) row.append(action(state.wheel.includes(item.id)?'Remove from wheel':'Add to wheel',
          ()=>service.toggle(state.revision,item.id)));
        if (can('books') && !item.startedAt) row.append(action('Edit book details',()=>{
          editing=item; title.value=item.title; author.value=item.author; pages.value=item.pages;
          tracking.checked=item.rewardEligible !== true;
        }));
        if (can('books') && !state.current && (!state.winner || state.winner===item.id)) {
          row.append(action(item.archivedAt?'Restore shared book':'Start shared book',()=>service.start(state.revision,item.id)));
        }
        list.append(row);
      }
      shelf.append(list);
    }

    function legacy(parent, tab) {
      if (!local) return;
      const control=element('button','Open previous local '+(tab==='wheel'?'wheel':'bookshelf'));
      control.type='button';
      control.onclick=()=>{
        document.body.dataset.wc292LocalTab=tab;
        const back=element('button','Return to shared reading');
        back.type='button';
        back.onclick=()=>{delete document.body.dataset.wc292LocalTab; back.remove();};
        back.className='wc292-reading wc292-return';
        (tab==='wheel'?wheelPanel:bookPanel).prepend(back);
      };
      parent.append(control);
    }

    function draw() {
      if (closed) return;
      const focused=document.activeElement;
      const focusRoot=wheel.contains(focused)?wheel:shelf;
      const restore=focusRoot.contains(focused)&&focused.dataset.wc292Focus;
      controls.length=0;
      wheel.replaceChildren();
      shelf.replaceChildren();
      if (!document.body.dataset.wc292LocalTab) wheelPanel.parentElement.querySelectorAll('.wc292-return').forEach(node=>node.remove());
      if (!state) {
        wheel.append(element('p','Waiting for the shared Wheel List.'));
        shelf.append(element('p','Waiting for the shared bookshelf.'));
      } else {
        wheelView();
        shelfView();
        shelf.append(element('p','Eligible reading earns shared companion XP per reader and one evolution credit per book.'));
      }
      legacy(wheel,'wheel');legacy(shelf,'library');
      if(restore)focusRoot.querySelector('[data-wc292-focus="'+restore+'"]')?.focus({preventScroll:true});
      else if(editor.contains(focused)&&focused.isConnected)focused.focus({preventScroll:true});
    }

    unlisten.push(service.state(next=>{
      if (closed) return;
      state=next;
      if (next?.current !== subscribedBook) {
        stopProgress?.(); readers=[]; subscribedBook=next?.current;
        const selected=subscribedBook;
        stopProgress=selected ? service.progress(selected,entries=>{
          if (closed || subscribedBook!==selected) return;
          readers=entries; draw();
        },unavailable) : null;
      }
      hydrate(); draw();
    },unavailable));
    unlisten.push(service.books(entries=>{books=entries;draw();},unavailable));
    unlisten.push(service.mine(entries=>{mine=entries;draw();},unavailable));
    draw();

    return {
      refresh(){hydrate();draw();},
      close(){
        closed=true; stopProgress?.(); unlisten.forEach(stop=>stop());
        wheel.remove(); shelf.remove(); status.remove(); wheelStatus.remove();
        wheelPanel.parentElement.querySelectorAll('.wc292-return').forEach(node=>node.remove());
        delete document.body.dataset.wc292LocalTab;
      }
    };
  }};
}());
