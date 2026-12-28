(() => {
  'use strict';

  const stage = document.querySelector('[data-panel="home"] .stage');
  if (!stage) return;
  const art = document.createElement('div');
  art.className = 'wc-fantasy-scene';
  art.setAttribute('aria-hidden', 'true');
  stage.prepend(art);
  const effect = document.createElement('div');
  effect.className = 'wc-fantasy-effects';
  art.append(effect);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let backdrop, visible = false;

  function layout() {
    if (!backdrop) return;
    const {clientWidth: width, clientHeight: height} = stage;
    const ratio = Math.max(width / 1536, height / 1024);
    const sourceWidth = ratio * 1536, sourceHeight = ratio * 1024;
    const [positionX, positionY] = backdrop.placement.backgroundPosition.split(' ').map(value => parseFloat(value) / 100);
    const [x, y, right, bottom] = backdrop.effect.sourceImageRegion;
    Object.assign(effect.style, {
      left: (x * sourceWidth + (width - sourceWidth) * positionX) + 'px',
      top: (y * sourceHeight + (height - sourceHeight) * positionY) + 'px',
      width: ((right - x) * sourceWidth) + 'px',
      height: ((bottom - y) * sourceHeight) + 'px'
    });
  }

  function playing() {
    effect.dataset.running = visible && !document.hidden && !motion.matches ? 'true' : 'false';
  }

  function draw() {
    const selected = document.body.dataset.wcScreen === 'game' && window.WheelChildBackdrop?.();
    if (selected === backdrop) return;
    backdrop = selected;
    effect.replaceChildren();
    art.hidden = !backdrop;
    if (!backdrop) {
      delete stage.dataset.wcFantasyBackdrop;
      art.style.backgroundImage = '';
      return;
    }
    stage.dataset.wcFantasyBackdrop = backdrop.id;
    const {background, placement:p} = window.wcRewardArt(backdrop);
    art.style.backgroundImage = background;
    art.style.backgroundPosition = p.backgroundPosition;
    stage.style.setProperty('--wc-fantasy-x', p.petCenterX * 100 + '%');
    stage.style.setProperty('--wc-fantasy-bottom', (1 - p.petBaselineY) * 100 + '%');
    stage.style.setProperty('--wc-fantasy-w', p.petMaxWidth * 100 + '%');
    stage.style.setProperty('--wc-fantasy-h', p.petMaxHeight * 100 + '%');
    if (backdrop.effect.enabled) {
      effect.dataset.effect = backdrop.effect.id;
      effect.style.color = backdrop.effect.color;
      for (let i = 0; i < Math.min(backdrop.effect.particleBudget, 18); i++) {
        const dot = document.createElement('i');
        dot.style.left = (i * 37 % 91 + 4) + '%';
        dot.style.top = (i * 53 % 86 + 6) + '%';
        dot.style.setProperty('--delay', -i * 1.15 + 's');
        dot.style.setProperty('--duration', 4 + i % 6 + 's');
        dot.style.setProperty('--size', 2 + i % 4 + 'px');
        effect.append(dot);
      }
    }
    layout();
    playing();
  }

  new ResizeObserver(layout).observe(stage);
  new IntersectionObserver(([entry]) => {visible = entry.isIntersecting;playing();}).observe(stage);
  new MutationObserver(draw).observe(document.body, {attributeFilter: ['data-wc-screen','data-wc-species']});
  document.addEventListener('visibilitychange', playing);
  document.addEventListener('wc:wardrobe-outfit', draw);
  motion.addEventListener('change', playing);
  draw();
})();

