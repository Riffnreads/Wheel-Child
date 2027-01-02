import {createOpenLibraryCatalog,normalizeCoverRef,mountOpenLibraryCover} from './open-library-catalog.mjs?v=1d2fe6537e33';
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
  let current, catalogPicker, openCoverMenu;
  const coverReads=new Map(),coverPending=new Set();
  const catalog=createOpenLibraryCatalog();
  const closeCatalog=()=>{
    if(catalogPicker){
      catalogPicker.session.reset();
      catalogPicker.dialog.remove();
      catalogPicker=null;
    }
  };
  let visibleCovers;
  const cacheKeyFor=(view,book)=>JSON.stringify([view.uid,key(book)]);
  function setCover(view,book,ref){
    if(!active(view))return;
    const cacheKey=cacheKeyFor(view,book);coverReads.set(cacheKey,Promise.resolve(ref));
    for(const el of panel.querySelectorAll('.wc-reader-cover-placeholder')){
      if(el.wcCoverKey!==cacheKey)continue;
      if(ref)showCover(view,book,el,ref);
      else{el.classList.remove('wc-real-cover');el.replaceChildren();if(!el.closest('#wcReaderBooks'))el.append(node('span',book.title||'Book'));}
    }
  }
  function coverMenu(view,book,cover){
    const wrap=node('span'),toggle=button('⋯',()=>{
      if(!active(view)||!wrap.isConnected)return;
      if(!popup.hidden){close();return;}
      openCoverMenu?.close();openCoverMenu={close,wrap,position};popup.hidden=false;toggle.setAttribute('aria-expanded','true');position();
      reset.disabled=true;message.textContent='';const cacheKey=cacheKeyFor(view,book);
      find.disabled=coverPending.has(cacheKey);
      if(!coverReads.has(cacheKey))coverReads.set(cacheKey,window.wcBookCatalogStore.read(view.uid,book).catch(()=>null));
      const pending=coverReads.get(cacheKey);
      pending.then(ref=>{if(active(view)&&!popup.hidden&&wrap.isConnected&&coverReads.get(cacheKey)===pending)reset.disabled=coverPending.has(cacheKey)||!normalizeCoverRef(ref);});
    });
    const popup=node('span'),message=node('small');message.setAttribute('role','status');
    wrap.className='wc-cover-menu';popup.className='wc-cover-popup';popup.hidden=true;
    toggle.className='wc-cover-dots';toggle.setAttribute('aria-label','Cover options for '+book.title);toggle.setAttribute('aria-expanded','false');
    const close=()=>{popup.hidden=true;toggle.setAttribute('aria-expanded','false');if(openCoverMenu?.wrap===wrap)openCoverMenu=null;};
    wrap.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||popup.hidden)return;
      event.preventDefault();
      event.stopPropagation();
      close();
      toggle.focus();
    });
    const position=()=>{
      if(!wrap.isConnected||!active(view)){close();return;}
      const r=toggle.getBoundingClientRect(),w=Math.min(180,window.innerWidth-16);
      popup.style.width=w+'px';popup.style.left=Math.max(8,Math.min(r.right-w,window.innerWidth-w-8))+'px';
      const h=popup.getBoundingClientRect().height;popup.style.top=Math.max(8,r.bottom+h<=window.innerHeight-8?r.bottom:r.top-h)+'px';
    };
    const reset=button('Use default cover',async()=>{
      const cacheKey=cacheKeyFor(view,book);
      if(reset.disabled||coverPending.has(cacheKey)||!active(view)||!wrap.isConnected)return;
      coverPending.add(cacheKey);reset.disabled=find.disabled=true;message.textContent='Restoring default…';
      try{await window.wcBookCatalogStore.clear(view.uid,book);if(!active(view))return;setCover(view,book,null);close();toggle.focus();}
      catch(error){if(active(view)&&wrap.isConnected){message.textContent=error.message||'Could not restore default cover.';reset.disabled=false;}}
      finally{coverPending.delete(cacheKey);find.disabled=false;}
    });
    reset.disabled=true;const find=button('Find cover',()=>{if(coverPending.has(cacheKeyFor(view,book)))return;close();findCover(view,book,cover);});
    popup.append(find,reset,message);wrap.append(toggle,popup);return wrap;
  }
  document.addEventListener('click',event=>{if(openCoverMenu&&!openCoverMenu.wrap.contains(event.target))openCoverMenu.close();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&openCoverMenu){openCoverMenu.wrap.querySelector('button')?.focus();openCoverMenu.close();}});
  window.addEventListener('resize',()=>openCoverMenu?.position());
  window.addEventListener('scroll',event=>{if(openCoverMenu&&!openCoverMenu.wrap.contains(event.target))openCoverMenu.position();},true);
  function showCover(view,book,cover,ref){
    if(!active(view)||!cover.isConnected||!normalizeCoverRef(ref))return;
    mountOpenLibraryCover(cover,ref,'M',cover.closest('#wcReaderBooks')?'':book.title);
    cover.classList.add('wc-real-cover');
  }
  function observeCover(view,book,cover){
    if(!view||!active(view))return;
    cover.wcCoverKey=cacheKeyFor(view,book);
    if(!window.IntersectionObserver)return;
    if(!visibleCovers)visibleCovers=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting){
        visibleCovers.unobserve(entry.target);
        entry.target.wcLoadCover?.();
      }
    });
    cover.wcLoadCover=async()=>{
      try{
        if(!active(view)||!cover.isConnected)return;
        const gate=await window.wcBookCatalogStore.available(view.uid);
        if(!gate.covers||!active(view)||!cover.isConnected)return;
        const cacheKey=JSON.stringify([view.uid,key(book)]);
        if(!coverReads.has(cacheKey))coverReads.set(cacheKey,window.wcBookCatalogStore.read(view.uid,book).catch(()=>null));
        const pending=coverReads.get(cacheKey),ref=await pending;
        if(coverReads.get(cacheKey)===pending)showCover(view,book,cover,ref);
      }catch{}
    };
    visibleCovers.observe(cover);
  }
  function findCover(view,book,cover){
    if(!active(view)||!book?.title)return;
    closeCatalog();
    const dialog=node('dialog'),session=catalog.createSession();
    catalogPicker={dialog,session};
    dialog.className='wc-catalog-picker';
    dialog.setAttribute('aria-label','Find a book cover');
    const heading=node('h3','Find a cover'),desc=node('p','Search by title and author. ISBN is optional. Only the search terms you enter are sent to Open Library. Choosing a cover never changes your saved book, page count, progress or rewards.');
    const form=node('form'),results=node('div'),detail=node('section'),status=node('p');
    detail.className='wc-catalog-detail';detail.hidden=true;
    status.setAttribute('role','status');
    const fields={};
    for(const [label,name,value,max] of [['Title','title',book.title,150],['Author','author',book.author||'',120],['ISBN (optional)','isbn','',24]]){
      const wrap=node('label',label),input=node('input');
      input.type='text';input.name=name;input.maxLength=max;input.value=value;wrap.append(input);form.append(wrap);fields[name]=input;
    }
    const search=node('button','Search Open Library');search.type='submit';
    const keep=button('Keep current cover',closeCatalog);
    form.append(search);dialog.append(heading,desc,form,status,results,detail,keep);
    panel.append(dialog);dialog.showModal();
    let busy=false,saving=false,gateCovers=false;
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!saving)closeCatalog();});
    const valid=()=>active(view)&&catalogPicker?.dialog===dialog;
    const label=item=>[item.title,item.author].filter(Boolean).join(' · ');
    const setBusy=value=>{
      busy=value;search.disabled=value;
      for(const field of Object.values(fields))field.disabled=value;
      for(const control of dialog.querySelectorAll('.wc-catalog-detail button, :scope > div button'))control.disabled=value;
      keep.disabled=saving;
    };
    function clearDetail(){detail.hidden=true;detail.replaceChildren();results.hidden=false;}
    for(const field of Object.values(fields))field.addEventListener('input',()=>{
      if(busy)return;session.reset();results.replaceChildren();clearDetail();status.textContent='Search again with your updated details.';
    });
    async function saveCover(ref){
      const cacheKey=cacheKeyFor(view,book);
      if(!valid()||busy||!ref||coverPending.has(cacheKey))return;
      coverPending.add(cacheKey);saving=true;setBusy(true);status.textContent='Saving cover only…';
      try{
        const savedGate=await window.wcBookCatalogStore.save(view.uid,book,ref);
        if(!valid())return;
        closeCatalog();if(savedGate.covers)setCover(view,book,ref);
        else coverReads.set(cacheKeyFor(view,book),Promise.resolve(ref));
      }catch(error){if(valid())status.textContent=error.message||'Could not save the cover.';}
      finally{coverPending.delete(cacheKey);saving=false;if(valid())setBusy(false);}
    }
    function pick(row,workRow,back){
      if(!valid()||busy)return;
      const selected=session.select(row),ref=normalizeCoverRef(selected.coverRef);
      const differs=normalize(selected.title)!==normalize(book.title)||(book.author&&normalize(selected.author)!==normalize(book.author));
      results.hidden=true;detail.hidden=false;detail.replaceChildren();
      const title=node('h4',differs?'Confirm the cover for your saved book':'Choose your cover');
      const saved=node('p','Saved book: '+label(book)),chosen=node('p','Catalog: '+label(selected));
      detail.append(title,saved,chosen);
      if(row.detail)detail.append(node('small',row.detail));
      if(differs)detail.append(node('p','The title or author differs. Only attach this image if it is the cover you want. Your saved title, author, progress and rewards stay exactly as they are.'));
      if(ref&&gateCovers){
        const preview=node('div');preview.className='wc-catalog-cover-preview';preview.setAttribute('aria-label','Selected cover preview');
        detail.append(preview);mountOpenLibraryCover(preview,ref,'M','Cover image unavailable');
      }else if(!ref)detail.append(node('p','This result has no listed cover image. Try another edition, search again or keep your current cover.'));
      if(ref)detail.append(button(differs?'Use this cover only':'Use this cover',()=>saveCover(ref)));
      if(workRow===row&&session.canChooseEditions(workRow))detail.append(button('Choose edition',()=>showEditions(workRow,back)));
      detail.append(button(workRow===row?'Back to search results':'Back to editions',back));
      status.textContent=differs?'Check the saved and catalog labels before attaching this cover.':'Preview and select the cover you want.';
      detail.scrollIntoView({block:'nearest'});detail.querySelector('button')?.focus({preventScroll:true});
    }
    async function showEditions(workRow,back){
      if(!valid()||busy)return;
      setBusy(true);status.textContent='Looking for editions of the selected work…';
      try{
        const editions=await session.editions(workRow);
        if(!valid())return;
        function paint(){
          if(!valid())return;
          detail.hidden=false;results.hidden=true;detail.replaceChildren(node('h4','Choose edition'),node('p',label(workRow)),node('p','Up to 24 catalog editions. Select an edition to preview its cover. Your saved book is unchanged.'));
          if(!editions.length)detail.append(node('p','No editions were found in Open Library. You can use the work cover or keep your current cover.'));
          else if(!editions.some(e=>e.hasCover))detail.append(node('p','None of these editions lists a cover image. You can use the work cover or keep your current cover.'));
          for(const edition of editions){
            const choice=button([edition.title,edition.detail,edition.hasCover?'':'No listed cover'].filter(Boolean).join(' · '),()=>pick(edition,workRow,paint));
            detail.append(choice);
          }
          detail.append(button('Back to work cover',()=>pick(workRow,workRow,back)));
          status.textContent=editions.length?'Choose an edition by publisher and publication date.':'No alternate editions found.';
          detail.scrollIntoView({block:'nearest'});
        }
        paint();
      }catch(error){if(valid())status.textContent=error.message||'Edition lookup unavailable. Try the work cover instead.';}
      finally{if(valid())setBusy(false);}
    }
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!valid()||busy)return;
      const query=Object.fromEntries(Object.entries(fields).map(([name,input])=>[name,input.value]));
      results.replaceChildren();clearDetail();session.reset();setBusy(true);status.textContent='Checking catalog availability…';
      try{
        const gate=await window.wcBookCatalogStore.available(view.uid,true);
        if(!valid())return;
        if(!gate.enabled){status.textContent='Catalog lookup is not available yet. Your manual entry is unaffected.';return;}
        gateCovers=gate.covers===true;
        status.textContent='Searching…';
        const rows=await session.search(query);
        if(!valid())return;
        const tidy=value=>normalize(value).replace(/\s+/gu,' '), exact=row=>tidy(row.title)===tidy(query.title)&&(!query.author.trim()||tidy(row.author)===tidy(query.author));
        const found=rows.some(exact);
        status.textContent=found?'Matching title'+(query.author.trim()?' and author':'')+' shown first. Choose the book you want.':rows.length?'No exact title'+(query.author.trim()?' and author':'')+' match. Similar results follow. '+(!query.author.trim()?'Add the author to narrow this search.':'Check the spelling or try the title alone.'):'No catalog results. Check the spelling, add the author or keep your manual cover. Indie books and ARCs may not be listed.';
        const summary=status.textContent;
        for(const row of rows){
          const choice=button([row.title,row.author,row.detail].filter(Boolean).join(' · '),()=>{
            if(!valid()||busy)return;
            pick(row,row,()=>{clearDetail();status.textContent=summary;choice.focus();});
          });
          if(!exact(row))choice.classList.add('wc-catalog-similar');
          results.append(choice);
        }
      }catch(error){if(valid())status.textContent=error.message||'Search unavailable. Keep your manual cover.';}
      finally{if(valid())setBusy(false);}
    };
  }

  function permitted(view,reader){
    return active(view)&&reader.uid&&(reader.privateSolo
      ?window.wcSoloPartners?.canOpen(view.uid,reader.uid)
      :window.wcPrivateProfileCanOpen?.(view.uid,reader.uid));
  }
  function readerLink(view,reader,label) {
    const link=button(label,()=>{
      if(permitted(view,reader))window.wcOpenPrivateProfilePartner?.(view.uid,reader.uid);
    });
    if(label!==reader.name)link.setAttribute('aria-label',label);
    link.textContent=reader.name;
    const portrait=!reader.privateSolo&&window.wcPrivateProfilePartnerAvatar?.(view.uid,reader.uid,reader.name);
    if(portrait)link.prepend(portrait);
    link.classList.add('wc-reader-partner-link');
    return link;
  }

  function binding(title,ref,view,book) {
    const cover=node('span');
    cover.className='wc-reader-cover-placeholder';
    cover.setAttribute('role','img');
    cover.setAttribute('aria-label',title?'Cover unavailable for '+title:'Cover unavailable');
    cover.append(node('span',title||'Book'));
    if(view&&book)observeCover(view,book,cover);
    return cover;
  }
  window.wcReaderBookCard=(row,book,view)=>{
    row.classList.add('gallery-book');
    row.append(binding(book.title,book.coverRef,view,book),node('b',book.title));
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
    if (!open) el('wcReaderVisitorSettings').open=false;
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

  function localHistory(owner) {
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
    return [...source].filter(([,entry])=>entry.title.trim() && entry.status !== 'dnf' && !entry.dnf)
      .map(([id,entry])=>({...entry,verifiedBuddy:false,partners:[],annotations:entry.type!=='Buddy Read'&&entry.mode!=='buddy'
        ?window.wcSoloPartners?.history(entry,id,registry,owner)||[]:[]}));
  }

  // Preserve unparseable and ambiguous labels without assuming a locale.
  function dateValue(entry){
    if(entry.finishedAt?.toMillis)return entry.finishedAt.toMillis();
    const raw=String(entry.date||'').trim();
    const iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    const local=/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
    if(!iso&&!local)return 0;
    let [y,m,d]=iso?iso.slice(1).map(Number):[+local[3],+local[1],+local[2]];
    if(local&&m<=12&&d<=12&&m!==d)return 0;
    if(local&&m>12)[m,d]=[d,m];
    const day=new Date(y,m-1,d);
    return day.getFullYear()===y&&day.getMonth()===m-1&&day.getDate()===d?day.getTime():0;
  }

  async function refreshHistory(view) {
    if (!active(view)) return;
    const refresh = view.refresh = {};
    view.history=null;view.visible=10;el('galleryMore').hidden=true;
    view.ranked = undefined;
    const privateBooks = localHistory(view.uid);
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
    view.people=new Map();
    const books = new Map();
    const partners = new Map();
    for (const entry of [...privateBooks,...shared?.books || []]) {
      const identity = key(entry);
      const previous = books.get(identity);
      const withReaders = names(entry.with||entry.readWith);
      const readers = [...(entry.partners||[]),...(entry.annotations||[])];
      const display=view.people.get(identity)||{manual:new Map(),readers:new Map()};
      view.people.set(identity,display);
      if (!previous || dateValue(entry)>dateValue(previous)) books.set(identity,entry);
      for (const name of withReaders) {
        display.manual.set(normalize(name),name);
        const id = 'name:'+normalize(name);
        const bucket = partners.get(id) || {name,ids:new Set()};
        bucket.ids.add(identity);
        partners.set(id,bucket);
      }
      for (const partner of readers) {
        if(!partner.privateSolo||!display.readers.has(partner.uid))display.readers.set(partner.uid,partner);
        const id='uid:'+partner.uid;
        const bucket=partners.get(id)||{...partner,ids:new Set()};
        if(bucket.privateSolo&&!partner.privateSolo)Object.assign(bucket,partner,{privateSolo:false});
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
      const open=permitted(view,partner);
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

  function drawPeople(view,entry,people){
    const display=view.people.get(key(entry));
    people.replaceChildren();
    if(display.manual.size)people.append(node('span',[...display.manual.values()].join(', ')));
    for(const reader of display.readers.values()){
      people.append(permitted(view,reader)?readerLink(view,reader,'View '+reader.name):node('span',reader.name));
    }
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
      people.dataset.historyReaders='';
      drawPeople(view,entry,people);
      const cover=node('span');
      cover.className='wc-reader-cover-placeholder';
      cover.setAttribute('aria-hidden','true');
      observeCover(view,entry,cover);
      copy.append(coverMenu(view,entry,cover));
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
        window.wcReaderBookCard(row,book,view);
        row.append(coverMenu(view,book,row.querySelector('.wc-reader-cover-placeholder')));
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
    openCoverMenu?.close();closeCatalog();catalog.clearCache();coverReads.clear();visibleCovers?.disconnect();window.wcBookCatalogStore?.reset?.();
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

  function refreshLinks(){
    const view=current;
    if(!view||!active(view)||!view.history)return;
    drawPartners(view);
    Array.from(el('wcReaderBooks').children).forEach((row,i)=>{
      const people=row.querySelector('[data-history-readers]');
      if(view.history[i]&&people)drawPeople(view,view.history[i],people);
    });
  }
  document.addEventListener('wc:reader-profile-links',refreshLinks);
  window.addEventListener('offline',refreshLinks);
  document.addEventListener('wc:collections-membership',()=>{if(current && !panel.hidden && current.roster!==window.wcProfileRosterKey())open();});
  window.addEventListener('wheelchild:account-hydrated',()=>{
    if (!panel.hidden && !active(current)) open();
  });
  window.addEventListener('wc229-avatar-clear',clear);
  new MutationObserver(()=>panel.hidden ? clear() : open()).observe(panel,{attributes:true,attributeFilter:['hidden']});
  if (!panel.hidden) open();
})();
