// Presentation only. The game owns the idle src, evolution and all care effects.
(() => {
  'use strict';
  const holder = document.getElementById('petPlaceholder');
  const label = document.getElementById('speciesDisplay');
  const panel = holder?.closest('[data-panel="home"]');
  if (!panel || !label || holder.dataset.stageOneBound) return;
  holder.dataset.stageOneBound = 'true';

  const models = {
    cat: { base: 'cat/Kitten-', idle: 'Idle', breath: 3100 },
    otter: { base: 'Baby_otter_', play: 'wag', breath: 2800 },
    wolf: { base: 'Wolf/Wolf-pup-', idlePath: 'Wolf/wolf-pup-idle', breath: 2600 },
    griffin: { base: 'griffin/Griffin-hatchling-', idlePath: 'griffin/Griffin-hatchling', breath: 3300 },
    dragon: { base: 'dragon/Crimson-hatchling-', breath: 3400 },
    phoenix: { base: 'Pheonix/Crimson-hatchling-pheonix-', breath: 3000 },
    leviathan: { base: 'Leviathan/Leviathan-hatchling-', feed: 'feeding', breath: 4100 },
    behemoth: { base: 'Behemoth/Stoneborn-calf-behemoth-', breath: 4600 }
  };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const duration = { pet: 1450, play: 1550, feed: 1500 };
  let current;

  // Keep src intact for the existing model observers and Kitten background selector.
  // A single 1x candidate also works at higher device pixel ratios.
  function paint(session) {
    const { img, pose, assets, species, model } = session;
    session.animation?.cancel();
    if (pose === 'idle') img.removeAttribute('srcset');
    else img.srcset = assets[pose].src;
    img.dataset.pose = pose;
    // Original calf art is rectangular. Its square poses include the missing padding.
    // The crouching Kitten has 24 more transparent pixels below the yarn.
    img.style.translate = species === 'cat' && pose === 'play' ? '0 4.7%' : '';
    img.style.transformOrigin = '50% 94%';
    if (motion.matches || !img.animate) return;

    const idle = pose === 'idle' || pose === 'blink';
    const stretch = species === 'behemoth' ? 1.022 : 1.013;
    let frames = [{ scale: '1' }, { scale: '1 ' + stretch }, { scale: '1' }];
    if (!idle) {
      const tilt = species === 'leviathan' ? -2 : 2;
      if (pose === 'pet') frames = [{ rotate: '0deg' }, { rotate: tilt+'deg', scale: '1 .98' }, { rotate: '0deg' }];
      else if (pose === 'feed') frames = ['1','1 .975','1','1 .98','1'].map(scale => ({ scale }));
      else if (species === 'behemoth') frames = ['1','1 1.02','1.025 .95','1'].map(scale => ({ scale }));
      else if (species === 'griffin' || species === 'otter' || species === 'wolf') {
        frames = ['0','0 -5%','0','0 -2%','0'].map(translate => ({ translate }));
      } else frames = ['0deg','-2deg','2deg','0deg'].map(rotate => ({ rotate }));
    }
    session.animation = img.animate(frames, {
      duration: idle ? model.breath : duration[pose], iterations: idle ? Infinity : 1,
      easing: 'ease-in-out'
    });
    if (idle) session.animation.currentTime = performance.now() % model.breath;
  }

  function idle(session) {
    clearTimeout(session.timer);
    session.pose = 'idle';
    paint(session);
    if (!motion.matches) session.timer = setTimeout(() => react(session, 'blink'), 3000 + Math.random()*3000);
  }

  function react(session, pose) {
    if (current !== session) return;
    const asset = session.assets[pose];
    if (!asset.complete || !asset.naturalWidth) return idle(session);
    clearTimeout(session.timer);
    session.pose = pose;
    paint(session);
    session.timer = setTimeout(() => idle(session), pose === 'blink' ? 130 + Math.random()*40 : duration[pose]);
  }

  function release(session) {
    session.animation?.cancel();
    const { img } = session;
    img.removeAttribute('srcset');
    img.style.translate = img.style.transformOrigin = '';
    delete img.dataset.pose;
  }

  function sync() {
    const { wcSpecies: species, wcScreen } = document.body.dataset;
    const model = models[species];
    const img = holder.querySelector('img');
    const visible = wcScreen === 'game' && !document.hidden && !panel.closest('[hidden]') && !holder.hidden;
    const active = visible && model && /Stage\s+1\b/i.test(label.textContent) &&
      img?.src.endsWith('/' + (model.idlePath || model.base + (model.idle || 'idle')) + '.png');
    const id = active && window.WheelChildArt?.read()?.activeCreatureId;
    if (current && (!active || current.species !== species || current.id !== id)) {
      clearTimeout(current.timer);
      release(current);
      current = null;
    }
    if (!active) return;
    if (current) {
      // Some renderers replace the same creature's image on a regular UI refresh.
      if (current.img !== img) {
        release(current);
        current.img = img;
        paint(current);
      }
      return current;
    }
    const assets = {};
    for (const pose of ['blink','pet','play','feed']) {
      const file = species === 'cat' ? pose[0].toUpperCase()+pose.slice(1) : model[pose] || pose;
      const asset = assets[pose] = new Image();
      asset.src = './assets/Creature_models/' + model.base + file + '.png';
    }
    current = { img, id, species, model, assets };
    idle(current);
    return current;
  }

  document.addEventListener('wc:companion-care', event => {
    // Wolf and Griffin replace a temporary SVG with their PNG in a mutation
    // observer after render(). Wait for that pass, before the next paint.
    queueMicrotask(() => {
      const session = sync();
      if (session && Object.hasOwn(duration, event.detail)) react(session, event.detail);
    });
  });
  holder.addEventListener('error', event => {
    if (current && event.target === current.img && current.pose !== 'idle') idle(current);
  }, true);
  const observer = new MutationObserver(() => queueMicrotask(sync));
  observer.observe(holder, { childList:true, subtree:true, attributeFilter:['src','hidden'] });
  observer.observe(label, { childList:true, characterData:true, subtree:true });
  observer.observe(document.body, { attributeFilter:['data-wc-screen','data-wc-species'] });
  for (const el of [panel, document.getElementById('gameShell')]) observer.observe(el, { attributeFilter:['hidden'] });
  document.addEventListener('visibilitychange', sync);
  motion.addEventListener('change', () => { if (current) idle(current); });
  sync();
})();