(() => {
  'use strict';

  const shop = () => window.wcWardrobeStore;
  const account = () => window.wcAccountActions?.getUser?.();
  const catalog = window.WheelChildIcons;
  const profile = document.getElementById('wc225Avatar');
  const groupName = document.getElementById('activeBuddyGroupName');
  if (!profile || !groupName || !catalog) return;
  const addButton = (label, action) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'small-btn';
    node.textContent = label;
    node.addEventListener('click', action);
    return node;
  };

  const profileButton = addButton('Owned Icons', () => picker(''));
  profileButton.hidden = true;
  profile.after(profileButton);
  window.wcWardrobeGroupIconControl = group => {
    if (!shop()?.protectedActive() || group.hostId !== account()?.uid) return null;
    const button = addButton('Group Icon', () => picker(group.id));
    button.id = 'wcWardrobeGroupIcon';
    return button;
  };

  const groupImage = document.createElement('img');
  groupImage.alt = '';
  groupImage.hidden = true;
  groupImage.className = 'wc-fantasy-icon';
  groupName.before(groupImage);
  const free = {id:'behemoth-default',name:'Stoneborn Calf',image:'assets/Icons/behemoth/behemoth-default.png'};
  let profileId = '', groupId = '', personal = '', groupProduct = '', stopProfile, stopGroup, open;
  window.WheelChildIconSelection = () => ({personal,group:groupProduct});

  async function path(id) {
    if (id === free.id) return './' + free.image;
    const product = (await catalog).find(item => item.id === id);
    return product && './' + product.image;
  }

  async function paintProfile() {
    const uid = profileId, chosen = personal;
    if (!uid || uid !== account()?.uid) return;
    const src = await path(chosen);
    if (!src || uid !== account()?.uid || chosen !== personal) return;
    for (const id of ['wc225Avatar','wcMusicToggle','wcHubSettings','wcAdventureSettingsFixed']) {
      const mount = document.getElementById(id);
      if (!mount) continue;
      const image = new Image();
      image.src = src;
      image.alt = '';
      image.className = 'wc-fantasy-icon';
      image.decode().then(() => {
        if (uid === account()?.uid && chosen === personal) mount.replaceChildren(image);
      }).catch(() => {});
    }
  }

  function configure() {
    const uid = account()?.uid || '';
    const scope = shop()?.currentScope();
    const group = scope?.group || '';
    profileButton.hidden = !uid || !shop()?.protectedActive();
    if (profileId !== uid) {
      stopProfile?.();profileId = uid;personal = '';
      open?.close();
      if (uid) stopProfile = shop()?.watchIcon(uid,'',value => {
        if (uid !== account()?.uid) return;
        const previous = personal;
        personal = value;
        document.dispatchEvent(new Event('wc:wardrobe-icons'));
        if (value) paintProfile();
        else if (previous) window.wc226AvatarRead(uid).then(avatar => {
          if (uid === account()?.uid && !personal) {
            const who = account();
            window.dispatchEvent(new CustomEvent('wc229-avatar-ready',{detail:{uid,username:who.username,avatar}}));
            window.wc231Paint?.(profile,avatar,who.username,uid);
          }
        }).catch(() => {});
      });
    }
    if (groupId !== group) {
      stopGroup?.();groupId = group;groupProduct = '';groupImage.hidden = true;
      if (group) stopGroup = shop().watchIcon(uid,group,async value => {
        const src = await path(value);
        if (groupId !== group || profileId !== uid) return;
        groupProduct = src ? value : '';
        groupImage.hidden = !src;
        document.dispatchEvent(new Event('wc:wardrobe-icons'));
        if (src) groupImage.src = src;
      });
    }
  }

  async function picker(group) {
    if (open) return;
    const uid = account()?.uid;
    if (!uid) return;
    const dialog = document.createElement('dialog');
    open = dialog;
    dialog.className = 'wc-shop-icon-dialog';
    const title = document.createElement('h3');
    title.textContent = group ? 'Choose the Buddy Read icon' : 'Choose a profile icon';
    const feedback = document.createElement('p');
    feedback.setAttribute('role','status');
    feedback.textContent = 'Loading icons…';
    const choices = document.createElement('div');
    choices.className = 'wc226-grid';
    const close = addButton('Close', () => dialog.close());
    dialog.append(title,feedback,choices,close);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {open = undefined;dialog.remove();}, {once:true});
    dialog.showModal();
    const apply = async id => {
      if (uid !== account()?.uid) return;
      choices.inert = true;
      try {await shop().selectIcon(uid,group,id);dialog.close();}
      catch(error) {feedback.textContent = error.message;choices.inert = false;}
    };
    try {
      const [items, owned] = await Promise.all([catalog,shop().icons(uid)]);
      if (!dialog.open || uid !== account()?.uid) return;
      feedback.textContent = '';
      choices.append(addButton('Default', () => apply('')));
      for (const item of [...(group ? [] : [free]), ...items.filter(entry=>owned.has(entry.id))]) {
        const entry = addButton(item.name, () => apply(item.id));
        const image = new Image();
        image.src = './' + item.image;
        image.alt = '';
        entry.prepend(image);
        choices.append(entry);
      }
    } catch(error) {feedback.textContent = error.message;}
  }
  window.addEventListener('wheelchild:account-hydrated', configure);
  window.addEventListener('wc229-avatar-clear', configure);
  window.addEventListener('wc229-avatar-ready', () => queueMicrotask(paintProfile));
  document.addEventListener('wc:wardrobe-ready',configure);
  document.addEventListener('wc:wardrobe-scope', configure);
})();
