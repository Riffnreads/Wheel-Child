// Only render artwork the existing view has already selected. A missing pack
// leaves all original src, discovery, entitlement and reveal paths intact.
(() => {
  'use strict';
  const pack = window.wcFantasyPack;
  if (!pack) return;
  const root = './assets/RealisticFantasy/v1/';
  const absolute = new URL('.',document.baseURI).href;
  const path = url => (url||'').replace(absolute,'').replace(/^\.\//,'');
  const aliases = new Map(Object.entries(pack.aliases));
  const icons = new Map(Object.entries(pack.images));
  const pending = new Map(), ready = new Set(), failed = new Set();
  function warm(file) {
    if (!file || failed.has(file)) return Promise.resolve(false);
    if (ready.has(file)) return Promise.resolve(true);
    if (!pending.has(file)) {
      const image = new Image();
      image.src = root+file;
      pending.set(file,image.decode().then(()=>{
        ready.add(file);
        return true;
      },()=>{failed.add(file);return false;}).finally(()=>pending.delete(file)));
    }
    return pending.get(file);
  }

  // Stage arguments are one-based. Saved/visitor zero-based stages already
  // pass through wcSavedVisual; never infer a stage from account progress.
  const resolve = (species,stage,costume='',pose='idle') =>
    pack.frames[[species,stage,costume].join(':')]?.[pose];
  const fromSource = src => {
    const [id,pose] = aliases.get(path(src)) || [];
    return pack.frames[id]?.[pose];
  };
  const scenes = new WeakMap(), requests = new WeakMap(), legacy = new Set();
  const sceneSelector = '.stage,.wc-save-scene,.wc-wardrobe-stage,.wc-shop-scene-art,.selection-scene,.wc-reader-favorite-scene';
  const habitats = {cat:'cat',wolf:'wolf',griffin:'griffin',dragon:'dragon',phoenix:'phoenix',
    behemoth:'behemoth',leviathan:'leviathan',otter:['otter-pup','tide-otter','river-guardian']};
  const ground = {cat:.72,otter:.73,wolf:.83,griffin:.69,dragon:.74,phoenix:.72,leviathan:.74,behemoth:.72};
  const extent = new Map();
  // One envelope across the three looks and all five actions. Extended canvas
  // fire can use more width, but the body never shrinks when switching poses.
  for (const [key,poses] of Object.entries(pack.frames)) {
    const form=key.split(':').slice(0,2).join(':');
    const box=extent.get(form)||[0,0,0,0];
    for (const [, , ,ax,ay,l,t,r,b] of Object.values(poses)) {
      [ax-l,ay-t,r-ax,b-ay].forEach((value,i)=>box[i]=Math.max(box[i],value));
    }
    extent.set(form,box);
  }
  // Only static, uncostumed selection cards use idle bounds. Interactive
  // scenes keep the shared all-pose envelope. Values are [height, foot line].
  const selectionFit = {
    'otter:2:':[.68,.79],
    'wolf:1:':[.68,.755], 'wolf:3:':[.75,.805],
    'behemoth:3:':[.65,.735], 'behemoth:4:':[.71,.78], 'behemoth:5:':[.77,.84]
  };
  function position(scene) {
    const state=scenes.get(scene);
    if(!state)return;
    const {img,key,frame,placement:p}=state;
    if(!scene.contains(img))return;
    const [species,number]=key.split(':'), stage=Number(number);
    const [,cw,ch,ax,ay]=frame;
    const fit=scene.matches('.selection-scene') && frame===pack.frames[key].idle && selectionFit[key];
    const [l,t,r,b]=fit ? [ax-frame[5],ay-frame[6],frame[7]-ax,frame[8]-ay] : extent.get(species+':'+stage);
    const w=scene.clientWidth,h=scene.clientHeight;
    if(!w||!h)return;
    const hub=img.parentElement.id==='petPlaceholder';
    const card=scene.matches('.wc-shop-scene-art,.selection-scene');
    const baseline=fit ? fit[1] : (p?.petBaselineY??ground[species]);
    const x=w*(p?.petCenterX??.5), y=h*baseline;
    // In a wide frame, align the source waterline with the same viewport
    // waterline. When cropped horizontally the authored Y crop has no effect.
    if(p && scene.dataset.storyScene==='paint'){
      const [left]=p.backgroundPosition.split(' ');
      scene.style.setProperty('--story-crop',w>1.5*h ? left+' '+baseline*100+'%' : p.backgroundPosition);
    }
    const desired=p?.petMaxHeight??(card?.69:Math.min(.74,.56+.047*(stage-1)));
    const safe=hub&&w<=600?53:4;
    const scale=Math.min(fit ? h*fit[0]/(frame[8]-frame[6]) : h*desired/690,w*(p?.petMaxWidth??.93)/(l+r),
      (x-3)/l,(w-x-3)/r,Math.max(1,y-safe)/t,b>0?(h-y-2)/b:Infinity);
    for (const [prop,v] of Object.entries({x:x-ax*scale,y:y-ay*scale,w:cw*scale,h:ch*scale}))
      img.style.setProperty('--story-'+prop,v+'px');
    img.style.setProperty('--story-origin',ax/cw*100+'% '+ay/ch*100+'%');
  }
  const sizes=new ResizeObserver(rows=>rows.forEach(row=>position(row.target)));
  function clearScene(scene) {
    if(!scene)return;
    sizes.unobserve(scene);
    scenes.delete(scene);
    delete scene.dataset.storyScene;
    scene.style.removeProperty('--story-bg');
    scene.style.removeProperty('--story-crop');
  }
  // Static selection cards reserve a sized image slot. Queue the original
  // only if either the chosen idle or its habitat actually fails.
  const selections=new WeakMap();
  function selection(img,source,attempts){
    if(!fromSource(source))return false;
    selections.set(img,{source,attempts});
    return true;
  }
  function original(img,fallback) {
    requests.delete(img);
    if(img.isConnected && selections.has(img))img.src=selections.get(img).source;
    delete img.dataset.storyFrame;
    delete img.dataset.storyLoading;
    if(fallback)img.srcset=fallback;
    else img.removeAttribute('srcset');
    const scene=img.closest(sceneSelector);
    if(scene && scenes.get(scene)?.img===img)clearScene(scene);
  }
  function render(img,source,pose='idle',fallback='') {
    const [key,action]=aliases.get(path(source))||[];
    const frame=key && pack.frames[key][pose||action];
    const file=frame?.[0]||icons.get(path(source));
    if(!file){
      if(requests.has(img))original(img,fallback);
      return;
    }
    const scene=frame && img.closest(sceneSelector);
    const reward=scene?.dataset.storyReward;
    const species=key?.split(':')[0],stage=Number(key?.split(':')[1]);
    const habitat=species==='otter'?habitats.otter[stage-1]:habitats[species];
    const bg=scene && (reward?pack.rewards[reward]?.[0]:pack.defaults[habitat]);
    const previous=requests.get(img);
    // Retry transient failures on a newly visible card only. Do not restart
    // for an error fallback, animation tick or repeated observer delivery.
    if(!previous && selections.has(img)){
      if(img.hasAttribute('src'))return;
      // Collections can redraw a card while evidence arrives. Only a fresh
      // visit should retry a failed file, not each render within that visit.
      const {attempts}=selections.get(img);
      if(!attempts?.has(file)){
        attempts?.add(file);
        for(const asset of [file,bg])if(failed.delete(asset))ready.delete(asset);
      }
    }
    if(previous?.file===file&&previous.reward===reward&&previous.scene===scene)return;
    const ticket={file,reward,scene,key,fallback};
    requests.set(img,ticket);
    if(!previous || previous.key!==key)img.dataset.storyLoading='';
    function apply(){
      if(requests.get(img)!==ticket||!img.isConnected)return;
      if(failed.has(file)||failed.has(bg)){
        original(img,fallback);
        if(scene)clearScene(scene);
        return;
      }
      if(scene){
        let placement=reward && (pack.rewards[reward]?.[1]||scene._storyPlacement);
        if(reward==='lilypond-haven' && legacy.has(reward))placement={...placement,petBaselineY:.78};
        scenes.set(scene,{img,key,frame,placement});
        scene.dataset.storyScene=bg?'paint':'retain';
        if(bg){
          scene.style.setProperty('--story-bg','url("'+new URL(root+bg,document.baseURI).href+'")');
          scene.style.setProperty('--story-crop',placement?.backgroundPosition||'50% '+ground[species]*100+'%');
        }
        position(scene);
        sizes.observe(scene);
      }
      img.dataset.storyFrame=file;
      img.srcset=root+file;
      delete img.dataset.storyLoading;
    }
    if(ready.has(file)&&(!bg||ready.has(bg)))apply();
    else Promise.all([warm(file),bg&&warm(bg)]).then(apply);
  }
  // Static portraits, authorized catalogue cards and saved rows are created
  // by several independent views. Only match exact existing asset paths.
  function refresh(img){
    if(!img.isConnected||img.parentElement.id==='petPlaceholder')return;
    const src=selections.get(img)?.source||img.getAttribute('src');
    render(img,src,img.dataset.pose||aliases.get(path(src))?.[1]||'idle');
  }
  const visible=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting){
      visible.unobserve(target);refresh(target);
    }
  },{rootMargin:'120px'});
  function release(img){
    visible.unobserve(img);
    const ticket=requests.get(img);
    if(ticket)original(img,ticket.fallback);
  }
  document.addEventListener('error',event=>{
    const img=event.target, ticket=requests.get(img);
    if(!ticket || !img.currentSrc?.endsWith('/'+ticket.file))return;
    if(selections.has(img))event.stopImmediatePropagation();
    failed.add(ticket.file);
    original(img,ticket.fallback);
  },true);
  function inspect(img){
    if(img.loading==='lazy'&&!requests.has(img))visible.observe(img);
    else refresh(img);
  }
  new MutationObserver(records=>{
    for(const row of records){
      if(row.type==='attributes'){
        if(row.target.tagName==='IMG')inspect(row.target);
        continue;
      }
      for(const el of row.addedNodes)if(el.nodeType===1){
        if(el.tagName==='IMG')inspect(el);
        else el.querySelectorAll('img').forEach(inspect);
      }
      for(const el of row.removedNodes)if(el.nodeType===1&&!el.isConnected){
        if(el.matches(sceneSelector))clearScene(el);
        el.querySelectorAll('[data-story-scene]').forEach(clearScene);
        if(el.tagName==='IMG')release(el);
        el.querySelectorAll('img[loading=lazy],img[data-story-loading],img[data-story-frame]').forEach(release);
      }
    }
  }).observe(document.documentElement,{childList:true,subtree:true,attributeFilter:['src']});
  function backdrop(scene,item){
    if(!scene)return;
    const id=item?.id||'';
    if((scene.dataset.storyReward||'')===id)return;
    scene.dataset.storyReward=id;
    scene._storyPlacement=item?.placement;
    const img=scene.querySelector('#petPlaceholder > img')||scene.querySelector(':scope > img');
    if(!img)return;
    if(img.parentElement.id==='petPlaceholder')document.dispatchEvent(new Event('wc:story-background'));
    else refresh(img);
  }
  async function atlas(name){
    const row=pack.atlas[pack.front[name]||name];
    if(!row)return null;
    const image=new Image();
    image.src=root+row[0];
    try{await image.decode();return {image,x:row[1],y:row[2]};}catch{return null;}
  }
  window.wcStory={selection,resolve,fromSource,render,original,warm,backdrop,atlas,root,
    legacyBackdrop(id){
      legacy.add(id);
      if(id!=='lilypond-haven')return;
      for(const scene of document.querySelectorAll('[data-story-reward="lilypond-haven"]')){
        const state=scenes.get(scene);
        if(state){state.placement={...state.placement,petBaselineY:.78};position(scene);}
      }
    },
    async landscape(scene,species,stage){
      const id=species==='otter'?habitats.otter[stage-1]:habitats[species];
      const file=pack.defaults[id];
      if(await warm(file)){
        scene.style.setProperty('--story-bg','url("'+new URL(root+file,document.baseURI).href+'")');
        scene.style.setProperty('--story-crop','center');
        scene.dataset.storyScene='paint';
      }
    },
    portrait:(src,species)=>{if(src&&pack.icons[species])icons.set(src,pack.icons[species]);},
    footprint(img){
      const f=scenes.get(img.closest(sceneSelector))?.frame;
      if(f)return [f[5]/f[1],f[7]/f[1],f[4]/f[2]];
    }
  };
})();
