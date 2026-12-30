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

  const criteria={
    totalCompletedBooks:'Finish distinct books with both a title and an author.',
    verifiedBuddyBooksCompleted:'Finish distinct books in verified Buddy Reads.',
    validEvolutionAchieved:'Reveal a companion’s first evolution or higher.',
    mythicFinalFormsAttained:'Reach the final form of Leviathan or Behemoth.',
    distinctOwnedCosmetics:'Own different cosmetic items on your account.',
    distinctDiscoveredForms:'Discover different companion forms across species and stages.'
  };
  const summary=el('achievementSummary');
  const note=el('achievementHistoryNote');
  function galleryCard(state,family){
    const level=tier(state,family), count=metric(state,family.metric);
    const targets=family.tiers;
    const item=node('article');
    const art=new Image();
    art.src=family.asset;
    art.alt='';
    if(!level)item.dataset.locked='';
    const copy=node('div');
    const tierText=targets.length>1?' · Tier '+level+' of '+targets.length:'';
    const description=family.id==='first-chapter'?'Finish a book with a title and author.'
      : family.id==='bookbound'?'Finish a book in a verified Buddy Read.':criteria[family.metric];
    copy.append(node('strong',family.name),node('small',level?'Earned'+tierText:'Locked'),
      node('p',description));
    const progress=level===targets.length
      ? (targets.length===1?'1 / 1 · Goal reached':targets[level-1]+' reached · Top tier')
      : count+' / '+targets[level]+(level?' · Next tier':' · To unlock');
    copy.append(node('b',progress));
    if(targets.length>1)copy.append(node('span','Tier goals  '+targets.join(' · ')));
    item.append(art,copy);
    return item;
  }

  const validOwned=owned=>[...owned].filter(id=>typeof id==='string'&&/^[a-z0-9-]{1,80}$/.test(id));

  // One private snapshot per explicit gallery visit. Reuse confirmed collection evidence
  // without opening Profile, scanning histories, or writing a milestone transaction.
  window.wcCollectionAchievements=async owner=>{
    const [{families},snapshot]=await Promise.all([catalog,window.wcPrivateMilestones.read(owner)]);
    return (evidence,owned)=>{
      const forms=window.wcCollectionsForms().filter(form=>evidence.has(form.id)).map(form=>form.id);
      const state=snapshot({forms,owned:validOwned(owned||[])});
      return families.map(family=>({
        earned:tier(state,family)>0,
        card:()=>galleryCard(state,family)
      }));
    };
  };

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
    const focused=list.contains(document.activeElement)?document.activeElement.dataset.family:null;
    const scroller=list.parentElement;
    const offset=scroller.scrollTop;
    summary.textContent=earned.length+' of '+families.length+' earned · '+state.slots.length+' of 3 featured';
    note.textContent=session.missingAuthor
      ? 'Some finished books have no author listed. They appear in history, but only distinct title and author pairs count toward book achievements.'
      : 'Each title and author pair counts once toward book achievements, even on rereads.';
    list.replaceChildren();
    for(const family of families){
      const row=node('li');
      row.append(galleryCard(state,family));
      const featured=state.slots.includes(family.id);
      if(tier(state,family)){
        const action=node('button',featured?'Remove':'Feature');
        action.type='button';
        action.dataset.family=family.id;
        action.disabled=session.saving||!featured&&state.slots.length>=3;
        action.setAttribute('aria-label',(featured?'Remove ':'Feature ')+family.name);
        action.setAttribute('aria-pressed',String(featured));
        action.onclick=()=>{
          update(session,{}, {id:family.id,feature:!featured},family.id);
        };
        row.append(action);
      }
      list.append(row);
    }
    scroller.scrollTop=offset;
    if(focused)list.querySelector('button[data-family="'+focused+'"]')?.focus({preventScroll:true});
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
        if(active(session)){
          status.textContent='Could not verify achievement progress.';
          if(dialog.open)summary.textContent=status.textContent;
        }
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
    session.missingAuthor=detail.completed.some(book=>typeof book.title==='string'&&book.title.trim()&&
      (typeof book.author!=='string'||!book.author.trim()));
    const ids=await Promise.all(detail.completed.filter(book=>
      typeof book.title==='string'&&book.title.trim()&&typeof book.author==='string'&&book.author.trim()
    ).map(async book=>({id:await window.WheelChildReading.bookIdentity(book.title,book.author),buddy:book.verifiedBuddy})));
    if(active(session))update(session,{completed:ids.map(book=>book.id),buddy:ids.filter(book=>book.buddy).map(book=>book.id)});
  }

  function clear(){
    current?.stop?.();
    current=undefined;
    summary.textContent=note.textContent='';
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
        if(active(session))update(session,{owned:validOwned(owned)});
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
    list.parentElement.scrollTop=0;
  };
  // Escape belongs to the topmost dialog. Leave native dismissal intact.
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
  dialog.addEventListener('close',()=>{if(active(current))el('wcReaderAchievementsOpen').focus();});
  document.addEventListener('wc:reader-milestone-evidence',completed);
  document.addEventListener('wc:collections-membership',()=>{if(active(current))companions(current);});
  window.addEventListener('wc229-avatar-clear',clear);
  window.addEventListener('wheelchild:account-hydrated',()=>{if(!profile.hidden&&!active(current))open();});
  new MutationObserver(()=>profile.hidden?clear():open()).observe(profile,{attributes:true,attributeFilter:['hidden']});
  if(!profile.hidden)open();
})();
