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
    cover.setAttribute('aria-label','Cover unavailable');
    cover.append(node('span',title));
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
  });
  el('galleryMore').onclick=()=>{
    const view=current;
    if(!active(view)||!view.history)return;
    const next=view.visible;
    view.visible+=10;
    drawHistory(view);
    const row=el('wcReaderBooks').children[next];
    if(row){row.tabIndex=-1;row.focus();}
  };
  el('galleryJump').onclick=()=>el('galleryHistoryHeading').focus();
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
    return [...source.values()].filter(entry=>entry.title.trim() && entry.status !== 'dnf');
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
    const shared = await window.wcPrivateBuddyHistory?.(view.uid).catch(()=>null);
    if (!active(view) || view.refresh !== refresh) return;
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
    el('wcProfileBooks').textContent = books.size + (!shared || shared.incomplete ? '+' : '');
    const history = [...books.values()].sort((a,b)=>dateValue(b)-dateValue(a));
    view.history=history;
    drawHistory(view);
    view.partnerHistoryIncomplete = !shared || shared.incomplete;
    view.ranked = [...partners.values()].sort((a,b)=>b.ids.size-a.ids.size || a.name.localeCompare(b.name)||String(a.uid||normalize(a.name)).localeCompare(String(b.uid||normalize(b.name)))).slice(0,3);
    drawPartners(view);
    el('wcReaderHistoryStatus').textContent = !shared || shared.incomplete ? 'Some Buddy history may be unavailable.'
      : !books.size ? 'No completed books recorded.' : '';
  }

  function drawPartners(view) {
    if (!active(view)||!view.ranked) return;
    el('wcReaderPartnerList').replaceChildren();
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
    el('galleryMore').hidden=view.history.length<=view.visible;
    for(const entry of view.history.slice(0,view.visible)){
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
      const cover=binding('');
      row.append(cover,copy,node('span',entry.type),node('time',entry.date || 'Date unavailable'),people);
      body.append(row);
    }
  }

  function activeSolo(){
    const id=localStorage.getItem('wheel-child-active-companion-v01');
    const storage='wheel-child-prototype-v01';
    const registry=parse(localStorage.getItem('wheel-child-companions-v01'),[]);
    const result=[];
    for(const save of Array.isArray(registry)?registry:[]){
      if(save?.mode!=='solo'||!save.id)continue;
      const state=parse(save.id===id?localStorage.getItem(storage):save.data?.[storage],{});
      for(const book of [state,...(Array.isArray(state.soloParkedReads)?state.soloParkedReads:[])]){
        if(book?.startedAt&&!book.completedAt&&!book.removedAt&&!book.archivedAt&&!book.dnf&&book.status!=='dnf')
          result.push({title:book.title,author:book.author||''});
      }
    }
    return result;
  }

  // This panel never saves, pins or shares an adventure.
  function showBooks(view,books) {
    for(const entry of books) {
      if(!entry.title?.trim() || view.seen.has(key(entry)))continue;
      view.seen.add(key(entry));
      const card=node('li');
      window.wcReaderBookCard(card,entry);
      el('currentList').append(card);
    }
  }
  const load=el('findActive');
  load.onclick=async()=>{
    const view=current;
    if(!active(view)||load.disabled)return;
    load.disabled=true;
    if(!view.more)showBooks(view,activeSolo());
    try{
      const result=await (view.more?view.more():window.wcProfileActiveBooks(view.uid));
      if(!active(view))return;
      showBooks(view,result.books);
      view.more=result.more;
      load.hidden=!view.more;
      load.textContent='More active reads';
      el('currentStatus').textContent=view.seen.size?'Only you can see these reads.':view.more?'No active reads in this group.':'No active reads found.';
    }catch{
      if(active(view))el('currentStatus').textContent='Buddy reads unavailable. Try again later.';
    }finally{if(active(view))load.disabled=false;}
  };
  function resetShelf(){
    load.hidden=load.disabled=false;
    load.textContent='Show my active reads';
    el('currentStatus').textContent='Private to you. Viewing a book here won’t change your progress.';
    el('currentList').replaceChildren();
    el('wcReaderFavoritePreview').replaceChildren();
  }
  function clear(){
    current=undefined;closeEditor();resetShelf();
    el('wcReaderBooks').replaceChildren();el('wcReaderPartnerList').replaceChildren();
    el('galleryMore').hidden=true;
    el('wcProfileBooks').textContent='—';
  }
  function open(){
    clear();
    const view=current={uid:uid(),seen:new Set(),roster:window.wcProfileRosterKey()};
    if(!active(view))return;
    const solo=window.wcCollectionsSoloEvidence()[0];
    const form=solo&&window.wcCollectionsForms().find(item=>item.species===solo.species&&item.stage===solo.stage);
    const figure=el('wcReaderFavoritePreview');
    if(form){
      const img=node('img');img.src=form.image;img.alt='';
      figure.append(img,node('figcaption',form.name));
    }else figure.append(node('figcaption','View My Collections for your available forms.'));
    refreshHistory(view);
  }
  document.addEventListener('wc:reader-profile-links',()=>{if(current)drawPartners(current);});
  document.addEventListener('wc:collections-membership',()=>{if (current && !panel.hidden && current.roster!==window.wcProfileRosterKey()) open();});
  window.addEventListener('wheelchild:account-hydrated',()=>{
    if (!panel.hidden && !active(current)) open();
  });
  window.addEventListener('wc229-avatar-clear',clear);
  new MutationObserver(()=>panel.hidden ? clear() : open()).observe(panel,{attributes:true,attributeFilter:['hidden']});
  if (!panel.hidden) open();
})();
