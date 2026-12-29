(() => {
  const el = id=>document.getElementById(id);
  const profile=el('wcProfileOverlay');
  const dialog=el('wcReaderAchievementsDialog');
  const showcase=el('wcReaderShowcase');
  const list=el('wcReaderAchievementsList');
  const status=el('wcReaderAchievementsStatus');
  const uid=()=>window.wcAccountActions?.getUser?.()?.uid;
  const active=session=>session && current===session && !profile.hidden && uid()===session.uid
    && window.wcWardrobeAccountReady?.(session.uid);
  const catalog=fetch('./assets/Achievements/manifest.json').then(response=>{
    if(!response.ok)throw Error('Achievement catalog unavailable.');
    return response.json();
  });
  // Avoid unhandled rejections while this feature is closed.
  catalog.catch(()=>{});
  let current;

  function node(tag,text){
    const result=document.createElement(tag);
    if(text)result.textContent=text;
    return result;
  }

  function metric(state,name){
    const counts={
      totalCompletedBooks:state.completed.length,
      verifiedBuddyBooksCompleted:state.buddy.length,
      validEvolutionAchieved:Number(state.forms.some(form=>!form.endsWith(':0'))),
      mythicFinalFormsAttained:Number(state.forms.some(form=>form==='leviathan:4'||form==='behemoth:4')),
      distinctOwnedCosmetics:state.owned.length,
      distinctDiscoveredForms:state.forms.length
    };
    return counts[name]||0;
  }

  function tier(state,family){
    return family.tiers.filter(value=>metric(state,family.metric)>=value).length;
  }

  function card(state,family){
    const item=node('article');
    const level=tier(state,family);
    if(level){
      const art=new Image();
      art.src=family.asset;
      art.alt='';
      item.append(art);
    } else {
      item.dataset.locked='';
    }
    item.append(node('strong',family.name));
    const progress=metric(state,family.metric);
    item.append(node('small',level===family.tiers.length?'Earned · Maximum tier'
      : (level?'Tier '+level+' · ':'')+progress+' / '+family.tiers[level]));
    return item;
  }

  function render(session){
    if(!active(session)||!session.state||!session.families)return;
    el('wcReaderAchievementsOpen').disabled=false;
    const {state,families}=session;
    const earned=families.filter(family=>tier(state,family));
    showcase.replaceChildren();
    for(const id of state.slots){
      const family=earned.find(item=>item.id===id);
      if(family)showcase.append(card(state,family));
    }
    if(!showcase.children.length)showcase.append(node('p','Choose up to three earned achievements in View All.'));
    list.replaceChildren();
    for(const family of families){
      const row=node('li');
      row.append(card(state,family));
      const featured=state.slots.includes(family.id);
      if(tier(state,family)){
        const action=node('button',featured?'Remove from showcase':'Feature achievement');
        action.type='button';
        action.disabled=session.saving||!featured&&state.slots.length>=3;
        action.setAttribute('aria-label',(featured?'Remove ':'Feature ')+family.name);
        action.onclick=()=>{
          update(session,{}, {id:family.id,feature:!featured},family.id);
        };
        row.append(action);
      }
      list.append(row);
    }
    status.textContent='';
  }

  function update(session,evidence,slots,focus){
    if(!active(session))return;
    session.queue=session.queue.then(async()=>{
      if(!active(session))return;
      session.saving=true;
      try {
        session.state=await window.wcPrivateMilestones.update(session.uid,evidence,slots);
      } catch {
        if(active(session))status.textContent='Could not verify achievement progress.';
        return;
      } finally {
        session.saving=false;
      }
      render(session);
      if(focus&&dialog.open&&active(session)){
        const index=session.families.findIndex(item=>item.id===focus);
        list.children[index]?.querySelector('button')?.focus();
      }
    });
  }

  async function companions(session){
    // Owner display only. No discovery, visitor or reward writes use this journal.
    session.proofs ??= Promise.resolve(window.wcCollectionsPersistence?.load(session.uid))
      .then(result=>result?.forms instanceof Set ? result.forms : new Set(),()=>new Set());
    const solo=window.wcCollectionsSoloEvidence();
    const buddy=await window.wcCollectionsBuddyEvidence(session.uid).catch(()=>[]);
    if(!active(session))return;
    const saved=await session.proofs;
    if(!active(session))return;
    const forms=window.wcCollectionsForms().filter(form=>saved.has(form.id)||
      [...solo,...buddy].some(record=>record.species===form.species&&record.stage===form.stage));
    update(session,{forms:forms.map(form=>form.id)});
  }

  async function completed({detail}){
    const session=current;
    if(!active(session)||detail.uid!==session.uid)return;
    const ids=await Promise.all(detail.completed.filter(book=>
      typeof book.title==='string'&&book.title.trim()&&typeof book.author==='string'&&book.author.trim()
    ).map(async book=>({id:await window.WheelChildReading.bookIdentity(book.title,book.author),buddy:book.verifiedBuddy})));
    if(active(session))update(session,{completed:ids.map(book=>book.id),buddy:ids.filter(book=>book.buddy).map(book=>book.id)});
  }

  function clear(){
    current?.stop?.();
    current=undefined;
    el('wcReaderAchievementsOpen').disabled=true;
    if(dialog.open)dialog.close();
    list.replaceChildren();
    showcase.replaceChildren();
    status.textContent='';
  }

  async function open(){
    clear();
    const session=current={uid:uid(),queue:Promise.resolve()};
    if(!active(session))return;
    status.textContent='Checking achievements…';
    try {
      session.families=(await catalog).families;
      if(!active(session))return;
      // Use the last confirmed snapshot. Local Firestore cache and pending
      // writes never supply cosmetic ownership evidence.
      session.stop=window.wcWardrobeStore.watchOwned(session.uid,owned=>{
        if(active(session))update(session,{owned:[...owned].filter(id=>typeof id==='string'&&/^[a-z0-9-]{1,80}$/.test(id))});
      },()=>{});
      update(session,{});
      companions(session);
    } catch {
      if(active(session))status.textContent='Achievements unavailable.';
    }
  }

  el('wcReaderAchievementsOpen').onclick=()=>{
    if(!active(current)||!current.state)return;
    render(current);
    dialog.showModal();
  };
  dialog.addEventListener('close',()=>{if(active(current))el('wcReaderAchievementsOpen').focus();});
  document.addEventListener('wc:reader-milestone-evidence',completed);
  document.addEventListener('wc:collections-membership',()=>{if(active(current))companions(current);});
  window.addEventListener('wc229-avatar-clear',clear);
  window.addEventListener('wheelchild:account-hydrated',()=>{if(!profile.hidden&&!active(current))open();});
  new MutationObserver(()=>profile.hidden?clear():open()).observe(profile,{attributes:true,attributeFilter:['hidden']});
  if(!profile.hidden)open();
})();
