(() => {
  const byId = id => document.getElementById(id);
  const panel = byId('wcProfileOverlay');
  const choice = byId('wcReaderFavoriteChoice');
  const preview = byId('wcReaderFavoritePreview');
  const save = byId('wcReaderFavoriteSave');
  const status = byId('wcReaderFavoriteStatus');
  const stable = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
  const uid = () => window.wcAccountActions?.getUser?.()?.uid;
  let view, dispose, catalog;
  const active = owner => !panel.hidden && !!owner && view === owner && uid() === owner.uid
    && window.wcWardrobeAccountReady?.(owner.uid);

  function clearPreview() {
    dispose?.();
    dispose = undefined;
    preview.hidden = true;
    preview.replaceChildren();
  }

  async function paint(owner) {
    clearPreview();
    const key = choice.value;
    const entry = owner.options.get(key);
    if (!entry) return;
    const scene = document.createElement('div');
    const image = new Image();
    const caption = document.createElement('figcaption');
    image.src = entry.form.image;
    image.alt = entry.form.name;
    caption.textContent = entry.label;
    scene.className = 'wc-reader-favorite-scene';
    window.wcDefaultScene(scene,entry.form.species,entry.form.stage+1);
    image.onerror=()=>{if(image.getAttribute('src')!==entry.form.image)image.src=entry.form.image;};
    scene.append(image);
    preview.replaceChildren(scene,caption);
    preview.hidden = false;
    try {
      const [look, products] = await Promise.all([
        window.wcWardrobeStore?.readFavoriteLook(entry.scope),
        (catalog ||= window.WheelChildCollectionCatalogs().catch(()=>{catalog=undefined;}))
      ]);
      if (!products || !active(owner) || choice.value !== key || !scene.isConnected) return;
      const costume = products.costumes.find(item=>item.id===look?.costume&&item.species===entry.form.species);
      const backdrop = products.backdrops.find(item=>item.id===look?.backdrop&&item.species===entry.form.species);
      const aura = products.auras.find(item=>item.id===look?.aura);
      const frame = costume?.stages[entry.form.stage+1]?.idle;
      if (frame) image.src = './'+frame;
      if (backdrop?.placement) {
        window.wcStory?.backdrop(scene,backdrop);
        const p=backdrop.placement;
        scene.style.backgroundImage=window.wcRewardBackground(backdrop);
        scene.style.backgroundPosition=p.backgroundPosition;
        Object.assign(image.style,{left:p.petCenterX*100+'%',bottom:(1-p.petBaselineY)*100+'%',
          width:p.petMaxWidth*100+'%',height:p.petMaxHeight*100+'%'});
      }
      if (aura) dispose = window.WheelChildAuras.mount(scene,aura,()=>({image,source:image.src}));
    } catch {}
  }

  async function refresh(owner) {
    choice.disabled = save.disabled = true;
    const ticket = owner.ticket = {};
    clearPreview();
    status.textContent = 'Checking revealed companions…';
    const solo = window.wcCollectionsSoloEvidence();
    const buddy = await window.wcCollectionsBuddyEvidence(owner.uid).catch(()=>[]);
    if (!active(owner) || owner.ticket !== ticket) return;
    const forms = new Map(window.wcCollectionsForms().map(form=>[form.id,form]));
    const options = new Map();
    for (const record of [...solo,...buddy]) {
      const group = record.id || '';
      const context = group || record.adventure;
      if (!stable.test(context||'') || !stable.test(record.creature||'')) continue;
      const form = forms.get(record.species+':'+record.stage);
      if (!form) continue;
      const key = [group?'g':'s',context,record.creature].join('~');
      const label = record.name && record.name !== form.name ? record.name+' · '+form.name : form.name;
      options.set(key,{form,label,scope:{
        id:group?'g~'+group:'s~'+owner.uid,group,adventure:record.adventure,creature:record.creature
      }});
    }
    owner.options = options;
    choice.replaceChildren(new Option('No favorite',''));
    for (const [key,item] of options) choice.add(new Option(item.label,key));
    choice.value = options.has(owner.saved.key)?owner.saved.key:'';
    choice.disabled = false;
    save.disabled = choice.value === owner.saved.key;
    status.textContent = owner.saved.key&&!options.has(owner.saved.key)
      ? 'The saved companion is currently unavailable.' : !options.size ? 'No revealed companions available.' : '';
    paint(owner);
  }

  choice.addEventListener('gallery-cancel',()=>{
    if(!active(view)||!view.options)return;
    choice.value=view.options.has(view.saved.key)?view.saved.key:'';
    save.disabled=true;
    paint(view);
  });
  choice.addEventListener('change',()=>{
    if (!active(view)) return;
    save.disabled = choice.value === view.saved.key;
    paint(view);
  });
  save.addEventListener('click',async()=>{
    const owner = view, key = choice.value;
    const valid = () => active(owner)&&!choice.disabled&&(!key||owner.options?.has(key));
    if (!valid() || save.disabled) return;
    save.disabled = true;
    try {
      const updated = await window.wcPrivateFavoriteCompanion.save(owner.uid,key,owner.saved.revision,valid);
      if (!active(owner)) return;
      owner.saved = updated;
      status.textContent = key ? 'Favorite saved privately.' : 'Favorite cleared.';
      save.disabled = choice.value === key;
    } catch(error) {
      if (active(owner)) {
        status.textContent = error.message || 'Could not save your favorite.';
        save.disabled = choice.disabled;
      }
    }
  });

  function close() {
    view = undefined;
    choice.disabled = save.disabled = true;
    choice.replaceChildren();
    status.textContent = '';
    clearPreview();
  }

  async function open() {
    close();
    const owner = view = {uid:uid()};
    if (!active(owner)) return;
    try {
      owner.saved = await window.wcPrivateFavoriteCompanion.read(owner.uid);
      if (active(owner)) refresh(owner);
    } catch {
      if (active(owner)) status.textContent = 'Could not load your favorite.';
    }
  }
  document.addEventListener('wc:collections-membership',()=>{if (active(view)&&view.saved) refresh(view);});
  window.addEventListener('wc229-avatar-clear',close);
  new MutationObserver(()=>panel.hidden ? close() : open()).observe(panel,{attributes:true,attributeFilter:['hidden']});
  if (!panel.hidden) open();
})();
