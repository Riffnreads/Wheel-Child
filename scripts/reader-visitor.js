(() => {
  const panel = document.getElementById('wcProfileOverlay');
  const settings = document.getElementById('wcReaderVisitorSettings');
  const choices = document.getElementById('wcReaderVisitorChoices');
  const status = document.getElementById('wcReaderVisitorStatus');
  const gateway = () => window.wcVisitorProfiles;
  const user = () => window.wcAccountActions?.getUser?.()?.uid;
  const labels = {
    favorite:'Favorite companion',
    book1:'Completed book 1', book2:'Completed book 2', book3:'Completed book 3',
    showcase1:'Showcase 1', showcase2:'Showcase 2', showcase3:'Showcase 3',
    partner1:'Reading partner'
  };
  const calendar = new Intl.DateTimeFormat(undefined,{timeZone:'UTC'});
  const names = {
    'first-chapter':'First Chapter','bookbound':'Bookbound',
    ascension:'Ascension','mythic-ascendant':'Mythic Ascendant',curator:'Curator'
  };
  let ticket;
  const forms = () => new Map(window.wcCollectionsForms().map(form=>[form.id,form]));
  const formFor = data => forms().get(data.species+':'+data.stage);
  const summary = data => data?.species ? formFor(data)?.name
    : data?.badge ? names[data.badge] : data?.title ? [data.title,data.author].filter(Boolean).join(' · ') : data?.reader ? 'Verified reader' : '';
  const distinct = (items,key) => [...new Map(items.map(item=>[key(item),item])).values()];
  function button(text,run){
    const control=document.createElement('button');
    control.type='button';
    control.textContent=text;
    control.addEventListener('click',run);
    return control;
  }

  async function loadOptions(owner){
    const [reveals,history,owned,products]=await Promise.all([
      window.wcCollectionsBuddyEvidence(owner).catch(()=>[]),window.wcPrivateBuddyHistory(owner,true).catch(()=>null),
      window.wcWardrobeStore?.readOwned(owner).catch(()=>new Set()),window.WheelChildCollectionCatalogs().catch(()=>({}))
    ]);
    const list=forms();
    const favorites=reveals.filter(item=>list.has(item.species+':'+item.stage)).map(item=>({
      proof:{group:item.id,creature:item.creature,species:item.species,stage:item.stage},
      data:{species:item.species,stage:item.stage}
    }));
    const completed=(history?.books||[]).filter(item=>item.visitorAvailable&&item.verifiedBuddy&&item.finishedAt);
    const books=distinct(completed,item=>JSON.stringify([
      item.title.trim().normalize('NFKC').toLowerCase(),String(item.author||'').trim().normalize('NFKC').toLowerCase()
    ])).map(item=>{
      const date=item.finishedAt.toDate();
      date.setUTCHours(0,0,0,0);
      return {proof:{group:item.group,book:item.book},data:{title:item.title,author:item.author||'',date}};
    });
    const awards=favorites.filter(item=>item.data.stage>0).flatMap(item=>[
      {proof:item.proof,data:{badge:'ascension'}},
      ...(['leviathan','behemoth'].includes(item.data.species)&&item.data.stage===4
        ? [{proof:item.proof,data:{badge:'mythic-ascendant'}}]:[])
    ]);
    const grantIds=[...new Set(Object.values(products).flat().filter(product=>owned?.has(product.id)&&product.priceTokens>0)
      .map(product=>product.id))].sort();
    if(grantIds.length>=5)awards.push({proof:{products:grantIds.slice(0,5)},data:{badge:'curator'}});
    const eligible=completed.find(book=>book.eligibleVisitorMilestone);
    if(eligible){
      for(const badge of ['first-chapter','bookbound']){
        awards.push({proof:{group:eligible.group,book:eligible.book},data:{badge}});
      }
    }
    const partners=distinct(completed.flatMap(item=>item.partners.filter(reader=>window.wcPrivateProfileCanOpen(owner,reader.uid))
      .map(reader=>({
        proof:{group:item.group,book:item.book,partner:reader.uid},data:{reader:reader.uid},label:reader.name
      }))),item=>item.data.reader);
    return {favorites,books,awards:distinct(awards,item=>item.data.badge),partners};
  }

  async function open(priorOptions){
    const owner=user(), token=ticket={};
    choices.replaceChildren();
    status.textContent='Checking shareable Buddy Read records…';
    const live=()=>ticket===token&&owner&&owner===user()&&!panel.hidden&&settings.open;
    if(!live()||!gateway())return;
    try{
      const slots=gateway().slots;
      const [options,saved]=await Promise.all([priorOptions||loadOptions(owner),Promise.all(slots.map(slot=>gateway().read(owner,slot)))]);
      if(!live())return;
      status.textContent='';
      for(const [i,slot] of slots.entries()){
        const row=document.createElement('div');
        row.className='wc-reader-visitor-choice';
        const label=document.createElement('label');
        label.textContent=labels[slot];
        const select=document.createElement('select');
        select.id='wcVisitorChoice-'+slot;
        label.htmlFor=select.id;
        const candidates=slot==='favorite'?options.favorites:slot.startsWith('book')?options.books
          : slot.startsWith('showcase')?options.awards:options.partners;
        const prior=saved[i];
        select.add(new Option(prior?'Shared: '+summary(prior):'Private',''));
        for(const [index,entry] of candidates.entries())select.add(new Option(entry.label||summary(entry.data),String(index+1)));
        const share=button('Share',()=>save(candidates[Number(select.value)-1]));
        const remove=button('Stop sharing',()=>save(null));
        share.disabled=true;
        remove.hidden=!prior;
        select.disabled=!candidates.length;
        select.addEventListener('change',()=>{share.disabled=!select.value;});
        async function save(entry){
          if(!live()||entry===undefined)return;
          select.disabled=share.disabled=remove.disabled=true;
          try{await gateway().publish(owner,slot,entry);if(live())await open(options);}
          catch{
            if(!live())return;
            status.textContent='Sharing could not be updated. Check that the Buddy Read record is still available.';
            select.disabled=!candidates.length;
            share.disabled=!select.value;
            remove.disabled=false;
          }
        }
        row.append(label,select,share,remove);
        choices.append(row);
      }
    }catch{if(live())status.textContent='Could not check sharing. Your private records are still available in My Profile.';}
  }
  settings.addEventListener('toggle',()=>{if(settings.open)open();else{ticket=undefined;choices.replaceChildren();}});
  document.addEventListener('wc:reader-profile-links',()=>{if(!panel.hidden&&settings.open)open();});
  document.addEventListener('wc:collections-membership',()=>{if(!panel.hidden&&settings.open)open();});
  new MutationObserver(()=>{if(panel.hidden){ticket=undefined;settings.open=false;choices.replaceChildren();}})
    .observe(panel,{attributes:true,attributeFilter:['hidden']});

  window.WheelChildVisitor={watch(reader,root,isAllowed){
    const values=new Map();
    let stopped=false;
    function paint(){
      root.replaceChildren();
      if(stopped||!isAllowed())return;
      const seen=new Set();
      for(const slot of gateway().slots){
        const data=values.get(slot), name=summary(data);
        if(!name)continue;
        const key=JSON.stringify([data.species,data.stage,data.badge,data.title?.trim().toLowerCase(),data.author?.trim().toLowerCase(),data.reader]);
        if(seen.has(key))continue;
        seen.add(key);
        const row=document.createElement('article');
        const heading=document.createElement('strong');
        heading.textContent=slot.startsWith('showcase')?'Achievement':slot.startsWith('book')?'Completed Buddy Read':labels[slot];
        row.append(heading);
        const form=data.species&&formFor(data);
        if(form||data.badge){
          const art=new Image();
          art.src=form?.image||'./assets/Achievements/'+data.badge+'.png';
          art.alt='';
          row.append(art);
        }
        const owner=user();
        if(data.reader&&window.wcPrivateProfileCanOpen(owner,data.reader)&&data.reader!==reader){
          const profile=button(name,()=>{if(isAllowed())window.wcOpenPrivateProfilePartner(owner,data.reader);});
          row.append(profile);
          gateway().readerName(owner,data.reader).then(label=>{
            if(label&&profile.isConnected&&isAllowed())profile.textContent=label;
          }).catch(()=>{});
        }else{
          const detail=document.createElement('span');
          const date=data.date?.toDate?.();
          detail.textContent=(data.reader===owner?'You':name)+(date?' · '+calendar.format(date):'');
          row.append(detail);
        }
        root.append(row);
      }
    }
    const stops=gateway().slots.map(slot=>gateway().watch(reader,slot,data=>{
      // Render only a server-authorized canonical form. Never fall back to private favorites.
      if(slot==='favorite' && (!data || Object.keys(data).length!==2 ||
          typeof data.species!=='string' || !Number.isInteger(data.stage) || !formFor(data)?.image)){
        values.delete(slot);
      }else{
        values.set(slot,data);
      }
      paint();
    },()=>{values.delete(slot);paint();}));
    return ()=>{stopped=true;stops.forEach(stop=>stop());values.clear();root.remove();};
  }};
})();
