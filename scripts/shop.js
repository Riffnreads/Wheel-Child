(() => {
  'use strict';

  const speciesNames = {
    cat: 'Cat', otter: 'Otter', wolf: 'Wolf', griffin: 'Griffin',
    dragon: 'Dragon', phoenix: 'Phoenix', leviathan: 'Leviathan', behemoth: 'Behemoth'
  };
  const categories = ['Costumes', 'Backdrops', 'Auras', 'Emotes', 'Banners', 'Icons', 'Shared Chapter', 'Effects'];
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

  async function assetCatalog(directory, list, price) {
    const response = await fetch('./assets/' + directory + '/manifest.json');
    if (!response.ok) throw Error(directory + ' catalog unavailable.');
    const data = await response.json();
    if (!Array.isArray(data[list]) || data.priceTokens !== price) throw Error('Invalid ' + directory + ' catalog.');
    return data[list].filter(item => item.priceTokens === price).map(item => {
      if (!/^[a-z][a-z0-9-]+$/.test(item.id) || typeof item.name !== 'string'
          || !new RegExp('^assets/' + directory + '/[a-z0-9-]+/[a-z0-9-]+\\.(png|webp)$').test(item.image)) {
        throw Error('Invalid ' + directory + ' product.');
      }
      return {...item, displayName:item.name};
    });
  }

  // Static imageOverride paths from GroundedEnvironments/reward-manifest.json.
  // Resolve only for an existing catalog entry. Never modify the item.
  const rewardArtIds = new Set([
    'moonlit-orangerie', 'witchs-reading-nook', 'lilypond-haven', 'lantern-riverwalk',
    'aurora-pines', 'autumn-hearth', 'cloudspire-roost', 'stormwatch-ruins',
    'emberfall-forge', 'amethyst-vault', 'sunrise-sanctuary', 'dusklight-garden',
    'coral-palace', 'moon-tide-grotto', 'mosswood-sanctuary', 'celestial-mesa',
  ]);
  function rewardImage(item) {
    const path = item.species + '/' + item.id + '.webp';
    return rewardArtIds.has(item.id) && item.image === 'assets/Backdrops/' + path
      ? 'assets/GroundedEnvironments/rewards/' + path : item.image;
  }
  window.wcRewardArt = item => {
    const file = rewardImage(item);
    const original = 'url("' + new URL(item.image,document.baseURI).href + '")';
    if (file === item.image) return {background:original, placement:item.placement};
    const key = '--wc-reward-' + item.id;
    const root = document.documentElement.style;
    if (!root.getPropertyValue(key)) {
      const probe = new Image();
      probe.onerror = () => root.setProperty(key,original);
      probe.src = './' + file;
      root.setProperty(key,'url("' + probe.src + '")');
    }
    const placement = item.id === 'lilypond-haven'
      ? {...item.placement, petBaselineY:.82} : item.placement;
    return {background:'var(' + key + ')', placement};
  };

  const backdropsReady = assetCatalog('Backdrops','backdrops',200).catch(() => []);
  const iconsReady = window.WheelChildSharedChapter.extend(assetCatalog('Icons','icons',75).catch(() => []),'icon');
  window.WheelChildIcons = iconsReady;
  const iconGroups = {'companion-sigils':'Companion Sigils','arcane-symbols':'Arcane Symbols',
    'heraldic-crests':'Heraldic Crests','reader-sigils':'Reader Sigils'};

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
    const buddyArt = document.body.dataset.wcSolo === 'false'
      ? window.wcBuddyPreviewBaseArt?.(species,stage-1) : null;
    return {
      species, stage, label, original: buddyArt || img?.getAttribute('src') || '',
      background: getComputedStyle(holder.closest('.stage')).backgroundImage
    };
  }

  function wardrobePreview(scene, status) {
    let session;
    let timer;

    function dispose() {
      clearTimeout(timer);
      if (session) {
        session.removeAura?.();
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
      state.image.dataset.pose = 'idle';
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
        if (src) {
          state.image.dataset.pose = pose;
          state.image.src = src;
        }
        timer = setTimeout(() => idle(state), pose === 'blink' ? 150 : window.WheelChildPoseArt?.duration[pose] || 1500);
      } catch {
        if (session === state && state.action === version) idle(state);
      }
    }

    function show(look, set, aura) {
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
      const p = look.placement;
      scene.style.backgroundPosition = p?.backgroundPosition || '';
      if (p) Object.assign(image.style, {
        position:'absolute', left:p.petCenterX * 100 + '%', bottom:(1 - p.petBaselineY) * 100 + '%',
        width:p.petMaxWidth * 100 + '%', height:p.petMaxHeight * 100 + '%',
        transform:'translateX(-50%)', objectPosition:'center bottom'
      });
      scene.replaceChildren(image);
      const removeAura = aura && window.WheelChildAuras.mount(scene, aura, () => ({image,source:initial}));
      session = {look, set, initial, image, removeAura, action: 0, frames: new Set(), requests: new Map()};
      status.textContent = set ? 'Locked costume preview. No changes will be saved.' : look.label;
      idle(session);
    }

    motion.addEventListener('change', () => { if (session) { session.action++; idle(session); } });
    function showHeader(banner) {
      dispose();
      const title = element('div', $('activeBuddyGroupName').textContent, 'wc-banner-preview');
      window.WheelChildBanners.paint(title,banner);
      scene.style.backgroundImage = '';
      scene.replaceChildren(title);
    }
    return {show, showHeader, react, dispose};
  }

  function init() {
    const shop = $('wcShopScreen'), open = $('companionShop'), back = $('wcShopBack');
    const grid = $('wcShopGrid'), filter = $('wcShopSpecies'), result = $('wcShopStatus');
    const editor = $('companionEditOverlay'), customize = $('companionEditOpen');
    const preview = wardrobePreview($('wcWardrobePreview'), $('wcWardrobeStatus'));
    const menu = $('wcShopCategories'), shell = $('gameShell');
    const options = editor.querySelector('.wc-wardrobe-options');
    const original = new Map();
    let sets, backdrops = [], auras = [], banners = [], icons = [], emotes, pending, category = 'Costumes', look;
    let scope, unsubscribe, equipped = '', selectedBackdrop = '', selectedAura = '', selectedBanner = '', account, balance = null, busy = false;
    let shopReturnFocus, shopReturnScroll;
    const wallet = () => window.wcWardrobeStore;
    function showOutfit(value) {
      const {costume = equipped, backdrop = selectedBackdrop, aura = selectedAura, banner = selectedBanner} = value;
      if (equipped === costume && selectedBackdrop === backdrop && selectedAura === aura && selectedBanner === banner) return;
      equipped = costume;
      selectedBackdrop = backdrop;
      selectedAura = aura;
      selectedBanner = banner;
      document.dispatchEvent(new Event('wc:wardrobe-outfit'));
      if (!shop.hidden) render();
    }
    const scopeKey=item=>item&&[item.uid,item.id,item.adventure,item.creature,item.host].join('/');
    window.wcWardrobeVisibleBalance=()=>scopeKey(scope)===scopeKey(wallet()?.currentScope())?balance:null;
    function bindScope() {
      const next=wallet()?.currentScope();
      if(scopeKey(next)===scopeKey(scope))return;
      unsubscribe?.();
      scope = next;
      account = undefined;
      balance = null;
      showOutfit({costume:'',backdrop:'',aura:'',banner:''});
      if (editor.open) editor.close();
      const watching = scope;
      if (watching) unsubscribe = wallet().watch(watching, value => {
        if (scope === watching) showOutfit(value);
      }, amount => {
        if (scope !== watching) return;
        balance = amount;
        if (amount !== null) $('tokensText').textContent = String(amount);
        if (account && amount !== null) account.balance = amount;
        if (!shop.hidden) render(false);
      });
      if (!shop.hidden) closeShop();
      document.dispatchEvent(new Event('wc:wardrobe-scope'));
      if (scope && !scope.group) document.dispatchEvent(new Event('wc:wardrobe-bound'));
    }
    backdropsReady.then(items => {backdrops = items;document.dispatchEvent(new Event('wc:wardrobe-outfit'));if (!shop.hidden) render();});
    iconsReady.then(items => {icons = items;if (!shop.hidden) render();});
    window.WheelChildEmotes.catalog.then(items => {
      emotes = items;
      if (!shop.hidden && category === 'Emotes') render();
    });
    window.WheelChildAuras.catalog.then(items => {
      auras = items;
      document.dispatchEvent(new Event('wc:wardrobe-outfit'));
      if (!shop.hidden && category === 'Auras') render();
    });
    window.WheelChildBanners.catalog.then(items => {
      banners = items;
      document.dispatchEvent(new Event('wc:wardrobe-outfit'));
      if (!shop.hidden && category === 'Banners') render();
    });
    window.WheelChildBanner = () => banners.find(item => item.id === selectedBanner);
    window.WheelChildAura = () => auras.find(item => item.id === selectedAura);
    window.WheelChildBackdrop = () => backdrops.find(item => item.id === selectedBackdrop && item.species === document.body.dataset.wcSpecies);
    window.WheelChildCostumeFrames = (species, stage) =>
      sets?.find(set => set.id === equipped && set.species === species)?.stages[stage];
    function announce(error) {
      const message = error?.code === 'permission-denied' ? 'Your access or wallet changed. Reopen the wardrobe to try again.'
        : error?.message || 'Wardrobe unavailable.';
      (editor.open ? $('wcWardrobeStatus') : result).textContent = message;
    }
    async function getAccount() {
      bindScope();
      const active = scope;
      if (!active) return;
      if (active.group) await wallet().settle(active).catch(() => {});
      const state = await wallet().load(active);
      if (scope !== active) return;
      account = state;
      if (balance !== null) account.balance = balance;
      return state;
    }
    async function purchase(set) {
      if (busy || !scope || !account?.open) return;
      const active = scope;
      busy = true;
      render();
      try {
        const bought = await wallet().buy(active, set.id, set.priceTokens);
        if (bought?.legacy) throw Error('This adventure is awaiting wallet reconciliation.');
        if (scope === active) await getAccount();
      } catch (error) {
        if (scope === active) announce(error);
      } finally {
        busy = false;
        if (scope === active && !shop.hidden) render(false);
      }
    }

    function load() {
      if (sets) return Promise.resolve(sets);
      if (!pending) pending = catalog().then(items => sets = items).finally(() => { pending = undefined; });
      return pending;
    }

    function openEditor(initial, previewLook = activeLook(), initialType = 'costume') {
      const opened = document.activeElement;
      const browsing = Boolean(initial) || initialType !== 'costume';
      const defaultLabel = {aura:'No Aura',banner:'Default Header',backdrop:'Default Backdrop'}[initialType];
      $('companionEditTitle').textContent = browsing ? initial?.displayName || defaultLabel : 'Customize';
      for (const section of editor.querySelectorAll('section')) section.hidden = browsing;
      const active = scope;
      options.replaceChildren();
      editor.showModal();
      const draw = (set, type = 'costume') => {
        const backdrop = type === 'backdrop' ? set : backdrops.find(item => item.id === selectedBackdrop);
        const costume = type === 'costume' ? set : sets?.find(item => item.id === equipped);
        const scene = backdrop ? {...previewLook, ...window.wcRewardArt(backdrop)} : previewLook;
        const aura = type === 'aura' ? set : window.WheelChildAura();
        editor.querySelector('.wc-wardrobe-actions').hidden = type === 'banner';
        if (type === 'banner') preview.showHeader(set);
        else preview.show(scene,costume,aura);
        const id = set?.id || '';
        const current = {costume:equipped,backdrop:selectedBackdrop,aura:selectedAura,banner:selectedBanner}[type];
        const owned = !id || account?.owned.has(id);
        $('wcWardrobeStatus').textContent = id === current ? 'Equipped' : owned ? 'Available to equip' : 'Locked preview';
        options.querySelector('[data-wc-equip]')?.remove();
        if (owned && id !== current && active?.host && previewLook.species === activeLook().species && account?.balance !== null && account) {
          const save = button('Equip', async () => {
            save.disabled = true;
            try {
              const result = await wallet().equip(active, type, id, previewLook.species);
              if (result?.legacy) throw Error('This adventure is awaiting wardrobe reconciliation.');
              if (scope === active && editor.open) {
                showOutfit({[type]:id});
                draw(set,type);
              }
            } catch (error) {
              if (scope === active && editor.open) announce(error);
            } finally { save.disabled = false; }
          });
          save.dataset.wcEquip = '';
          options.append(save);
        }
      };
      const build = () => {
        if (!editor.open || scope !== active) return;
        options.replaceChildren();
        if (!browsing) {
          options.append(button('Default Look', () => draw(null)));
          for (const set of sets || []) {
            if (set.species === previewLook.species && (account?.owned.has(set.id) || set.id === equipped)) {
              options.append(button(set.displayName, () => draw(set)));
            }
          }
          options.append(button('Default Backdrop', () => draw(null,'backdrop')));
          for (const backdrop of backdrops) {
            if (backdrop.species === previewLook.species && (account?.owned.has(backdrop.id) || backdrop.id === selectedBackdrop)) {
              options.append(button(backdrop.name, () => draw(backdrop,'backdrop')));
            }
          }
          options.append(button('No Aura', () => draw(null,'aura')));
          for (const aura of auras) {
            if (account?.owned.has(aura.id) || aura.id === selectedAura) options.append(button(aura.displayName, () => draw(aura,'aura')));
          }
          options.append(button('Default Header', () => draw(null,'banner')));
          for (const banner of banners) {
            if (account?.owned.has(banner.id) || banner.id === selectedBanner) options.append(button(banner.displayName, () => draw(banner,'banner')));
          }
        }
        draw(initialType !== 'costume' ? initial : initial || sets?.find(set => set.id === equipped),initialType);
      };
      build();
      Promise.all([load(), getAccount()]).then(build).catch(announce);
      editor.addEventListener('close', () => opened?.focus(), {once: true});
    }

    function addCard(name, src, detail, statusText, action, sale, price = 300) {
      const card = element('article', '', 'wc-shop-item');
      const art = element('div', '', 'wc-shop-art');
      if (src) {
        const image = element('img');
        if (src.fallback && src.url !== src.fallback) {
          image.addEventListener('error', () => { image.src = src.fallback; }, {once:true});
        }
        image.src = src.url || src;
        image.alt = name;
        art.append(image);
      }
      const body = element('div', '', 'wc-shop-item-body');
      body.append(element('h3', name), element('p', detail), element('p', statusText, 'wc-shop-eligibility'));
      if (action) body.append(button('Preview', action));
      if (sale) {
        const buy = button('Buy for '+price+' tokens', sale);
        buy.disabled = busy || account.balance < price;
        body.append(buy);
      }
      card.append(art, body);
      grid.append(card);
    }

    const buddyPreview=()=>document.body.dataset.wcScreen==='game' && document.body.dataset.wcSolo==='false'
      && !!window.wc247bActiveBuddy?.()?.id;
    function render(updateStatus = true) {
      $('wcShopSpeciesRow').hidden = !['Costumes','Backdrops'].includes(category);
      menu.querySelectorAll('button').forEach((entry, i) => {
        entry.hidden = categories[i] === 'Shared Chapter' ? !buddyPreview()
          : Boolean(scope?.group && !scope.host && categories[i] !== 'Emotes');
        entry.setAttribute('aria-pressed', String(category === categories[i]));
      });
      grid.replaceChildren();
      $('wcShopTokens').textContent = account?.balance ?? $('tokensText').textContent.trim();
      const available = item => account?.open && scope?.host && !account.owned.has(item.id)
        && (!item.buddyExclusive || !!scope.group);
      if (category === 'Shared Chapter') {
        result.textContent = account?.open && scope?.host ? '' : 'Shared Chapter purchases are currently unavailable.';
        if (buddyPreview()) window.WheelChildSharedChapter.catalog.then(items => {
          if (category !== 'Shared Chapter' || !buddyPreview() || shop.hidden) return;
          grid.replaceChildren();
          for (const item of items) {
            const preview = item.type === 'emote' ? () => window.WheelChildEmotes.preview(item)
              : item.type === 'icon' ? null : () => openEditor(item,activeLook(),item.type);
            const equipped = item.id === selectedAura || item.id === selectedBanner
              || item.id === window.WheelChildIconSelection?.()?.group;
            addCard(item.name, './' + item.image, item.priceTokens + ' shared tokens',
              equipped ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : 'Locked',
              preview, available(item) ? () => purchase(item) : null,item.priceTokens);
          }
        });
        return;
      }
      if (category === 'Backdrops') {
        if (updateStatus) result.textContent = backdrops.length ? '' : 'Loading backdrops…';
        const companion = activeLook();
        if (companion.species === filter.value) {
          const image = companion.background.match(/^url\("(.*)"\)$/)?.[1];
          addCard('Default Backdrop',image,'Free',selectedBackdrop ? 'Always available' : 'Equipped',
            () => openEditor(null,companion,'backdrop'));
        }
        for (const item of backdrops.filter(entry => entry.species === filter.value)) {
          addCard(item.name,{url:'./'+rewardImage(item), fallback:'./'+item.image},'Fantasy backdrop',
            selectedBackdrop === item.id ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : '200 tokens · Locked',
            () => openEditor(item, companion.species === item.species ? companion : {...companion,
              species:item.species,stage:1,label:speciesNames[item.species]+' · Stage 1',
              original:window.WheelChildPoseArt?.idle(item.species,1)},'backdrop'),
            available(item) && selectedBackdrop !== item.id ? () => purchase(item) : null,200);
        }
        return;
      }
      if (category === 'Icons') {
        if (updateStatus) result.textContent = icons.length ? '' : 'Loading icons…';
        const equippedIcons = window.WheelChildIconSelection?.();
        for (const [group,label] of Object.entries(iconGroups)) {
          grid.append(element('h3',label,'wc-shop-group'));
          for (const item of icons.filter(icon => icon.collection === group)) {
            const status = equippedIcons?.personal === item.id ? 'Equipped on profile'
              : equippedIcons?.group === item.id ? 'Equipped in Buddy Read' : account?.owned.has(item.id) ? 'Owned' : '75 tokens · Locked';
            addCard(item.name,'./'+item.image,'Fantasy icon',status,
              null,available(item) ? () => purchase(item) : null,75);
          }
        }
        return;
      }
      if (category === 'Banners') {
        if (updateStatus) result.textContent = banners.length ? '' : 'Banner catalog unavailable.';
        addCard('Default Header',null,'Free',selectedBanner ? 'Always available' : 'Equipped',
          () => openEditor(null,activeLook(),'banner'));
        for (const item of banners.filter(entry=>!entry.buddyExclusive||account?.owned.has(entry.id)||selectedBanner===entry.id)) {
          addCard(item.displayName,'./'+item.image,'Adventure banner',
            selectedBanner === item.id ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : '150 tokens · Locked',
            () => openEditor(item,activeLook(),'banner'),
            available(item) ? () => purchase(item) : null,150);
        }
        return;
      }
      if (category === 'Auras') {
        if (updateStatus) result.textContent = auras.length ? '' : 'Aura catalog unavailable.';
        addCard('No Aura',null,'Free',selectedAura ? 'Always available' : 'Equipped',
          () => openEditor(null,activeLook(),'aura'));
        for (const item of auras.filter(entry=>!entry.buddyExclusive||account?.owned.has(entry.id)||selectedAura===entry.id)) {
          addCard(item.displayName,'./'+item.texture,'Fantasy aura',
            selectedAura === item.id ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : '150 tokens · Locked',
            () => openEditor(item,activeLook(),'aura'),
            available(item) ? () => purchase(item) : null,150);
        }
        return;
      }
      if (category === 'Emotes') {
        if (updateStatus) result.textContent = !emotes ? 'Loading emotes…'
          : !emotes.length ? 'Emote catalog unavailable.'
          : account?.open ? '' : 'Emote purchases are currently unavailable.';
        for (const [tier, label] of [['basic', 'Basic'], ['premium', 'Magical']]) {
          if (!emotes?.length) break;
          grid.append(element('h3', label, 'wc-shop-group'));
          for (const item of emotes.filter(entry => entry.tier === tier && (!entry.buddyExclusive || account?.owned.has(entry.id)))) {
            addCard(item.name, './' + item.image, 'Companion reaction',
              account?.owned.has(item.id) ? 'Owned' : item.priceTokens + ' tokens · Locked',
              () => window.WheelChildEmotes.preview(item), available(item) ? () => purchase(item) : null,
              item.priceTokens);
          }
        }
        return;
      }
      if (category !== 'Costumes') {
        result.textContent = category + ' · Coming Soon';
        return;
      }
      if (updateStatus) result.textContent = !sets ? 'Loading costumes…' : account?.open ? '' : 'Costume purchases are currently unavailable.';
      const currentSpecies = filter.value === look.species;
      const stage = currentSpecies ? look.stage : 1;
      const plain = currentSpecies && look.original || window.WheelChildPoseArt?.idle(filter.value, stage);
      addCard('Default Look', plain, 'Free · ' + speciesNames[filter.value], currentSpecies && !equipped ? 'Equipped' : 'Always available');
      for (const set of (sets || []).filter(item => item.species === filter.value && item.stages[stage])) {
        addCard(set.displayName, './' + set.stages[stage].idle,
          set.collection + ' · ' + speciesNames[set.species],
          (set.id === equipped ? 'Equipped' : account?.owned.has(set.id) ? 'Owned' : set.priceTokens + ' tokens · Locked'),
          () => openEditor(set, currentSpecies ? look : {
            species: set.species, stage, label: speciesNames[set.species] + ' · Stage 1', background: look.background
          }), account?.open && scope?.host && !account.owned.has(set.id) && set.id !== equipped
            ? () => purchase(set) : null);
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
    customize.addEventListener('click', () => { bindScope(); openEditor(); });
    back.addEventListener('click', () => {
      closeShop();
      if (shopReturnFocus?.id === 'wcCompanionEmotes') {
        window.scrollTo({top:shopReturnScroll,behavior:'instant'});
        document.dispatchEvent(new Event('wc:emote-shop-return'));
      } else shopReturnFocus?.focus();
    });
    function openShop(emotesShortcut = false) {
      if (!shop.hidden) return;
      bindScope();
      if (emotesShortcut && !scope) return;
      shopReturnFocus = emotesShortcut ? $('wcCompanionEmotes') : open;
      shopReturnScroll = window.scrollY;
      original.clear();
      for (const node of shell.children) {
        if (node === shop) continue;
        original.set(node, node.hidden);
        node.hidden = true;
      }
      $('wcShopTokens').textContent = $('tokensText').textContent.trim();
      $('wc180ShopLabel').textContent = document.body.dataset.wcSolo === 'true' ? 'Solo Tokens' : 'Shared Tokens';
      look = activeLook();
      filter.value = Object.hasOwn(speciesNames, look.species) ? look.species : 'cat';
      category = emotesShortcut ? 'Emotes' : 'Costumes';
      shop.hidden = false;
      render();
      shop.scrollIntoView({block: 'start'});
      back.focus({preventScroll: true});
      Promise.all([load(), getAccount()]).then(() => { if (!shop.hidden) render(); })
        .catch(() => { if (!shop.hidden && category === 'Costumes') result.textContent = 'Costume catalog unavailable.'; });
    }
    open.addEventListener('click', () => openShop());
    document.addEventListener('wc:pose-catalog-ready', () => { if (!shop.hidden) render(); });
    document.addEventListener('wc:pose-catalog-ready', bindScope);
    document.addEventListener('wc:wardrobe-roster', bindScope);
    document.addEventListener('wc:wardrobe-icons', () => { if (!shop.hidden && category==='Icons') render(false); });
    document.addEventListener('wc:open-emotes', () => openShop(true));
    window.addEventListener('wheelchild:account-hydrated', bindScope);
    window.addEventListener('wc229-avatar-clear', bindScope);
    document.addEventListener('wc:wardrobe-ready', () => {
      unsubscribe?.();
      scope = undefined;
      bindScope();
    });
    window.addEventListener('wheelchild:creature-changed', bindScope);
    load().then(() => document.dispatchEvent(new Event('wc:wardrobe-outfit'))).catch(() => {});
    new MutationObserver(() => {
      bindScope();
      if (document.body.dataset.wcScreen === 'game') return;
      if (editor.open) editor.close();
      closeShop();
    }).observe(document.body, {attributeFilter: ['data-wc-screen', 'data-wc-wardrobe-creature', 'data-wc-species']});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
