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
    window.wcStory?.backdrop(stage,backdrop);
    effect.replaceChildren();
    art.hidden = !backdrop;
    if (!backdrop) {
      delete stage.dataset.wcFantasyBackdrop;
      art.style.backgroundImage = '';
      return;
    }
    stage.dataset.wcFantasyBackdrop = backdrop.id;
    const p = backdrop.placement;
    art.style.backgroundImage = window.wcRewardBackground(backdrop);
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
  const groupName = document.getElementById('activeBuddyGroupName');
  if (!groupName || !catalog) return;
  const addButton = (label, action) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'small-btn';
    node.textContent = label;
    node.addEventListener('click', action);
    return node;
  };

  window.wcWardrobeGroupIconControl = group => {
    const uid = account()?.uid;
    if (!uid || !shop()?.protectedActive() || !group.memberIds?.includes(uid)
      || (group.hostId !== uid && group.adminPermissions?.[uid]?.cosmetics !== true)) return null;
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
  let profileId = '', groupId = '', personal = '', personalPath = '', candidate = '', groupProduct = '', stopProfile, stopGroup, open;
  let portraitRequest;
  window.WheelChildIconSelection = () => ({personal,group:groupProduct});

  async function path(id) {
    if (id === free.id) return './' + free.image;
    const product = (await catalog).find(item => item.id === id);
    return product && './' + product.image;
  }

  function calfDiscovered(uid) {
    return shop().discoveredCalf(uid,window.wcWardrobeAvatarGroups?.(uid)||[]).catch(()=>false);
  }

  function setPersonal(chosen,src) {
    if(personal===chosen&&personalPath===src)return;
    personal=chosen;
    personalPath=src;
    document.dispatchEvent(new Event('wc:wardrobe-icons'));
    document.dispatchEvent(new Event('wc:wardrobe-avatar'));
  }

  async function resolvePersonal() {
    const uid=profileId, value=candidate;
    const request=portraitRequest={};
    const valid=()=>portraitRequest===request&&uid===profileId&&uid===account()?.uid;
    const owned=!!uid&&!!value&&(value===free.id
      ? await calfDiscovered(uid)
      : (await shop().icons(uid).catch(()=>new Set())).has(value));
    const src=owned?await path(value).catch(()=>null):'';
    if(valid())setPersonal(src?value:'',src||'');
  }

  window.wcOwnedProfilePortrait=uid=>uid===profileId&&uid===account()?.uid
    ? {id:personal,src:personalPath}:null;
  window.wcOwnedProfileIconChoices=async uid=>{
    if(uid!==account()?.uid||!shop()?.protectedActive())return [];
    const [items,owned,calf]=await Promise.all([catalog,shop().icons(uid),calfDiscovered(uid)]);
    if(uid!==account()?.uid)return [];
    return [...(calf?[free]:[]),...items.filter(item=>owned.has(item.id))];
  };
  window.wcSelectOwnedProfileIcon=async (uid,id)=>{
    const choices=await window.wcOwnedProfileIconChoices(uid);
    if(uid!==account()?.uid||!choices.some(item=>item.id===id))throw Error('This icon is unavailable.');
    await shop().selectIcon(uid,'',id);
  };

  async function restoreClassicPortrait(uid) {
    const avatar=await window.wc226AvatarRead(uid).catch(()=>null);
    const reader=account();
    if(avatar===null||profileId!==uid||reader?.uid!==uid||candidate)return;
    window.dispatchEvent(new CustomEvent('wc229-avatar-ready',{
      detail:{uid,username:reader.username,avatar}
    }));
  }

  function configure() {
    const uid = account()?.uid || '';
    const scope = shop()?.currentScope();
    const group = scope?.group || '';
    if (profileId !== uid) {
      stopProfile?.();profileId=uid;candidate='';
      portraitRequest=undefined;
      setPersonal('','');
      open?.close();
      if (uid&&shop()) stopProfile=shop().watchIcon(uid,'',value=>{
        if(uid!==account()?.uid||uid!==profileId)return;
        const changedToClassic=!!candidate&&!value;
        candidate=value;
        if(!value){
          portraitRequest=undefined;
          if(changedToClassic)restoreClassicPortrait(uid);
          setPersonal('','');
        }else resolvePersonal();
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
      for (const item of [...items.filter(entry=>owned.has(entry.id))]) {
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
  window.addEventListener('wc229-avatar-ready', configure);
  document.addEventListener('wc:wardrobe-unlock',()=>{if(candidate===free.id)resolvePersonal();});
  document.addEventListener('wc:wardrobe-roster',()=>{if(candidate===free.id)resolvePersonal();});
  document.addEventListener('wc:wardrobe-ready',configure);
  document.addEventListener('wc:wardrobe-scope', configure);
})();
