// Private annotations in the existing guarded library. Never write to readWith,
// the public profile, shared completion evidence or the friendship graph.
export function soloPartners({viewer,mutual,read}) {
  const normalize=value=>value.trim().replace(/^@/,'').toLowerCase();
  const validName=value=>typeof value==='string' && /^[a-z0-9_]{3,24}$/i.test(value);
  function origin(entry) {
    if(!entry || !entry.adventure || typeof entry.wc179Id!=='string' || !entry.wc179Id || entry.wc179Id.includes(':legacy:') ||
       entry.audio || entry.dnf || entry.status==='dnf' || document.body.dataset.wcSolo!=='true') return false;
    const registry=JSON.parse(localStorage.getItem('wheel-child-companions-v01')||'[]');
    const records=registry.filter(r=>r.id===entry.adventure);
    if(records.length!==1||records[0].mode!=='solo')return false;
    const library=window.wc179.get();
    if(library.deleted?.[entry.wc179Id])return false;
    return true;
  }
  const saved=(entry,owner)=>Array.isArray(entry.privateReaders) ?
    entry.privateReaders.filter(r=>r?.owner===owner && r.uid!==owner && typeof r.uid==='string' && validName(r.username)) : [];
  function edit(dialog,entry,names,note) {
    const owner=viewer(), active=window.wc179.active();
    if(!owner || !origin(entry)) return;
    const before=JSON.stringify(entry);
    const existing=saved(entry,owner);
    let readers=existing.slice(), candidate, generation=0, busy=false;
    const panel=document.createElement('section');
    panel.className='wc-private-readers';
    panel.innerHTML='<label>Wheel Child friend<input autocomplete="off" maxlength="25" placeholder="Exact username" autocapitalize="none"></label><button type="button">Find friend</button><p role="status"></p><ul class="wc191-reader-list"></ul><small>Private to you. No invite, notification or shared credit. Save changes to keep your list.</small>';
    const input=panel.querySelector('input'),find=panel.querySelector('button'),status=panel.querySelector('p'),list=panel.querySelector('ul');
    dialog.append(panel);
    const current=()=>dialog.open && owner===viewer() && window.wcAdventureGuard.playing(active) &&
      !window.wcAdventureGuard.paused() && window.wc179.active()===active;
    const duplicate=r=>names().some(n=>normalize(n)===normalize(r.username));
    const conflict=r=>duplicate(r)||readers.some(x=>x.uid===r.uid||normalize(x.username)===normalize(r.username));
    function reset(message=''){
      generation++;candidate=null;status.textContent=message;
    }
    function render(){
      list.replaceChildren();
      for(const reader of readers){
        const li=document.createElement('li'),remove=document.createElement('button');
        li.textContent='@'+reader.username+(existing.includes(reader)?' · saved':' · pending');
        remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Remove @'+reader.username);
        remove.onclick=()=>{readers=readers.filter(r=>r!==reader);reset();render()};
        li.append(remove);list.append(li);
      }
    }
    function changed(){
      if(!current()){reset();dialog.close();return}
      if(candidate&&!mutual(owner,candidate.uid))reset('Friend no longer available.');
      const kept=readers.filter(r=>existing.includes(r)||mutual(owner,r.uid));
      if(kept.length!==readers.length){readers=kept;reset('Unconfirmed friend removed from draft.');render()}
    }
    document.addEventListener('wc:reader-profile-links',changed);
    dialog.addEventListener('close',()=>{
      reset();document.removeEventListener('wc:reader-profile-links',changed);
    },{once:true});
    render();
    input.oninput=()=>reset();
    input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();find.click()}};
    find.onclick=async()=>{
      if(!current()||busy)return;
      const key=normalize(input.value);
      if(!validName(key))return reset('Enter an exact username.');
      reset('Checking friendship…');
      const request=generation;
      busy=find.disabled=true;
      try{
        const claim=await read('wcUsernames',key);
        if(!current()||request!==generation)return;
        if(!claim||typeof claim.uid!=='string'||claim.uid===owner||!validName(claim.username)||
          normalize(claim.username)!==key||!mutual(owner,claim.uid))throw Error();
        const pub=await read('wcPublicProfiles',claim.uid);
        if(!current()||request!==generation)return;
        if(!validName(pub?.username)||normalize(pub.username)!==key||!mutual(owner,claim.uid))throw Error();
        candidate={owner,uid:claim.uid,username:pub.username};
        if(conflict(candidate))return reset('Already listed. Manual names stay separate.');
        const add=document.createElement('button');
        add.type='button';add.textContent='Add @'+candidate.username;
        add.onclick=()=>{
          if(!current()||request!==generation||!candidate||!mutual(owner,candidate.uid)||conflict(candidate))
            return reset('Check the username and friendship again.');
          readers.push(candidate);input.value='';reset();render();
        };
        status.replaceChildren(add);
      }catch{if(current()&&request===generation)reset('Could not confirm a mutual friend. Check the username and connection.')}
      finally{busy=find.disabled=false}
    };
    return record=>{
      if(!current()||!origin(record)||JSON.stringify(record)!==before||busy||candidate||input.value.trim()){
        note.textContent='Finish or clear the username search. If the book changed, reopen it.';return false;
      }
      for(const r of readers){
        if(duplicate(r)||(!existing.includes(r)&&!mutual(owner,r.uid))){
          note.textContent='Check for a duplicate name or a changed friendship.';return false;
        }
      }
      if(readers.length!==existing.length||readers.some((r,i)=>r!==existing[i])){
        if(readers.length)record.privateReaders=readers;else delete record.privateReaders;
      }
      return true;
    };
  }
  // The initial render can precede guard hydration. Accept only an exact
  // completion still present in that adventure, never an index or title match.
  function source(entry) {
    if(!origin(entry))return;
    const key='wheel-child-prototype-v01';
    const registry=JSON.parse(localStorage.getItem('wheel-child-companions-v01')||'[]');
    const matches=[];
    for(const adventure of registry){
      const json=adventure.id===window.wc179.active()?localStorage.getItem(key):adventure.data?.[key];
      const state=JSON.parse(json||'{}');
      for(const row of state.history||[]){
        if(row?.wc179Id===entry.wc179Id)matches.push({...row,adventure:adventure.id});
      }
    }
    if(matches.length===1&&JSON.stringify(matches[0])===JSON.stringify(entry))return matches[0];
  }
  return {edit,source,canOpen:mutual,history(entry,id,registry,owner){
    if(!owner||viewer()!==owner||entry.wc179Id!==id||!id||id.includes(':legacy:')||
       entry.audio||entry.dnf||entry.status==='dnf'||!entry.adventure||!Array.isArray(registry))return [];
    const matches=registry.filter(r=>r?.id===entry.adventure);
    if(matches.length!==1||matches[0].mode!=='solo')return [];
    return saved(entry,owner).filter(r=>/^[A-Za-z0-9_-]{1,128}$/.test(r.uid))
      .map(r=>({uid:r.uid,name:'@'+r.username,privateSolo:true}));
  },labels:entry=>origin(entry)?saved(entry,viewer()).map(r=>'@'+r.username).join(', '):''};
}
