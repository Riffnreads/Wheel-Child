(() => {
  'use strict';

  const speciesNames = {
    cat: 'Cat', otter: 'Otter', wolf: 'Wolf', griffin: 'Griffin',
    dragon: 'Dragon', phoenix: 'Phoenix', leviathan: 'Leviathan', behemoth: 'Behemoth'
  };
  const categories = ['Costumes', 'Backdrops', 'Emotes', 'Banners', 'Icons', 'Effects'];
  const actions = ['pet', 'play', 'feed'];
  const poses = ['idle', 'blink', ...actions];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const $ = id => document.getElementById(id);

  async function readCollection(filename) {
    const response = await fetch('./assets/Costumes/' + filename);
    if (!response.ok) throw Error('Costume catalog unavailable.');
    const data = await response.json();
    if (data.stageIndex !== 'one-based' || data.priceTokens !== 300 ||
        Object.keys(data.sets || {}).length !== Object.keys(speciesNames).length) {
      throw Error('Invalid costume catalog.');
    }
    return Object.entries(data.sets).map(([species, set]) => {
      if (!Object.hasOwn(speciesNames, species) || set.species !== species ||
          !/^[a-z][a-z0-9-]+$/.test(set.id) || set.priceTokens !== data.priceTokens ||
          typeof set.displayName !== 'string') throw Error('Invalid costume set.');
      for (const [stage, frame] of Object.entries(set.stages)) {
        for (const pose of poses) {
          const expected = 'assets/Costumes/' + species + '/' + set.id + '/stage-' + stage + '/' + pose + '.png';
          if (frame[pose] !== expected) throw Error('Invalid costume frame.');
        }
      }
      return {...set, collection: data.name};
    });
  }

  function catalog() {
    return Promise.all(['manifest.json', 'manifest-collection-ii.json'].map(readCollection)).then(results => {
      const sets = results.flat();
      if (new Set(sets.map(set => set.id)).size !== sets.length) throw Error('Duplicate costume set.');
      return sets;
    });
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, activate) {
    const control = element('button', text, 'small-btn');
    control.type = 'button';
    control.addEventListener('click', activate);
    return control;
  }

  function activeLook() {
    const species = document.body.dataset.wcSpecies;
    const label = $('speciesDisplay').textContent;
    const stage = Number(label.match(/Stage\s+(\d+)\b/i)?.[1]) || 1;
    const holder = $('petPlaceholder');
    const img = holder.querySelector('img');
    return {
      species, stage, label, original: img?.getAttribute('src') || '',
      background: getComputedStyle(holder.closest('.stage')).backgroundImage
    };
  }

  function wardrobePreview(scene, status) {
    let session;
    let timer;

    function dispose() {
      clearTimeout(timer);
      if (session) {
        for (const src of session.frames) {
          if (src.startsWith('blob:')) URL.revokeObjectURL(src);
        }
      }
      session = undefined;
    }

    function frame(state, pose) {
      if (state.requests.has(pose)) return state.requests.get(pose);
      const {set, look} = state;
      const source = set?.stages[look.stage]?.[pose];
      const work = (async () => {
        const url = source ? './' + source
          : await window.WheelChildPoseArt?.frame(look.species, look.stage, pose);
        if (session !== state) {
          if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
          return '';
        }
        if (url?.startsWith('blob:')) state.frames.add(url);
        return url;
      })();
      state.requests.set(pose, work);
      work.catch(() => state.requests.delete(pose));
      return work;
    }

    function idle(state) {
      if (session !== state) return;
      clearTimeout(timer);
      state.image.src = state.initial;
      if (!motion.matches) timer = setTimeout(() => {
        if (!document.hidden) react('blink');
        else idle(state);
      }, 3500 + Math.random() * 2500);
    }

    async function react(pose) {
      const state = session;
      if (!state) return;
      const version = ++state.action;
      clearTimeout(timer);
      try {
        const src = await frame(state, pose);
        if (session !== state || state.action !== version) return;
        if (src) state.image.src = src;
        timer = setTimeout(() => idle(state), pose === 'blink' ? 150 : window.WheelChildPoseArt?.duration[pose] || 1500);
      } catch {
        if (session === state && state.action === version) idle(state);
      }
    }

    function show(look, set) {
      dispose();
      const image = element('img');
      image.alt = set ? set.displayName + ' on ' + look.label : look.label;
      const initial = set?.stages[look.stage]?.idle
        ? './' + set.stages[look.stage].idle
        : look.original || window.WheelChildPoseArt?.idle(look.species, look.stage);
      if (!initial) {
        scene.replaceChildren(element('p', 'Companion art unavailable.'));
        return;
      }
      scene.style.backgroundImage = look.background;
      scene.replaceChildren(image);
      session = {look, set, initial, image, action: 0, frames: new Set(), requests: new Map()};
      status.textContent = set ? 'Locked costume preview. No changes will be saved.' : look.label;
      idle(session);
    }

    motion.addEventListener('change', () => { if (session) { session.action++; idle(session); } });
    return {show, react, dispose};
  }

  function init() {
    const shop = $('wcShopScreen'), open = $('companionShop'), back = $('wcShopBack');
    const grid = $('wcShopGrid'), filter = $('wcShopSpecies'), result = $('wcShopStatus');
    const editor = $('companionEditOverlay'), customize = $('companionEditOpen');
    const preview = wardrobePreview($('wcWardrobePreview'), $('wcWardrobeStatus'));
    const menu = $('wcShopCategories'), shell = $('gameShell');
    const options = editor.querySelector('.wc-wardrobe-options');
    const original = new Map();
    let sets, pending, category = 'Costumes', look;

    function load() {
      if (sets) return Promise.resolve(sets);
      if (!pending) pending = catalog().then(items => sets = items).finally(() => { pending = undefined; });
      return pending;
    }

    function openEditor(initial, previewLook = activeLook()) {
      const opened = document.activeElement;
      const browsing = Boolean(initial);
      $('companionEditTitle').textContent = browsing ? initial.displayName : 'Customize';
      for (const section of editor.querySelectorAll('section')) section.hidden = browsing;
      const defaultLook = element('span', 'Default Look · Equipped', 'wc-shop-coming');
      options.replaceChildren(defaultLook);
      editor.showModal();
      preview.show(previewLook, initial);
      editor.addEventListener('close', () => opened?.focus(), {once: true});
    }

    function addCard(name, src, detail, statusText, action) {
      const card = element('article', '', 'wc-shop-item');
      const art = element('div', '', 'wc-shop-art');
      if (src) {
        const image = element('img');
        image.src = src;
        image.alt = name;
        art.append(image);
      }
      const body = element('div', '', 'wc-shop-item-body');
      body.append(element('h3', name), element('p', detail), element('p', statusText, 'wc-shop-eligibility'));
      if (action) body.append(button('Preview', action));
      card.append(art, body);
      grid.append(card);
    }

    function render() {
      $('wcShopSpeciesRow').hidden = category !== 'Costumes';
      menu.querySelectorAll('button').forEach((entry, i) => entry.setAttribute('aria-pressed', String(category === categories[i])));
      grid.replaceChildren();
      if (category !== 'Costumes') {
        result.textContent = category + ' · Coming Soon';
        return;
      }
      result.textContent = sets ? 'Costume purchases are currently unavailable.' : 'Loading costumes…';
      const currentSpecies = filter.value === look.species;
      const stage = currentSpecies ? look.stage : 1;
      const plain = currentSpecies && look.original || window.WheelChildPoseArt?.idle(filter.value, stage);
      addCard('Default Look', plain, 'Free · ' + speciesNames[filter.value], currentSpecies ? 'Equipped' : 'Always available');
      for (const set of (sets || []).filter(item => item.species === filter.value && item.stages[stage])) {
        addCard(set.displayName, './' + set.stages[stage].idle,
          set.collection + ' · ' + speciesNames[set.species],
          set.priceTokens + ' tokens · Locked',
          () => openEditor(set, currentSpecies ? look : {
            species: set.species, stage, label: speciesNames[set.species] + ' · Stage 1', background: look.background
          }));
      }
    }

    function closeShop() {
      if (shop.hidden) return;
      shop.hidden = true;
      for (const [node, hidden] of original) node.hidden = hidden;
      original.clear();
    }

    categories.forEach(name => menu.append(button(name, () => { category = name; render(); })));
    for (const [id, label] of Object.entries(speciesNames)) filter.add(new Option(label, id));
    filter.addEventListener('change', render);
    actions.forEach(action => editor.querySelector('.wc-wardrobe-actions').append(
      button('Preview ' + action[0].toUpperCase() + action.slice(1), () => preview.react(action))));
    editor.addEventListener('close', preview.dispose);
    customize.addEventListener('click', () => openEditor());
    back.addEventListener('click', () => { closeShop(); open.focus(); });
    open.addEventListener('click', () => {
      if (!shop.hidden) return;
      original.clear();
      for (const node of shell.children) {
        if (node === shop) continue;
        original.set(node, node.hidden);
        node.hidden = true;
      }
      $('wcShopTokens').textContent = $('tokensText').textContent.trim();
      $('wc180ShopLabel').textContent = document.body.dataset.wcSolo === 'true' ? 'Tokens' : 'Shared Tokens';
      look = activeLook();
      filter.value = Object.hasOwn(speciesNames, look.species) ? look.species : 'cat';
      category = 'Costumes';
      shop.hidden = false;
      render();
      shop.scrollIntoView({block: 'start'});
      back.focus({preventScroll: true});
      load().then(() => { if (!shop.hidden) render(); })
        .catch(() => { if (!shop.hidden && category === 'Costumes') result.textContent = 'Costume catalog unavailable.'; });
    });
    document.addEventListener('wc:pose-catalog-ready', () => { if (!shop.hidden) render(); });
    new MutationObserver(() => {
      if (document.body.dataset.wcScreen === 'game') return;
      if (editor.open) editor.close();
      closeShop();
    }).observe(document.body, {attributeFilter: ['data-wc-screen']});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
