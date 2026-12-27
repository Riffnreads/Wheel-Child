/* Shared reading uses a separate ledger. It never writes personal saves or companion rewards. */
(function () {
  'use strict';

  const emptyState = {revision: 0, wheel: [], winner: '', current: ''};
  const changed = () => new Error('This changed on another device. Review the latest state and try again.');
  const percent = (book, progress) => progress
    ? (progress.mode === 'pages' ? 100 * progress.value / book.pages : progress.value / 10) : 0;
  const amount = (book, mode, value) => value * (mode === 'pages' ? 1000 : book.pages);

  function connect({db, doc, collection, query, where, onSnapshot, runTransaction, serverTimestamp}, group, uid) {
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
            tx.update(ref, data);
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
      save(book, revision, mode, value, finish = false) {
        return runTransaction(db, async tx => {
          const ref = progressRef(book.id);
          const old = (await tx.get(ref)).data();
          if (old?.revision !== revision || old.completedAt) throw changed();
          const units = amount(book, mode, value);
          const seconds = Math.max(0, Math.floor((Date.now() - old.startedAt.toMillis()) / 1000));
          if (units > seconds * 25 || (units === book.pages * 1000 &&
              (seconds < 3600 || units > (seconds - seconds % 60) * 25))) {
            throw new Error('This is ahead of the reading-time limit of 90 pages per hour, with at least one hour before completion.');
          }
          tx.update(ref, {
            mode, value, peak: Math.max(old.peak, units), revision: revision + 1,
            completedAt: finish ? serverTimestamp() : null
          });
        });
      }
    };
  }

  const element = (name, text) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    return node;
  };

  window.WheelChildReading = {connect, percent, mount({wheelPanel, bookPanel, service, can, members, local, localBooks, readerName}) {
    let closed = false, state, books = [], mine = [], readers = [];
    let subscribedBook, stopProgress, initPending = false, activeDraft, busy = false;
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
      const figure = element('div');
      figure.setAttribute('aria-hidden', 'true');
      figure.className = 'wheel-frame wc292-wheel';
      const face = element('div');
      face.className = 'wheel-face';
      const pointer = element('div');
      pointer.className = 'wheel-pointer';
      const center = element('div');
      center.className = 'wheel-center';
      figure.append(face, pointer, center);
      const colors = ['#48265f','#271b43','#59366d','#34234f','#4e3064','#30203e'];
      const segment = 360 / entries.length;
      const winnerIndex = entries.findIndex(book => book.id === state.winner);
      const rotation = winnerIndex >= 0 ? 360 - segment * (winnerIndex + 0.5) : 0;
      if (entries.length) {
        face.style.background = `conic-gradient(${entries.map((_, index) => `${colors[index%colors.length]} ${segment*index}deg ${segment*(index+1)}deg`).join(',')})`;
        entries.forEach((book, index) => {
          const label = element('span', book.title.length > 25 ? book.title.slice(0,23)+'…' : book.title);
          label.className = 'wheel-label';
          const angle = (index + 0.5) * 2 * Math.PI / entries.length;
          label.style.left = 50+29*Math.sin(angle)+'%';
          label.style.top = 50-29*Math.cos(angle)+'%';
          label.style.transform = `translate(-50%,-50%) rotate(${-rotation}deg)`;
          face.append(label);
        });
        face.style.transform = `rotate(${rotation}deg)`;
      }
      const result = element('p', winnerIndex >= 0 ? 'Selected: '+entries[winnerIndex].title :
        entries.length < 2 ? 'Add at least two books from the Shared Bookshelf to spin.' : 'Ready to spin.');
      result.setAttribute('aria-live','polite');
      wheel.append(heading, figure, result);
      if (can('wheel')) {
        if (!state.winner && entries.length >= 2) wheel.append(action('Spin the wheel', () => service.spin(state.revision)));
        if (state.winner) wheel.append(action('Clear selection', () => service.clear(state.revision)));
      }
      if (can('books') && state.winner && !state.current) wheel.append(action('Start selected book', () => service.start(state.revision,state.winner)));
      const list = element('ol');
      list.setAttribute('aria-label','Wheel List');
      for (const book of entries) {
        const row = element('li', book.title + (book.author ? ' · '+book.author : ''));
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

    function bookEditor() {
      const data = () => {
        const count = Number(pages.value), name = title.value.trim();
        if (!name || !Number.isSafeInteger(count) || count < 1 || count > 100000) throw new Error('Enter a title and a total of 1–100,000 pages.');
        const writer = author.value.trim();
        if (books.some(book=>book.id!==editing?.id && book.title.toLowerCase()===name.toLowerCase() &&
          book.author.toLowerCase()===writer.toLowerCase())) throw new Error('That book is already on the shelf.');
        return {title:name,author:writer,pages:count};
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
          title.value=entry.title;author.value=entry.author;pages.value='';pages.focus();
        };
        label.append(select);editor.prepend(label);
      }
      editor.append(action(editing?'Save book details':'Add shared book',async()=>{
        await service.saveBook(editing,data());
        editing=null; title.value=author.value=pages.value='';
      }));
      if (editing) editor.append(action('Cancel edit',()=>{editing=null; title.value=author.value=pages.value='';}));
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
      const restore=shelf.contains(focused)&&focused.dataset.wc292Focus;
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
        shelf.append(element('p','Shared reading rewards are pending. Progress and completions are recorded separately from companion XP.'));
      }
      legacy(wheel,'wheel');legacy(shelf,'library');
      if(restore)shelf.querySelector('[data-wc292-focus="'+restore+'"]')?.focus({preventScroll:true});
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
