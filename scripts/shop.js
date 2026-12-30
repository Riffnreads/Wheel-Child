(() => {
  'use strict';

  const speciesNames = {
    cat: 'Cat', otter: 'Otter', wolf: 'Wolf', griffin: 'Griffin',
    dragon: 'Dragon', phoenix: 'Phoenix', leviathan: 'Leviathan', behemoth: 'Behemoth'
  };
  const stageCounts = {cat:3,otter:3,wolf:3,griffin:3,dragon:4,phoenix:4,leviathan:5,behemoth:5};
  // The same original environments used by the 300 hub and saved previews.
  // This resolver only affects Shop and Customize. The scene work can replace
  // these sources independently without changing stage evidence or outfit IDs.
  const environments = {
    cat:['Kitten-environment.png'],
    otter:['Otter_Environment.png','Tide_otter_environment.png','Riverguard_environment.png'],
    wolf:['Wolf-pup-environment.png'],griffin:['Griffin-hatchling-environment.png'],
    dragon:['Dragon-hatchling-background.png'],phoenix:['Pheonix-hatchling-environment.png'],
    leviathan:['Leviathan-hatchling-environment.png'],behemoth:['Behemoth-calf-environment.png']
  };
  const categories = ['Costumes', 'Backdrops', 'Auras', 'Emotes', 'Banners', 'Icons', 'Shared Chapter'];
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
      const stages = Object.entries(set.stages || {});
      if (stages.length !== stageCounts[species]) throw Error('Incomplete costume stages.');
      for (const [stage, frame] of stages) {
        if (!/^[1-5]$/.test(stage) || Number(stage) > stageCounts[species]) throw Error('Invalid costume stage.');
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

  // The canonical catalog owns products and prices. This optional file can
  // only replace artwork on an existing, matching product.
  async function rewardCatalog() {
    const [items, visuals] = await Promise.all([
      assetCatalog('Backdrops','backdrops',200),
      fetch('./assets/GroundedEnvironments/reward-manifest.json')
        .then(response => response.ok ? response.json() : null).catch(() => null)
    ]);
    if (!Array.isArray(visuals?.backdrops)) return items;
    return items.map(item => {
      const row = visuals.backdrops.find(v => v?.id === item.id);
      const expected = 'assets/GroundedEnvironments/rewards/' + item.species + '/' + item.id + '.webp';
      if (row?.species !== item.species || row.originalAsset !== item.image || row.imageOverride !== expected) return item;
      const placement = item.id === 'lilypond-haven' && row.visualPlacementOverride?.petBaselineY === .82
        ? {...item.placement, petBaselineY: .82} : item.placement;
      return {...item, imageOverride:row.imageOverride, placement};
    });
  }
  const backdropsReady = rewardCatalog().catch(() => []);

  // Only check selected scenes. One failed decode restores the existing art
  // in every mounted Hub, saved card and wardrobe using that backdrop.
  window.wcRewardBackground = item => {
    const fallback = 'url("' + new URL(item.image,document.baseURI).href + '")';
    if (!item.imageOverride) return fallback;
    const key = '--wc-reward-' + item.id;
    const root = document.documentElement.style;
    if (!root.getPropertyValue(key)) {
      const probe = new Image();
      probe.onerror = () => { root.setProperty(key, fallback); window.wcStory?.legacyBackdrop(item.id); };
      probe.src = './' + item.imageOverride;
      root.setProperty(key, 'url("' + probe.src + '")');
    }
    return 'var(' + key + ')';
  };
  const iconsReady = window.WheelChildSharedChapter.extend(assetCatalog('Icons','icons',75).catch(() => []),'icon');
  window.WheelChildIcons = iconsReady;
  window.WheelChildCollectionCatalogs = async () => {
    const [costumes,backdrops,icons,emotes,auras,banners,exclusive] = await Promise.all([
      catalog(),backdropsReady,iconsReady,window.WheelChildEmotes.catalog,
      window.WheelChildAuras.catalog,window.WheelChildBanners.catalog,window.WheelChildSharedChapter.catalog
    ]);
    const all={costumes:costumes.map(set=>({...set,image:set.stages[1].idle})),backdrops:[...backdrops],icons:[...icons],emotes:[...emotes],
      auras:auras.map(aura=>({...aura,image:aura.texture})),banners:[...banners]};
    for(const item of exclusive){
      const bucket=all[item.type+'s'];
      if(bucket&&!bucket.some(product=>product.id===item.id))bucket.push({...item,buddyExclusive:true});
    }
    return all;
  };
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

  function costumeFrame(set, species, stage, pose) {
    return set?.species === species && set.stages[stage]?.[pose] || '';
  }

  function ambient(species, stage, item) {
    const files = environments[species];
    const path = item?.species === species ? item.image
      : files && 'assets/Backgrounds/' + files[Math.min(stage,files.length)-1];
    return {
      background: path ? 'url("./' + path + '")' : '',
      position: item?.species === species ? item.placement?.backgroundPosition || 'center' : 'center'
    };
  }

  function baseLook(species, stage, backdrop) {
    return {
      species, stage, backdrop:backdrop?.species === species ? backdrop : null,
      label: window.wc289CompanionStage?.(species,stage-1)?.label || speciesNames[species] + ' · Stage ' + stage,
      original: window.wcBuddyPreviewBaseArt?.(species,stage-1) || window.WheelChildPoseArt?.idle(species,stage),
      ...ambient(species,stage,backdrop)
    };
  }

  function activeLook() {
    const species = document.body.dataset.wcSpecies;
    if (!Object.hasOwn(stageCounts,species)) return null;
    const label = $('speciesDisplay').textContent;
    const declared = Number(label.match(/Stage\s+(\d+)\b/i)?.[1]);
    const source = $('petPlaceholder').querySelector('img')?.src;
    // The scene's base src stays intact while costume/care poses use srcset.
    // Resolve that currently rendered asset so a temporary label or the local
    // host's save can never reveal a joined reader's newer form.
    const rendered = Array.from({length:stageCounts[species]},(_,index)=>index+1).find(stage=>{
      const canonical = window.wcBuddyPreviewBaseArt?.(species,stage-1);
      return canonical && source === new URL(canonical,document.baseURI).href;
    });
    const validLabel = declared >= 1 && declared <= stageCounts[species];
    const stage = rendered && validLabel ? Math.min(rendered,declared) : rendered || (validLabel ? declared : 1);
    return baseLook(species,stage,window.WheelChildBackdrop?.());
  }

  function discover(look, uid) {
    const known = new Map([[look.species,look.stage]]);
    if (!window.wcWardrobeAccountReady?.(uid)) return known;
    const add = (species,state) => {
      const stage = 1 + Math.max(0, Number(state.happinessEvolutionUnlocked)||0,
        species === 'otter' ? Number(state.otterEvolvedStage)||0 : 0);
      if (Number.isInteger(stage) && stage <= stageCounts[species]) {
        known.set(species,Math.max(stage,known.get(species)||1));
      }
    };
    for (const adventure of window.wc234OwnAdventures?.()?.solo || []) {
      let saved;
      try { saved = JSON.parse(adventure.data?.['wheel-child-prototype-v01'] || '{}'); } catch { continue; }
      const companions = Array.isArray(saved.creatures) ? saved.creatures : [];
      for (const companion of companions) {
        if (companion?.id && companion.id !== saved.activeCreatureId) add(companion.species,companion);
      }
      add(companions.find(companion=>companion?.id===saved.activeCreatureId)?.species || adventure.species,saved);
    }
    return known;
  }

  function stageControls(parent, species, stage, unlocked, choose) {
    parent.replaceChildren();
    parent.setAttribute('role','group');
    parent.setAttribute('aria-label','Preview form for ' + speciesNames[species]);
    const heading = element('span','Preview form','wc-shop-stage-label');
    heading.setAttribute('aria-hidden','true');
    parent.append(heading);
    for (let index=1;index<=stageCounts[species];index++) {
      const locked=index>unlocked;
      const control=button('Stage '+index+(locked?' · Locked':''),()=>choose(index));
      control.disabled=locked;
      if (locked) control.dataset.wcStageLocked='';
      control.dataset.wcPreviewStage=String(index);
      control.setAttribute('aria-pressed',String(stage===index));
      if(!locked) control.title=baseLook(species,index).label;
      parent.append(control);
    }
  }

  // Shop only. A 3:2 dragon and its padded square costume share the same
  // visible height. Each entry reserves the widest idle silhouette for that
  // form across both collections. Wider replacement poses still fit.
  const previewRatios = {
    cat:[1,1,1], otter:[1,1,1.02], wolf:[1,1,1.31], griffin:[1,1.05,1.10],
    dragon:[1,1.45,1.49,1.50], phoenix:[1,1.48,1.49,1.50],
    leviathan:[1,1.29,1.08,1.10,1.05], behemoth:[1.05,1.24,1.50,1.50,1.54]
  };
  const previewBounds = new Map();
  function fitPreview(image, look) {
    const scene = image.parentElement;
    if (!scene || !image.naturalWidth || image.dataset.storyFrame) return;
    const src = image.currentSrc;
    let bounds = previewBounds.get(src);
    if (!bounds) {
      // Measure alpha in a small scratch canvas. Never request another form.
      const canvas = document.createElement('canvas');
      const size = canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      let pixels;
      try {
        ctx.drawImage(image,0,0,size,size);
        pixels = ctx.getImageData(0,0,size,size).data;
      } catch { return; } // Retain the ordinary contained-image fallback.
      let left=size, right=0, top=size, bottom=0;
      for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
        if (pixels[4*(y*size+x)+3] < 40) continue;
        left=Math.min(left,x); right=Math.max(right,x+1);
        top=Math.min(top,y); bottom=Math.max(bottom,y+1);
      }
      if (bottom<=top) return;
      bounds = {x:(left+right)/(2*size), y:bottom/size, height:(bottom-top)/size,
        ratio:image.naturalWidth*(right-left)/(image.naturalHeight*(bottom-top))};
      if (!src.startsWith('blob:')) previewBounds.set(src,bounds);
    }
    const placement = look.backdrop?.placement;
    const ground = placement?.petBaselineY ?? (parseFloat(scene.style.getPropertyValue('--wc-origin'))/100 + .05);
    if (!Number.isFinite(ground)) return;
    const width = placement?.petMaxWidth ?? .90;
    const height = Math.min(ground-.065,placement?.petMaxHeight ?? .72);
    const ratio = Math.max(bounds.ratio,previewRatios[look.species][look.stage-1]);
    const unit = 100/bounds.height;
    scene.classList.add('wc-measured-preview');
    image.style.setProperty('--preview-height','min('+height*unit+'cqh,'+width*unit/ratio+'cqw)');
    image.style.setProperty('--preview-ground',ground*100+'%');
    image.style.setProperty('--preview-center',(placement?.petCenterX ?? .5)*100+'%');
    image.style.setProperty('--preview-offset',(-bounds.x*100)+'% '+(-bounds.y*100)+'%');
  }

  function wardrobePreview(scene, status) {
    let session;
    let timer;

    function dispose() {
      clearTimeout(timer);
      scene.classList.remove('wc-measured-preview');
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
      const source = costumeFrame(set,look.species,look.stage,pose);
      const work = (async () => {
        const art=window.wcStory?.fromSource(source||state.initial);
        const alternate=art&&window.wcStory.resolve(look.species,look.stage,set?.id||'',pose);
        if(alternate && await window.wcStory.warm(alternate[0]))return state.initial;
        const url = source ? './' + source
          : set ? '' : await window.WheelChildPoseArt?.frame(look.species, look.stage, pose);
        if (source) {
          const image = new Image();
          image.src = url;
          await image.decode();
        }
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
      window.wcStory?.render(state.image,state.initial,'idle');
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
          window.wcStory?.render(state.image,state.initial,pose);
        }
        timer = setTimeout(() => idle(state), pose === 'blink' ? 150 : window.WheelChildPoseArt?.duration[pose] || 1500);
      } catch {
        if (session === state && state.action === version) idle(state);
      }
    }

    function show(look, set, aura, shopPreview) {
      dispose();
      const image = element('img');
      image.alt = set ? set.displayName + ' on ' + look.label : look.label;
      const costume = costumeFrame(set,look.species,look.stage,'idle');
      const initial = costume ? './' + costume : !set && look.original;
      if (!initial) {
        scene.replaceChildren(element('p', 'Companion art unavailable.'));
        return;
      }
      window.wcStory?.backdrop(scene,look.backdrop);
      scene.dataset.wcPreviewSpecies = look.species;
      scene.dataset.wcPreviewStage = String(look.stage);
      scene.style.removeProperty('background-position');
      scene.style.removeProperty('background-image');
      if (look.backdrop) {
        delete scene.dataset.ground;
        window.wcCompanionTone(scene, look.species, look.stage);
        const p = look.backdrop.placement;
        scene.style.backgroundImage = window.wcRewardBackground(look.backdrop);
        scene.style.backgroundPosition = p.backgroundPosition;
        Object.assign(image.style, {
          position:'absolute', left:p.petCenterX * 100 + '%', bottom:(1 - p.petBaselineY) * 100 + '%',
          width:p.petMaxWidth * 100 + '%', height:p.petMaxHeight * 100 + '%',
          translate:'-50% 0', objectPosition:'center bottom'
        });
      } else window.wcDefaultScene(scene, look.species, look.stage);
      if (shopPreview) image.addEventListener('load',()=>fitPreview(image,look));
      scene.replaceChildren(image);
      image.addEventListener('error', () => {
        if (session?.image !== image) return;
        dispose();
        scene.replaceChildren(element('p','This form’s preview art is unavailable.'));
      });
      const removeAura = aura ? window.WheelChildAuras.mount(scene,aura,()=>({image,source:initial})) : undefined;
      session = {look, set, initial, image, removeAura, action: 0, frames: new Set(), requests: new Map()};
      status.textContent = set ? 'Locked costume preview. No changes will be saved.' : look.label;
      idle(session);
    }

    motion.addEventListener('change', () => { if (session) { session.action++; idle(session); } });
    function showHeader(banner) {
      dispose();
      const title = element('div', '', 'wc-banner-preview');
      if (banner) {
        const art = element('img');
        art.src = './' + banner.image;
        art.alt = '';
        title.append(art);
        title.style.setProperty('--wc-banner-text',banner.textColor || '#f2d6a2');
      }
      title.append(element('span',$('activeBuddyGroupName').textContent.trim(),'wc-banner-preview-name'));
      delete scene.dataset.ground;
      delete scene.dataset.wcToned;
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
    const stageBar = element('div','','wc-shop-stage-controls');
    $('wcShopSpeciesRow').after(stageBar);
    const editorStages = element('div','','wc-shop-stage-controls');
    $('wcWardrobePreview').before(editorStages);
    const options = editor.querySelector('.wc-wardrobe-options');
    const equipActions = element('div','','wc-wardrobe-equip-actions');
    editor.querySelector('.wc-wardrobe-actions').after(equipActions);
    const original = new Map();
    let sets, backdrops = [], auras = [], banners = [], icons = [], emotes, pending, category = 'Costumes', look, selectedStage, knownForms = new Map();
    let scope, unsubscribe, equipped = '', selectedBackdrop = '', selectedAura = '', selectedBanner = '', account, balance = null, busy = false;
    let shopReturnFocus, shopReturnScroll, discoveryTicket, currentEditor;
    let discoveredBy, seenShared = new Map();
    const wallet = () => window.wcWardrobeStore;
    function refreshDiscovery(current) {
      const uid = window.wcAccountActions?.getUser?.()?.uid;
      if (discoveredBy !== uid) {
        seenShared = new Map();
        discoveredBy = uid;
      }
      const ticket = discoveryTicket = {};
      const evidence = discover(current,uid);
      knownForms = evidence;
      if (!window.wcWardrobeAccountReady?.(uid)) return;
      if (document.body.dataset.wcSolo === 'false') {
        seenShared.set(current.species,Math.max(seenShared.get(current.species)||1,current.stage));
      }
      for (const [species,stage] of seenShared) evidence.set(species,Math.max(stage,evidence.get(species)||1));
      const owned = window.wc234OwnAdventures?.()?.buddy || [];
      Promise.allSettled(owned.filter(p=>Object.hasOwn(speciesNames,p.species)).map(async p=>[
        p.species,1 + await window.wcBuddyOwnedVisibleStage(p)
      ])).then(entries=>{
        if (ticket !== discoveryTicket || !window.wcWardrobeAccountReady?.(uid)) return;
        let changed = false;
        const previousMax = evidence.get(filter.value) || 1;
        for (const entry of entries) {
          if (entry.status !== 'fulfilled') continue;
          const [species,stage] = entry.value;
          if (Number.isInteger(stage) && stage <= stageCounts[species] && stage > (evidence.get(species)||1)){
            evidence.set(species,stage);
            changed = true;
          }
        }
        if (changed && !shop.hidden) {
          if (filter.value !== current.species && selectedStage === previousMax) selectedStage = evidence.get(filter.value)||1;
          render();
        }
      });
    }
    function joinedBrowse() {
      const group = window.wc247gHubGroup;
      const hub = window.wc289JoinedCareView;
      return !!(group && document.body.dataset.wcScreen === 'game'
        && hub?.ready(group,hub.uid()));
    }

    function syncJoinedShop() {
      const joined = !!window.wc247gHubGroup;
      const allowed = joined && joinedBrowse();
      document.body.toggleAttribute('data-wc-joined-shop-ready',allowed);
      document.body.toggleAttribute('data-wc-joined-wardrobe-ready',allowed
        && canManageCosmetics(wallet()?.currentScope()) && wallet()?.protectedActive());
      if (allowed) {
        if ($('wc179TokenLabel').textContent !== 'Shared Pages') $('wc179TokenLabel').textContent = 'Shared Pages';
        if ($('wcHubTokenUnit').textContent !== 'Pages') $('wcHubTokenUnit').textContent = 'Pages';
      } else {
        if (joined) {
          if (editor.open) editor.close();
          closeShop();
        }
      }
      if (!shop.hidden && joined && allowed) {
        $('wc180ShopLabel').textContent = 'Shared Pages';
        $('wcShopTokens').textContent = String(window.wcWardrobeVisibleBalance() ?? $('tokensText').textContent.trim());
      }
    }

    // Saved cards use only data already delivered to this account's Hub.
    // Discard it on sign-out. Never start wallet subscriptions from the menu.
    const seenBalances = new Map(), seenLooks = new Map();
    const walletKey = x => JSON.stringify([x.uid,x.group || '',x.group ? '' : x.adventure]);
    const lookKey = x => JSON.stringify([walletKey(x),x.creature]);
    window.addEventListener('wc229-avatar-clear', () => {seenBalances.clear(); seenLooks.clear();});
    window.wcSavedWardrobe = (key,stage) => {
      if (!key.uid || key.uid !== window.wcAccountActions?.getUser?.()?.uid) return;
      const look = seenLooks.get(lookKey(key));
      return {
        balance: seenBalances.get(walletKey(key)),
        model: sets?.find(x=>x.species===key.species && x.id===look?.costume)?.stages[stage]?.idle,
        backdrop: backdrops.find(x=>x.species===key.species && x.id===look?.backdrop)
      };
    };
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
    const scopeKey=item=>item&&[item.uid,item.id,item.adventure,item.creature,item.host,item.manageCosmetics].join('/');
    window.wcWardrobeVisibleBalance=()=>scopeKey(scope)===scopeKey(wallet()?.currentScope())?balance:null;
    const shopRoute = () => JSON.stringify([
      window.wcAccountActions?.getUser?.()?.uid,
      window.wc247gHubGroup?.id || localStorage.getItem('wheel-child-active-companion-v01'),
      document.body.dataset.wcScreen
    ]);
    let openedRoute;
    function bindScope(force = false) {
      const next=wallet()?.currentScope();
      if (force !== true && scopeKey(next) === scopeKey(scope)) return;
      const sameRoute = !shop.hidden && openedRoute === shopRoute();
      const permissionChanged = !!scope && !!next && canManageCosmetics(scope) !== canManageCosmetics(next);
      if (!shop.hidden && !sameRoute) closeShop();
      unsubscribe?.();
      scope = next;
      account = undefined;
      balance = null;
      showOutfit({costume:'',backdrop:'',aura:'',banner:''});
      if (editor.open && (permissionChanged || !sameRoute)) editor.close();
      const watching = scope;
      if (watching) unsubscribe = wallet().watch(watching, value => {
        if (scope !== watching) return;
        if ('costume' in value) seenLooks.set(lookKey(watching),value);
        showOutfit(value);
      }, amount => {
        if (scope !== watching) return;
        seenBalances.set(walletKey(watching),amount);
        balance = amount;
        if (amount !== null) $('tokensText').textContent = String(amount);
        if (account && amount !== null) account.balance = amount;
        if (!shop.hidden) render(false);
      });
      if (sameRoute) {
        render(false);
        if (scope) getAccount().then(()=>{ if (!shop.hidden) render(false); }).catch(()=>{});
      }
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
      if (active.group && active.host) await wallet().settle(active).catch(() => {});
      const state = await wallet().load(active);
      if (scope !== active) return;
      account = state;
      if (balance !== null) account.balance = balance;
      return state;
    }
    const canManageCosmetics = active => !!(active?.host || active?.manageCosmetics);
    const buyReady = () => wallet()?.protectedActive() && !!account?.open && canManageCosmetics(scope)
      && scopeKey(scope) === scopeKey(wallet().currentScope());
    async function purchase(set) {
      if (busy || !buyReady()) return;
      const active = scope;
      busy = true;
      render();
      try {
        const bought = await wallet().buy(active, set.id, set.priceTokens);
        if (bought?.legacy) throw Error('This adventure is awaiting wallet reconciliation.');
        if (active.group && bought?.owned && scope === active)
          window.wcBuddyNewsStore?.cosmetic(active.group,active.uid,set.id).catch(()=>{});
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
      if (window.wc247gHubGroup && !joinedBrowse()) return;
      if (!previewLook || editor.open) return;
      const session = currentEditor = {opened:document.activeElement};
      const browsing = Boolean(initial) || initialType !== 'costume';
      const defaultLabel = {aura:'No Aura',banner:'Default Header',backdrop:'Default Backdrop',defaultCostume:'Default Look'}[initialType];
      const typeToDraw = initialType === 'defaultCostume' ? 'costume' : initialType;
      $('companionEditTitle').textContent = browsing ? initial?.displayName || defaultLabel : 'Customize';
      for (const section of editor.querySelectorAll('section')) section.hidden = browsing;
      const active = scope;
      const alive = () => currentEditor === session && editor.open && scope === active;
      const owner = window.wcAccountActions?.getUser?.()?.uid;
      const discoveries = shop.hidden ? discover(activeLook() || previewLook, owner) : knownForms;
      const unlocked = discoveries.get(previewLook.species) || 1;
      let stage = Math.min(previewLook.stage,unlocked);
      let selection, rendered;
      options.replaceChildren();
      equipActions.replaceChildren();
      editor.showModal();
      const draw = (set, type = 'costume') => {
        if (!alive()) return;
        selection = {set,type};
        const live = activeLook();
        const sameSpecies = previewLook.species === live?.species;
        const backdrop = type === 'backdrop' ? set : sameSpecies ? backdrops.find(item => item.id === selectedBackdrop) : null;
        const costume = type === 'costume' ? set : sameSpecies ? sets?.find(item => item.id === equipped) : null;
        const scene = baseLook(previewLook.species,stage,backdrop);
        const aura = type === 'aura' ? set : sameSpecies && window.WheelChildAura();
        const isBanner = type === 'banner';
        if (!rendered || rendered.set !== set || rendered.stage !== stage || rendered.type !== type
          || rendered.costume !== costume || rendered.backdrop !== backdrop || rendered.aura !== aura) {
          rendered = {set,stage,type,costume,backdrop,aura};
          editor.classList.toggle('wc-shop-banner-dialog',isBanner);
          editorStages.hidden = isBanner || (browsing && type !== 'costume');
          editor.querySelector('.wc-wardrobe-actions').hidden = isBanner;
          if (isBanner) preview.showHeader(set);
          else {
            if (!editorStages.hidden) stageControls(editorStages,previewLook.species,stage,unlocked,next=>{stage=next;draw(set,type);editorStages.querySelector('[data-wc-preview-stage="'+next+'"]')?.focus();});
            preview.show(scene,costume,aura,browsing);
          }
        }
        const id = set?.id || '';
        const current = {costume:equipped,backdrop:selectedBackdrop,aura:selectedAura,banner:selectedBanner}[type];
        const owned = !id || account?.owned.has(id);
        $('wcWardrobeStatus').textContent = id === current && sameSpecies ? 'Equipped' : owned ? canManageCosmetics(active) ? 'Available to equip' : 'Owned' : 'Locked preview';
        equipActions.replaceChildren();
        if (owned && id !== current && canManageCosmetics(active) && sameSpecies && account?.balance != null) {
          const save = button('Equip', async () => {
            const currentLook = activeLook();
            if (!alive() || !canManageCosmetics(active) || currentLook?.species !== previewLook.species
              || scopeKey(active) !== scopeKey(wallet()?.currentScope())) return;
            save.disabled = true;
            try {
              const result = await wallet().equip(active,type,id,currentLook.species);
              if (result?.legacy) throw Error('This adventure is awaiting wardrobe reconciliation.');
              if (alive()) {
                showOutfit({[type]:id});
                draw(set,type);
              }
            } catch (error) {
              if (alive()) announce(error);
            } finally { save.disabled = false; }
          });
          save.dataset.wcEquip = '';
          equipActions.append(save);
        }
      };
      const build = () => {
        if (!alive()) return;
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
        if (selection?.set || selection?.set === null && !browsing) draw(selection.set,selection.type);
        else draw(initialType !== 'costume' ? initial : initial || sets?.find(set => set.id === equipped),typeToDraw);
      };
      build();
      Promise.all([load(), getAccount()]).then(build).catch(error=>{if(alive())announce(error);});
    }

    function addCard(name, src, detail, statusText, action, sale, price = 300, appearance = null) {
      const card = element('article', '', 'wc-shop-item');
      const art = element('div', '', 'wc-shop-art');
      if (appearance?.banner && category === 'Banners') card.classList.add('wc-shop-banner-item');
      if (appearance?.background) {
        if (appearance.backdrop) {
          window.wcStory?.backdrop(art,appearance.backdrop);
          art.style.backgroundImage = window.wcRewardBackground(appearance.backdrop);
          art.style.backgroundPosition = appearance.position;
          window.wcCompanionTone(art,appearance.species,appearance.stage);
        } else {
          window.wcDefaultScene(art,appearance.species,appearance.stage);
        }
        art.classList.add('wc-shop-scene-art');
        if(!src)window.wcStory?.landscape(art,appearance.species,appearance.stage);
      }
      if (src) {
        const image = element('img');
        if (appearance?.fallback) image.addEventListener('error', () => { image.src = appearance.fallback; }, {once:true});
        if (category === 'Costumes') image.addEventListener('load',()=>fitPreview(image,appearance));
        image.src = src;
        image.alt = name;
        art.append(image);
      }
      const body = element('div', '', 'wc-shop-item-body');
      body.append(element('h3', name), element('p', detail), element('p', statusText, 'wc-shop-eligibility'));
      if (action) body.append(button('Preview', action));
      if (sale) {
        const buy = button('Buy for '+price+' Pages', sale);
        buy.disabled = busy || account.balance < price;
        body.append(buy);
      }
      card.append(art, body);
      grid.append(card);
    }

    const buddyPreview=()=>document.body.dataset.wcScreen==='game' && document.body.dataset.wcSolo==='false'
      && !!window.wc247bActiveBuddy?.()?.id;
    function render(updateStatus = true) {
      const speciesPanel = ['Costumes','Backdrops'].includes(category);
      $('wcShopSpeciesRow').hidden = !speciesPanel;
      stageBar.hidden = category !== 'Costumes';
      grid.classList.toggle('wc-shop-backdrops',category === 'Backdrops');
      grid.classList.toggle('wc-shop-banner-grid',category === 'Banners');
      const previewSpecies = filter.value;
      const maxStage = knownForms.get(previewSpecies) || 1;
      const isCurrentSpecies = previewSpecies === look?.species;
      const stage = category === 'Backdrops'
        ? Math.min(isCurrentSpecies ? look.stage : maxStage,maxStage)
        : Math.min(selectedStage || 1,maxStage);
      const setting = isCurrentSpecies ? backdrops.find(item=>item.id===selectedBackdrop && item.species===previewSpecies) : null;
      const companion = baseLook(previewSpecies,stage,setting);
      if (!stageBar.hidden) stageControls(stageBar,previewSpecies,stage,maxStage,index=>{
        selectedStage=index;
        render();
        stageBar.querySelector('[data-wc-preview-stage="'+index+'"]')?.focus();
      });
      menu.querySelectorAll('button').forEach((entry, i) => {
        entry.hidden = categories[i] === 'Shared Chapter' && !buddyPreview();
        entry.setAttribute('aria-pressed', String(category === categories[i]));
      });
      grid.replaceChildren();
      $('wcShopTokens').textContent = account?.balance ?? $('tokensText').textContent.trim();
      const available = item => buyReady() && !account.owned.has(item.id)
        && (!item.buddyExclusive || !!scope.group);
      if (category === 'Shared Chapter') {
        result.textContent = buyReady() ? '' : 'Shared Chapter purchases are currently unavailable.';
        if (buddyPreview()) window.WheelChildSharedChapter.catalog.then(items => {
          if (category !== 'Shared Chapter' || !buddyPreview() || shop.hidden) return;
          grid.replaceChildren();
          for (const item of items) {
            const preview = item.type === 'emote' ? () => window.WheelChildEmotes.preview(item)
              : item.type === 'icon' ? null : () => openEditor(item,activeLook(),item.type);
            const equipped = item.id === selectedAura || item.id === selectedBanner
              || item.id === window.WheelChildIconSelection?.()?.group;
            addCard(item.name, './' + item.image, item.priceTokens + ' shared Pages',
              equipped ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : 'Locked',
              preview, available(item) ? () => purchase(item) : null,item.priceTokens,{banner:item.type==='banner'});
          }
        });
        return;
      }
      if (category === 'Backdrops') {
        if (updateStatus) result.textContent = backdrops.length ? '' : 'Loading backdrops…';
        addCard('Default Backdrop',null,'Free',isCurrentSpecies && !selectedBackdrop ? 'Equipped' : 'Always available',
          () => openEditor(null,companion,'backdrop'),null,200,baseLook(previewSpecies,stage));
        for (const item of backdrops.filter(entry => entry.species === previewSpecies)) {
          addCard(item.name,'./'+(item.imageOverride || item.image),'Fantasy backdrop',
            selectedBackdrop === item.id && isCurrentSpecies ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : '200 Pages · Locked',
            () => openEditor(item,companion,'backdrop'),
            available(item) && selectedBackdrop !== item.id ? () => purchase(item) : null,200,{fallback:item.imageOverride && './'+item.image});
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
              : equippedIcons?.group === item.id ? 'Equipped in Buddy Read' : account?.owned.has(item.id) ? 'Owned' : '75 Pages · Locked';
            addCard(item.name,'./'+item.image,'Fantasy icon',status,
              null,available(item) ? () => purchase(item) : null,75);
          }
        }
        return;
      }
      if (category === 'Banners') {
        if (updateStatus) result.textContent = banners.length ? '' : 'Banner catalog unavailable.';
        addCard('Default Header',null,'Free',selectedBanner ? 'Always available' : 'Equipped',
          () => openEditor(null,activeLook(),'banner'),null,150,{banner:true});
        for (const item of banners.filter(entry=>!entry.buddyExclusive||account?.owned.has(entry.id)||selectedBanner===entry.id)) {
          addCard(item.displayName,'./'+item.image,'Adventure banner',
            selectedBanner === item.id ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : '150 Pages · Locked',
            () => openEditor(item,activeLook(),'banner'),
            available(item) ? () => purchase(item) : null,150,{banner:true});
        }
        return;
      }
      if (category === 'Auras') {
        if (updateStatus) result.textContent = auras.length ? '' : 'Aura catalog unavailable.';
        addCard('No Aura',null,'Free',selectedAura ? 'Always available' : 'Equipped',
          () => openEditor(null,activeLook(),'aura'));
        for (const item of auras.filter(entry=>!entry.buddyExclusive||account?.owned.has(entry.id)||selectedAura===entry.id)) {
          addCard(item.displayName,'./'+item.texture,'Fantasy aura',
            selectedAura === item.id ? 'Equipped' : account?.owned.has(item.id) ? 'Owned' : '150 Pages · Locked',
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
              account?.owned.has(item.id) ? 'Owned' : item.priceTokens + ' Pages · Locked',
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
      addCard('Default Look',companion.original,'Free · '+companion.label,
        isCurrentSpecies && !equipped ? 'Equipped' : 'Always available',
        () => openEditor(null,companion,'defaultCostume'),null,300,companion);
      for (const set of (sets || []).filter(item => item.species === previewSpecies)) {
        const frame = costumeFrame(set,previewSpecies,stage,'idle');
        if (!frame) continue;
        addCard(set.displayName,'./'+frame,set.collection+' · '+companion.label,
          set.id === equipped && isCurrentSpecies ? 'Equipped' : account?.owned.has(set.id) ? 'Owned' : set.priceTokens+' Pages · Locked',
          () => openEditor(set,companion),
          available(set) && set.id !== equipped ? () => purchase(set) : null,300,companion);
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
    filter.addEventListener('change', () => {
      selectedStage = filter.value === look?.species ? look.stage : knownForms.get(filter.value) || 1;
      render();
    });
    actions.forEach(action => editor.querySelector('.wc-wardrobe-actions').append(
      button('Preview ' + action[0].toUpperCase() + action.slice(1), () => preview.react(action))));
    function finishEditor() {
      if (editor.open) return;
      const closed = currentEditor;
      currentEditor = undefined;
      preview.dispose();
      closed?.opened?.focus();
    }
    $('companionEditClose').addEventListener('click',event=>{
      event.preventDefault();
      editor.close();
      finishEditor();
    });
    editor.addEventListener('close',finishEditor);
    customize.addEventListener('click', () => { bindScope(); openEditor(); });
    back.addEventListener('click', () => {
      closeShop();
      if (shopReturnFocus?.id === 'wcCompanionEmotes') {
        window.scrollTo({top:shopReturnScroll,behavior:'instant'});
        document.dispatchEvent(new Event('wc:emote-shop-return'));
      } else shopReturnFocus?.focus();
    });
    function openShop(emotesShortcut = false) {
      if (!shop.hidden || window.wc247gHubGroup && !joinedBrowse()) return;
      bindScope();
      if (emotesShortcut && !scope) return;
      look = activeLook();
      if (!look) {
        $('message').textContent = 'Companion art is still loading.';
        return;
      }
      refreshDiscovery(look);
      selectedStage = look.stage;
      shopReturnFocus = emotesShortcut ? $('wcCompanionEmotes') : open;
      shopReturnScroll = window.scrollY;
      openedRoute = shopRoute();
      original.clear();
      for (const node of shell.children) {
        if (node === shop) continue;
        original.set(node, node.hidden);
        node.hidden = true;
      }
      $('wcShopTokens').textContent = $('tokensText').textContent.trim();
      $('wc180ShopLabel').textContent = document.body.dataset.wcSolo === 'true' ? 'Solo Pages' : 'Shared Pages';
      filter.value = look.species;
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
    const lookObserver = new MutationObserver(() => {
      if (shop.hidden) return;
      const next = activeLook();
      if (!next || next.species === look.species && next.stage === look.stage) return;
      if (editor.open) editor.close();
      if (filter.value === look.species) {
        filter.value = next.species;
        selectedStage = next.stage;
      }
      look = next;
      refreshDiscovery(look);
      render();
    });
    lookObserver.observe($('speciesDisplay'),{childList:true,subtree:true,characterData:true});
    lookObserver.observe($('petPlaceholder'),{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
    document.addEventListener('wc:pose-catalog-ready', bindScope);
    document.addEventListener('wc:wardrobe-roster', () => { bindScope(); syncJoinedShop(); });
    const joinedBalanceObserver = new MutationObserver(syncJoinedShop);
    for (const id of ['wc179TokenLabel','tokensText']) {
      joinedBalanceObserver.observe($(id),{childList:true,characterData:true,subtree:true});
    }
    document.addEventListener('wc:wardrobe-icons', () => { if (!shop.hidden && category==='Icons') render(false); });
    document.addEventListener('wc:open-emotes', () => openShop(true));
    window.addEventListener('wheelchild:account-hydrated', bindScope);
    window.addEventListener('wc229-avatar-clear', () => {
      discoveryTicket = undefined;
      discoveredBy = undefined;
      seenShared.clear();
      knownForms.clear();
      if (editor.open) editor.close();
      closeShop();
      bindScope();
    });
    document.addEventListener('wc:wardrobe-ready', () => {
      bindScope(true);
      syncJoinedShop();
    });
    window.addEventListener('wheelchild:creature-changed', bindScope);
    load().then(() => document.dispatchEvent(new Event('wc:wardrobe-outfit'))).catch(() => {});
    new MutationObserver(() => {
      bindScope();
      syncJoinedShop();
      if (document.body.dataset.wcScreen === 'game') return;
      if (editor.open) editor.close();
      closeShop();
    }).observe(document.body, {attributeFilter: ['data-wc-screen','data-wc-joined-hub','data-wc-wardrobe-creature','data-wc-species']});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
