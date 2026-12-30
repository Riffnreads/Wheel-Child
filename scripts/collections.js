(() => {
  const panel = document.getElementById('wcCollections');
  const tabs = document.getElementById('wcCollectionsCategories');
  const filter = document.getElementById('wcCollectionsFilter');
  const grid = document.getElementById('wcCollectionsGrid');
  const status = document.getElementById('wcCollectionsStatus');
  const badges = document.getElementById('wcCollectionBadges');
  const hint = panel.querySelector('.hint');
  const collectionHint = hint.textContent;
  const categories = ['Companions','Costumes','Backdrops','Icons','Emotes','Auras','Banners','Achievements'];
  const activeUid = () => window.wcAccountActions?.getUser?.()?.uid;
  const accountReady = uid => !!uid && uid === activeUid() && window.wcWardrobeAccountReady?.(uid);
  let view, catalog;

  function item(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  function draw(current) {
    if (panel.hidden || current !== view || !accountReady(current.uid)) return;
    const {category, evidence, owned} = current;
    const achievements = category === 'Achievements';
    const entries = current.badges?.(evidence,owned);
    const companions = category === 'Companions';
    const all = companions ? window.wcCollectionsForms() : catalog?.[category.toLowerCase()] || [];
    const known = companions ? evidence : owned;
    const scores = new Map();
    if (entries) scores.set('Achievements', entries.filter(entry=>entry.earned).length + ' / ' + entries.length);
    for (const name of categories) {
      const list = name === 'Companions' ? window.wcCollectionsForms() : catalog?.[name.toLowerCase()];
      const unlocked = name === 'Companions' ? evidence : owned;
      if (list && unlocked) scores.set(name, list.filter(entry => unlocked.has(entry.id)).length + ' / ' + list.length);
    }
    for (const control of tabs.children) {
      const name = control.dataset.category;
      control.textContent = scores.has(name) ? name + ' · ' + scores.get(name).replaceAll(' ', '\u00a0') : name;
      control.setAttribute('aria-pressed', String(name === category));
    }
    filter.options[1].textContent = achievements ? 'Earned' : 'Unlocked';
    filter.options[2].textContent = achievements ? 'Locked' : 'Not confirmed';
    hint.textContent = achievements
      ? 'Each badge counts once across tiers. Book achievements count distinct title and author pairs. Choose featured badges in Profile.'
      : collectionHint;
    badges.hidden = !achievements;
    badges.replaceChildren();
    if (achievements) {
      grid.replaceChildren();
      filter.disabled = !entries;
      if (!entries) {
        status.textContent = current.badgesFailed ? 'Achievements unavailable. Reopen My Collections to retry.' : 'Checking achievements…';
        return;
      }
      for (const entry of entries) {
        if (filter.value !== 'all' && entry.earned !== (filter.value === 'owned')) continue;
        const row = item('li');
        row.append(entry.card());
        badges.append(row);
      }
      status.textContent = badges.children.length ? '' : 'No achievements match this filter.';
      return;
    }
    filter.disabled = !known;
    const visible = filter.value === 'all' || !known ? all
      : all.filter(entry => known.has(entry.id) === (filter.value === 'owned'));
    grid.replaceChildren();
    for (const entry of visible) {
      const unlocked = known?.has(entry.id);
      const name = companions
        ? unlocked ? entry.name : entry.species.charAt(0).toUpperCase()+entry.species.slice(1)+' · Stage '+(entry.stage+1)
        : entry.displayName || entry.name;
      const card = item('article');
      const art = item('div');
      art.className = 'wc-collection-art';
      if (companions && !unlocked) {
        art.classList.add('wc-collection-silhouette');
        // Show a generic shape until this form has been personally revealed.
        const icon = item('img');
        icon.src = 'assets/Collections/menu-icon.png';
        icon.alt = '';
        art.append(icon);
      } else if (companions && current.images.has(entry.id)) {
        // Keep an in-flight or decoded portrait across ownership redraws.
        art.append(current.images.get(entry.id));
      } else {
        const img = item('img');
        if (companions) current.images.set(entry.id,img);
        img.loading = 'lazy';
        // Register only an already-discovered form. The existing lazy observer
        // will decode the approved image first and restore the legacy on failure.
        if (!companions || !window.wcStory?.selection?.(img,entry.image,current.attempts)) img.src = entry.image;
        img.alt = '';
        art.append(img);
      }
      if (!unlocked) card.classList.add('wc-collection-locked');
      const unlockedLabel = companions
        ? current.permanent?.has(entry.id) ? 'Unlocked · saved' : 'Unlocked · current'
        : 'Unlocked';
      card.append(art,item('h3',name),item('small',known ? unlocked ? unlockedLabel : companions ? 'Not confirmed' : 'No account grant' : 'Ownership unavailable'));
      if (entry.buddyExclusive) card.append(item('small','Buddy exclusive'));
      grid.append(card);
    }
    status.textContent = !known ? (current.owned === null ? 'Ownership is currently unavailable.' : 'Verifying this collection…') : !all.length ? 'Collection unavailable.'
      : !visible.length ? 'No items match this filter.'
      : companions && current.verification === 'loading' ? 'Checking saved discoveries…'
      : companions && current.verification === 'unavailable' ? 'Some saved discoveries unavailable; showing available records.' : '';
  }

  function refreshEvidence(current) {
    const refresh = current.refresh = {};
    const apply = discoveries => {
      if (view !== current || refresh !== current.refresh || !accountReady(current.uid)) return;
      for (const {species,stage} of discoveries || []) {
        if (!Number.isInteger(stage)) continue;
        current.evidence.add(species+':'+stage);
      }
      draw(current);
    };
    current.evidence = new Set(current.permanent);
    apply(window.wcCollectionsSoloEvidence());
    window.wcCollectionsBuddyEvidence?.(current.uid).then(apply);
  }

  function close() {
    view?.stop?.();
    view = undefined;
    badges.replaceChildren();
    for (const control of tabs.children) control.textContent = control.dataset.category;
    grid.replaceChildren();
    status.textContent = '';
  }

  function open() {
    close();
    const uid = activeUid();
    if (!accountReady(uid)) return;
    const current = view = {uid,images:new Map(),attempts:new Set(),category:'Companions',evidence:new Set(),permanent:new Set(),verification:'loading'};
    filter.value = 'all';
    refreshEvidence(current);
    // Permanent receipts are account-wide and unaffected by roster reloads.
    // Fetch once on open; discard an in-flight response after account change.
    const persisted = window.wcCollectionsPersistence?.load(uid);
    Promise.resolve(persisted).then(result=>{
      if (view !== current || !accountReady(uid)) return;
      current.permanent = result?.forms || new Set();
      current.verification = !result || result.unavailable ? 'unavailable' : 'ready';
      for (const form of current.permanent) current.evidence.add(form);
      draw(current);
    }).catch(()=>{
      if (view !== current || !accountReady(uid)) return;
      current.verification = 'unavailable';
      draw(current);
    });
    window.WheelChildCollectionCatalogs().then(result=>{
      if (view !== current || !accountReady(uid)) return;
      catalog = result;
      draw(current);
    }).catch(()=>{if (view===current && current.category!=='Achievements') status.textContent = 'Cosmetic catalog unavailable.';});
    current.stop = window.wcWardrobeStore?.watchOwned(uid, grants=>{
      if (view !== current || !accountReady(uid)) return;
      current.owned = grants;
      draw(current);
    },()=>{
      if (view !== current || !accountReady(uid)) return;
      current.owned = null;
      draw(current);
    });
  }

  for (const name of categories) {
    const control = item('button',name);
    control.type = 'button';
    control.dataset.category = name;
    control.addEventListener('click',()=>{
      if (!view) return;
      const current = view;
      if (name === 'Achievements' && !current.requested) {
        current.requested = true;
        window.wcCollectionAchievements(current.uid).then(render=>{
          if (view !== current || !accountReady(current.uid)) return;
          current.badges = render;
          draw(current);
        }).catch(()=>{
          if (view !== current || !accountReady(current.uid)) return;
          current.badgesFailed = true;
          draw(current);
        });
      }
      view.category = name;
      draw(view);
    });
    tabs.append(control);
  }
  document.addEventListener('wc:collections-membership',()=>{if(view)refreshEvidence(view);});
  filter.addEventListener('change',()=>{if (view) draw(view);});
  new MutationObserver(()=>panel.hidden ? close() : open()).observe(panel,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('wheelchild:account-hydrated',()=>{
    if (!panel.hidden && !view) open();
  });
  window.addEventListener('wc229-avatar-clear',()=>{
    close();
    if (!panel.hidden) document.getElementById('wcCollectionsBack').click();
  });
  if (!panel.hidden) open();
})();
