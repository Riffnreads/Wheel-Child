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
  let profileId = '', groupId = '', personal = '', personalPath = '', candidate = '', groupProduct = '', stopProfile, stopGroup, open, refreshGroupChoices;
  let groupSelection, groupWatch;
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
    if (open?.dataset.wcGroupIcon && (!group || (!scope.host && !scope.manageCosmetics))) open.close();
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
    if (groupId !== group || (group && groupWatch?.uid !== uid)) {
      stopGroup?.();groupId = group;groupProduct = '';groupImage.hidden = true;
      groupSelection = undefined;
      const watch = groupWatch = {uid};
      if (open?.dataset.wcGroupIcon) open.close();
      if (group) stopGroup = shop().watchIcon(uid,group,async (value, confirmed) => {
        if (groupWatch !== watch || groupId !== group || profileId !== uid) return;
        groupSelection = confirmed ? value : undefined;
        refreshGroupChoices?.();
        const src = await path(value);
        if (groupWatch !== watch || groupId !== group || profileId !== uid) return;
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
    const valid = () => {
      const scope = shop()?.currentScope();
      return uid === account()?.uid && (!group || (scope?.group === group && (scope.host || scope.manageCosmetics)));
    };
    if (!valid()) return;
    const dialog = document.createElement('dialog');
    open = dialog;
    dialog.className = 'wc-shop-icon-dialog';
    const title = document.createElement('h3');
    title.textContent = group ? 'Buddy Read emblem' : 'Choose a profile icon';
    dialog.setAttribute('aria-label',title.textContent);
    const description = document.createElement('p');
    if (group) {
      dialog.dataset.wcGroupIcon = group;
      description.className = 'wc-group-icon-description';
      description.textContent = 'This emblem represents your shared Buddy Read. It is separate from your personal profile icon.';
    }
    const feedback = document.createElement('p');
    feedback.setAttribute('role','status');
    feedback.textContent = 'Loading icons…';
    const choices = document.createElement('div');
    choices.className = 'wc226-grid';
    const close = addButton('Close', () => dialog.close());
    dialog.append(title);
    if (group) dialog.append(description);
    dialog.append(feedback,choices,close);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      if (open === dialog) {open = undefined;refreshGroupChoices = undefined;}
      dialog.remove();
    }, {once:true});
    dialog.showModal();
    let busy = false;
    const apply = async id => {
      if (!valid() || !dialog.open || busy) return;
      busy = true;
      choices.inert = true;
      try {await shop().selectIcon(uid,group,id);dialog.close();}
      catch(error) {
        if(!dialog.open || !valid()) return;
        busy = false;choices.inert = false;feedback.textContent = error.message;
      }
    };
    try {
      const [items, owned] = await Promise.all([catalog,shop().icons(uid)]);
      if (!dialog.open || !valid()) return;
      const available = items.filter(entry=>owned.has(entry.id));
      const renderChoices = () => {
        if (!dialog.open || !valid() || busy) return;
        const selected = group && groupId === group ? groupSelection : undefined;
        feedback.textContent = group ? [
          selected === undefined ? 'Unable to confirm the current emblem.' : '',
          !available.length ? 'No alternate emblems available. You can use the default.' :
            selected && !available.some(item=>item.id===selected) ? 'The current emblem is not among your owned choices.' : ''
        ].filter(Boolean).join(' ') : '';
        choices.replaceChildren();
        const option = (id, label) => {
          const active = !!group && selected === id;
          const entry = addButton(label + (active ? ' · In use' : ''), () => apply(id));
          if (group) {
            entry.setAttribute('aria-pressed', String(active));
            entry.disabled = active;
          }
          return entry;
        };
        choices.append(option('',group ? 'Default (no custom emblem)' : 'Default'));
        for (const item of available) {
          const entry = option(item.id,item.name);
          const image = new Image();
          image.src = './' + item.image;
          image.alt = '';
          entry.prepend(image);
          choices.append(entry);
        }
      };
      if (group) refreshGroupChoices = renderChoices;
      renderChoices();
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
