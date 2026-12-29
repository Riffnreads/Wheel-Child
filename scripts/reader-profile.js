(() => {
  const el = id => document.getElementById(id);
  const panel = el('wcProfileOverlay');
  const uid = () => window.wcAccountActions?.getUser?.()?.uid;
  const active = view => !panel.hidden && current === view && view?.uid === uid()
    && window.wcWardrobeAccountReady?.(view.uid);
  const normalize = text => String(text || '').trim().normalize('NFC').toLowerCase();
  const key = book => JSON.stringify([normalize(book.title),normalize(book.author)]);
  const parse = (value, fallback) => {
    try { return (typeof value === 'string' ? JSON.parse(value) : value) ?? fallback; }
    catch { return fallback; }
  };
  const node = (tag,text) => {
    const result = document.createElement(tag);
    if (text) result.textContent = text;
    return result;
  };
  const button = (label,action) => {
    const result = node('button',label);
    result.type = 'button';
    result.onclick = action;
    return result;
  };
  const names = value => [...new Map(String(value || '').split(',').map(text=>text.trim()).filter(Boolean)
    .map(name=>[normalize(name),name])).values()];
  let current;

  function readerLink(view,reader,label) {
    const link=button(label,()=>{
      if(active(view))window.wcOpenPrivateProfilePartner?.(view.uid,reader.uid);
    });
    if(label!==reader.name)link.setAttribute('aria-label',label);
    link.textContent=reader.name;
    const portrait=window.wcPrivateProfilePartnerAvatar?.(view.uid,reader.uid,reader.name);
    if(portrait)link.prepend(portrait);
    link.classList.add('wc-reader-partner-link');
    return link;
  }

  function binding(title,ref) {
    const cover=node('span');
    cover.className='wc-reader-cover-placeholder';
    cover.setAttribute('role','img');
    cover.setAttribute('aria-label',title?'Cover unavailable for '+title:'Cover unavailable');
    cover.append(node('span',title||'Book'));
    return cover;
  }
  window.wcReaderBookCard=(row,book)=>{
    row.classList.add('gallery-book');
    row.append(binding(book.title,book.coverRef),node('b',book.title));
    if(book.author)row.append(node('small',book.author));
  };

  function disclosure(id,label,done,change) {
    const toggle=el(id);
    const set=open=>{
      toggle.setAttribute('aria-expanded',String(open));
      toggle.textContent=open?done:label;
      change(open);
    };
    toggle.onclick=()=>set(toggle.getAttribute('aria-expanded')!=='true');
    return ()=>set(false);
  }
  const closeEditor=disclosure('galleryEdit','Edit profile','Done',open=>{
    el('galleryEditor').hidden=!open;
    if(!open && !el('wcReaderFavoriteSave').disabled) {
      el('wcReaderFavoriteChoice').dispatchEvent(new Event('gallery-cancel'));
    }
  });
  el('galleryMore').onclick=()=>{
    const view=current;
    if(!active(view)||!view.history)return;
    const expand=view.visible===10;
    const next=expand?10:0;
    view.visible=expand?20:10;
    drawHistory(view);
    const row=el('wcReaderBooks').children[next];
    if(row){row.tabIndex=-1;row.focus();}
  };
  el('galleryJump').onclick=()=>{
    const heading=el('galleryHistoryHeading');
    heading.scrollIntoView({block:'start',behavior:'auto'});heading.focus({preventScroll:true});
  };
  el('galleryAvatar').onclick=()=>el('wc225Avatar').click();
  el('galleryName').onclick=()=>el('wc233Edit').click();

  function localHistory() {
    const registry = parse(localStorage.getItem('wheel-child-companions-v01'),[]);
    const id = localStorage.getItem('wheel-child-active-companion-v01');
    const snapshot = parse(localStorage.getItem('wheel-child-prototype-v01'),{});
    const library = parse(localStorage.getItem('wc179-reading-library'),{});
    const source = new Map();
    if (Array.isArray(registry)) for (const save of registry) {
      if (!save?.id) continue;
      const type = save.mode === 'solo' || (save.mode !== 'buddy' && save.group === save.name) ? 'Solo' : 'Buddy Read';
      const state = save.id === id ? snapshot : parse(save.data?.['wheel-child-prototype-v01'],{});
      if (!Array.isArray(state.history)) continue;
      state.history.forEach((entry,index)=>{
        if (!entry || typeof entry.title !== 'string') return;
        const record = entry.wc179Id || save.id + ':legacy:' + index;
        if (!library.deleted?.[record]) source.set(record,{...entry,type});
      });
    }
    for (const [id,entry] of Object.entries(library.history || {})) {
      if (!entry || typeof entry.title !== 'string' || library.deleted?.[id]) continue;
      const prior = source.get(id);
      source.set(id,{...prior,...entry,type:prior?.type || (entry.mode === 'solo' ? 'Solo' : entry.mode === 'buddy' ? 'Buddy Read' : '')});
    }
    return [...source.values()].filter(entry=>entry.title.trim() && entry.status !== 'dnf' && !entry.dnf).map(entry=>({...entry,verifiedBuddy:false,partners:[]}));
  }

  async function refreshHistory(view) {
    if (!active(view)) return;
    const refresh = view.refresh = {};
    view.history=null;view.visible=10;el('galleryMore').hidden=true;
    view.ranked = undefined;
    const privateBooks = localHistory();
    const body = el('wcReaderBooks');
    body.replaceChildren();
    el('wcReaderPartnerList').replaceChildren();
    el('wcReaderHistoryStatus').textContent = 'Loading reading history…';
    el('wcProfileBooks').textContent = '—';
    const [shared,solo]=await Promise.all([window.wcPrivateBuddyHistory(view.uid).catch(()=>null),soloReads(view,true)]);
    privateBooks.push(...solo.books);
    if (!active(view) || view.refresh !== refresh) return;
    document.dispatchEvent(new CustomEvent('wc:reader-milestone-evidence',{detail:{
      uid:view.uid,completed:[...privateBooks,...shared?.books || []].map(book=>({
        title:book.title,author:book.author,verifiedBuddy:book.verifiedBuddy===true
      }))
    }}));
    const dateValue=entry=>entry.finishedAt?.toMillis?.()||Date.parse(entry.date)||0;
    const books = new Map();
    const partners = new Map();
    for (const entry of [...privateBooks,...shared?.books || []]) {
      const identity = key(entry);
      const previous = books.get(identity);
      const withReaders = names(entry.with);
      const verified = entry.partners || [];
      if (!previous || dateValue(entry)>dateValue(previous)) books.set(identity,entry);
      for (const name of withReaders) {
        const id = 'name:'+normalize(name);
        const bucket = partners.get(id) || {name,ids:new Set()};
        bucket.ids.add(identity);
        partners.set(id,bucket);
      }
      for (const partner of verified) {
        const id='uid:'+partner.uid;
        const bucket=partners.get(id)||{...partner,ids:new Set()};
        bucket.ids.add(identity);
        partners.set(id,bucket);
      }
    }
    el('wcProfileBooks').textContent = books.size + (!shared || shared.incomplete || solo.incomplete ? '+' : '');
    const history = [...books.values()].sort((a,b)=>dateValue(b)-dateValue(a));
    view.history=history;
    drawHistory(view);
    view.partnerHistoryIncomplete = !shared || shared.incomplete || solo.incomplete;
    view.ranked = [...partners.values()].sort((a,b)=>b.ids.size-a.ids.size || a.name.localeCompare(b.name)||String(a.uid||normalize(a.name)).localeCompare(String(b.uid||normalize(b.name)))).slice(0,3);
    drawPartners(view);
    el('wcReaderHistoryStatus').textContent = !shared || shared.incomplete || solo.incomplete ? 'Some reading history may be unavailable.'
      : !books.size ? 'No completed books recorded.' : '';
  }

  function drawPartners(view) {
    if (!active(view)||!view.ranked) return;
    el('wcReaderPartnerList').replaceChildren();
    el('wcReaderPartners').querySelector('h3').textContent=view.partnerHistoryIncomplete?'Top reading partners · partial history':'Top reading partners';
    for (const partner of view.ranked) {
      const entry=node('li');
      const open=partner.uid&&window.wcPrivateProfileCanOpen?.(view.uid,partner.uid);
      if (open) entry.append(readerLink(view,partner,partner.name));
      else {
        const mark=node('span',Array.from(partner.name)[0]);
        mark.className='gallery-initial';
        mark.setAttribute('aria-hidden','true');
        entry.append(mark,node('span',partner.name));
      }
      entry.append(node('small',' · '+partner.ids.size));
      el('wcReaderPartnerList').append(entry);
    }
    if (!view.ranked.length) el('wcReaderPartnerList').append(node('li',view.partnerHistoryIncomplete
      ? 'Partner history is incomplete.' : 'No recorded partners.'));
  }

  function drawHistory(view){
    const body=el('wcReaderBooks');
    body.replaceChildren();
    el('galleryMore').hidden=view.history.length<=10;
    el('galleryMore').textContent=view.visible===10?'View All (latest 20)':'Show less';
    el('galleryMore').setAttribute('aria-expanded',String(view.visible>10));
    el('galleryHistoryLimit').textContent=view.history.length>view.visible?
      'Showing the latest '+view.visible+' available completed books.' : '';
    for(const entry of view.history.slice(0,Math.min(view.visible,20))){
      const row = node('li');
      const copy = node('div');
      copy.append(node('strong',entry.title),node('small',entry.author));
      const people=node('div');
      const manual=names(entry.with);
      if(manual.length)people.append(node('span',manual.join(', ')));
      for(const reader of entry.partners||[]){
        people.append(window.wcPrivateProfileCanOpen?.(view.uid,reader.uid)
          ? readerLink(view,reader,'View '+reader.name) : node('span',reader.name));
      }
      const cover=node('span');
      cover.className='wc-reader-cover-placeholder';
      cover.setAttribute('aria-hidden','true');
      row.append(cover,copy,node('span',entry.type),node('time',entry.date || 'Date unavailable'),people);
      body.append(row);
    }
  }

  // Reuse only the private, bounded saved-card projection. A fresh picker
  // rechecks the current account and sidecars before any explicit pin.
  async function soloReads(view,history){
    const books=[],id=localStorage.getItem('wheel-child-active-companion-v01');
    const storage='wheel-child-prototype-v01';
    const registry=parse(localStorage.getItem('wheel-child-companions-v01'),[]);
    const saves=(Array.isArray(registry)?registry:[]).filter(save=>save?.mode==='solo'&&save.id);
    const own=()=>new Set(window.wc234OwnAdventures?.().solo.map(save=>save.id));
    const ids=own();
    let incomplete=saves.length>4||ids.size>saves.length;
    await Promise.all(saves.slice(0,4).map(async save=>{
      if(!active(view)||!ids.has(save.id)){incomplete=true;return;}
      try{
        const {reading}=await window.wcReadSoloAudioPreview({uid:view.uid,adventure:save.id});
        if(!active(view)||!own().has(save.id)){incomplete=true;return;}
        incomplete ||= reading.partial;
        const records=new Map(reading.audioRecords.map(item=>[item.id,item]));
        const state=parse(save.id===id?localStorage.getItem(storage):save.data?.[storage],{});
        const print=[state,...(Array.isArray(state.soloParkedReads)?state.soloParkedReads:[])];
        for(const record of records.values()){
          if(history){
            if(!record.meter?.done?.toMillis)continue;
            const done=window.WheelChildAudiobooks.soloCompletion(record);
            if(!done){incomplete=true;continue;}
            const original=print.find(item=>item?.wc179ReadId===record.id);
            books.push({...done,author:done.author||original?.author||'',type:'Solo · Audiobook',finishedAt:record.meter.done});
          }else if(/^listen-[a-f0-9]{64}$/.test(record.id)&&record.title&&!record.archived&&!record.paused&&!record.meter?.done){
            books.push({title:record.title,author:record.author||'',listening:true});
          }
        }
        if(history)return;
        for(const book of print){
          if(!book?.startedAt||book.completedAt||book.removedAt||book.archivedAt||book.dnf||book.status==='dnf')continue;
          const listen=records.get(book.wc179ReadId);
          if(!listen&&reading.partial||listen?.paused||listen?.archived||listen?.meter?.done)continue;
          books.push({title:book.title,author:book.author||'',listening:listen?.format==='audio'});
        }
      }catch{incomplete=true;}
    }));
    return {books:active(view)?books:[],incomplete};
  }

  function makeShelf(now){
    const limit=now?3:6;
    const list=el(now?'currentList':'wcReaderNextList'), form=el(now?'currentForm':'wcReaderNextForm');
    const share=el(now?'shareCurrent':'wcReaderShareShelf'), status=el(now?'currentStatus':'wcReaderShelfStatus');
    const cancel=el(now?'currentCancel':'wcReaderNextCancel'), count=el(now?'currentCount':'galleryCount');
    const submit=form.querySelector('[type=submit]');
    const choices=el('activeChoices');
    let view,shelf,edit,saving,request;
    const fields=()=>Object.fromEntries(['title','author'].map(k=>[k,form.elements[k].value.trim().normalize('NFC')]));
    function reset(){
      edit=null;form.reset();cancel.hidden=true;submit.textContent='Add book';
      if(now){request=null;choices.replaceChildren();}
    }
    function fill(book,index=null){
      reset();
      edit=index;
      form.elements.title.value=book.title;
      form.elements.author.value=book.author;
      form.hidden=cancel.hidden=false;
      submit.textContent=index==null?'Add book':'Save book';
      form.elements.title.focus();
    }
    function paint(){
      const books=shelf?.books;
      list.replaceChildren();
      share.checked=shelf?.shared===true;
      share.disabled=!books||saving;
      form.hidden=!books||books.length>=limit&&edit==null;
      count.textContent=books?'· '+books.length+' / '+limit:'';
      if(now){
        el('findActive').disabled=!books||saving||books.length>=limit||!!request?.busy;
        if(books&&!books.length)list.append(node('li','Choose Manage to add a book or pick an active read.'));
      }else el('galleryEmpty').hidden=!books||!!books.length;
      if(!books)return;
      for(const [i,book] of books.entries()){
        const row=node('li'), controls=node('div');
        controls.className='shelf-actions';
        window.wcReaderBookCard(row,book);
        const move=offset=>{
          const next=books.slice();
          [next[i],next[i+offset]]=[next[i+offset],next[i]];
          save(next,share.checked,i+offset);
        };
        const up=button('Move up',()=>move(-1)),down=button('Move down',()=>move(1));
        up.disabled=i===0;down.disabled=i===books.length-1;
        for(const control of [up,down])control.setAttribute('aria-label',control.textContent+' '+book.title);
        controls.append(up,down,button('Edit',()=>fill(book,i)),button('Remove',()=>save(books.filter((_,j)=>i!==j))));
        row.append(controls);list.append(row);
      }
    }
    async function save(books,shared=shelf.shared,focus){
      const owner=view;
      if(!active(owner)||!shelf||saving||books.length>limit)return;
      saving=share.disabled=submit.disabled=true;status.textContent='Saving…';
      list.inert=true;form.inert=true;
      try{
        const result=await window.wcPrivateReaderShelf.save(owner.uid,shelf.revision,books,shared,now);
        if(owner!==view||!active(owner))return;
        shelf=result;
        reset();status.textContent='Shelf saved.';
      }catch(error){
        if(owner===view&&active(owner))status.textContent=error.message||'Could not save shelf.';
      }finally{
        if(view===owner&&active(owner)){
          saving=submit.disabled=list.inert=form.inert=false;
          paint();
          list.children[focus]?.querySelector('button:not(:disabled)')?.focus();
        }
      }
    }
    form.onsubmit=event=>{
      event.preventDefault();
      if(!shelf||saving||!active(view))return;
      const book=fields(), books=shelf.books.slice();
      if(!book.title||edit==null&&books.length>=limit)return;
      if(books.some((b,i)=>i!==edit&&key(b)===key(book))){status.textContent='This book is already on your shelf.';return;}
      books[edit??books.length]=book;
      save(books);
    };
    share.onchange=()=>{if(shelf)save(shelf.books,share.checked);};
    cancel.onclick=()=>{reset();paint();};
    if(now){
      document.addEventListener('wc:collections-membership',()=>{
        if(active(view)&&view.roster===window.wcProfileRosterKey())return;
        request=null;
        choices.replaceChildren();
        if(active(view))paint();
      });
      el('findActive').onclick=async()=>{
        if(!active(view)||!shelf||saving||shelf.books.length>=limit||request?.busy)return;
        const owner=view,token=request={busy:true},seen=new Set(shelf.books.map(key));
        const valid=()=>request===token&&view===owner&&active(owner)&&!saving&&shelf?.books.length<limit;
        choices.replaceChildren();paint();
        const feedback=node('p');feedback.setAttribute('role','status');
        feedback.className='wc-active-choice-feedback';choices.append(feedback);
        function add(books){
          let added=0;
          for(const book of Array.isArray(books)?books:[]){
            if(typeof book.title!=='string'||!book.title.trim()||book.title.length>150||typeof book.author!=='string'||book.author.length>120||seen.has(key(book)))continue;
            seen.add(key(book));added++;
            choices.insertBefore(button([book.title,book.author,book.listening?'Audiobook':''].filter(Boolean).join(' · '),()=>{if(valid())fill(book);}),feedback);
          }
          return added;
        }
        async function load(next,control){
          if(!valid()||token.loading)return;
          token.loading=token.busy=true;
          if(control)control.disabled=true;
          paint();feedback.textContent='Checking active reads…';
          const result=await Promise.resolve().then(next).catch(()=>null);
          if(!valid())return;
          if(control)control.remove();
          token.loading=token.busy=false;paint();
          if(!result){
            feedback.textContent='Could not check more Buddy reads. Try again, or enter a book manually.';
            const retry=button('Try again',()=>load(next,retry));
            choices.append(retry);return;
          }
          const added=add(result.books);
          if(result.more){
            feedback.textContent=added?'Choose a title, or check more Buddy reads.':'No additional eligible reads on this page. You can check more.';
            const more=button('Check more Buddy reads',()=>load(result.more,more));
            choices.append(more);
          }else feedback.textContent=added||seen.size> shelf.books.length?
            'No more eligible reads found. Choose one above or enter a book manually.':'No eligible active reads found. You can enter a book manually.';
        }
        feedback.textContent='Checking active reads…';
        const result=await soloReads(owner,false).catch(()=>({books:[],incomplete:true}));
        if(!valid())return;
        add(result.books);
        if(result.incomplete){const note=node('small','Some Solo reads may be unavailable.');choices.insertBefore(note,feedback);}
        await load(()=>window.wcProfileActiveBooks(owner.uid));
      };
    }
    const close=disclosure(now?'manageCurrent':'galleryManage','Manage','Done',open=>{
      el(now?'wcReaderCurrent':'wcReaderNext').dataset.managing=String(open);
      if(!open){
        reset();paint();
        if(status.textContent==='Shelf saved.')status.textContent='';
      }
    });
    return {
      clear(){
        view=shelf=null;saving=submit.disabled=form.inert=list.inert=false;
        close();status.textContent='';
      },
      async open(owner){
        view=owner;
        try{
          const value=await window.wcPrivateReaderShelf.read(owner.uid,now);
          if(view!==owner||!active(owner))return;
          if(!Number.isSafeInteger(value.revision)||!Array.isArray(value.books)||value.books.length>limit||
            value.books.some(b=>typeof b?.title!=='string'||typeof b.author!=='string'))throw Error();
          shelf=value;
          paint();
        }catch{if(view===owner&&active(owner))status.textContent='Could not load your shelf.';}
      }
    };
  }
  const shelves=[makeShelf(true),makeShelf(false)];

  function clear() {
    current=undefined;
    closeEditor();
    shelves.forEach(shelf=>shelf.clear());
    el('galleryMore').hidden=true;
    el('wcReaderBooks').replaceChildren();
    el('wcReaderPartnerList').replaceChildren();
    el('wcReaderHistoryStatus').textContent = '';
    el('galleryHistoryLimit').textContent='';

    el('wcProfileBooks').textContent = '—';
  }

  function open() {
    clear();
    const view = current = {uid:uid(),visible:10,roster:window.wcProfileRosterKey()};
    if (!active(view)) return;
    refreshHistory(view);
    shelves.forEach(shelf=>shelf.open(view));
  }

  document.addEventListener('wc:reader-profile-links',()=>{if(current)drawPartners(current);});
  document.addEventListener('wc:collections-membership',()=>{if(current && !panel.hidden && current.roster!==window.wcProfileRosterKey())open();});
  window.addEventListener('wheelchild:account-hydrated',()=>{
    if (!panel.hidden && !active(current)) open();
  });
  window.addEventListener('wc229-avatar-clear',clear);
  new MutationObserver(()=>panel.hidden ? clear() : open()).observe(panel,{attributes:true,attributeFilter:['hidden']});
  if (!panel.hidden) open();
})();
