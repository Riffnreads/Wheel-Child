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
  const poses = ['blink', 'pet', 'play', 'feed'];
  const advanced = new Map();
  fetch('./assets/Creature_models/stage2-5-poses.json')
    .then(response => response.ok ? response.json() : null)
    .then(manifest => {
      for (const model of manifest?.sets || []) {
        model.breath = models[model.species].breath;
        advanced.set(model.species + ':' + model.stage, model);
      }
      sync();
      document.dispatchEvent(new Event('wc:pose-catalog-ready'));
    }).catch(() => { /* Original idle and Stage 1 remain available. */ });

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const duration = { pet: 1450, play: 1550, feed: 1500 };
  let current, inView = true;

  // Compare opaque edges relative to the authored contact anchor. Skip
  // large silhouette jumps until a matching blink drawing is available.
  function steadyBlink(source,idleSource) {
    const frame = window.wcStory?.fromSource(source);
    if (!frame) return true;
    const rest = window.wcStory.fromSource(idleSource);
    return !rest || [5,6,7,8].every(i => {
      const anchor = i % 2 ? 3 : 4;
      return Math.abs((frame[i]-frame[anchor])-(rest[i]-rest[anchor])) <= (rest[8]-rest[6])*.08;
    });
  }

  // Keep src intact for the existing model observers and Kitten background selector.
  // A single 1x candidate also works at higher device pixel ratios.
  function paint(session) {
    const { img, pose, assets, species, model } = session;
    const resting = pose === 'idle' || pose === 'blink';
    const animate = !motion.matches && !panel.dataset.wcEvolutionRunning && !!img.animate;
    const continuous = animate && resting && session.breathing === img && session.animation?.playState !== 'idle';
    if (!continuous) {
      session.animation?.cancel();
      session.breathing = null;
    }
    const source=session.costume?.idle || sourceFor(model,species,'idle');
    if (window.wcStory?.fromSource(source)) {
      const fallback=pose==='idle' ? (session.costume?'./'+source:'') : assets[pose];
      window.wcStory.render(img,source,pose,fallback);
    }
    else if (pose === 'idle' && !session.costume) img.removeAttribute('srcset');
    else if (pose === 'idle') img.srcset = './' + session.costume.idle;
    else img.srcset = assets[pose];
    img.dataset.pose = pose;
    // Original calf art is rectangular. Its square poses include the missing padding.
    // The crouching Kitten has 24 more transparent pixels below the yarn.
    img.style.translate = !window.wcStory && !session.costume && !model.placement && species === 'cat' && pose === 'play' ? '0 4.7%' : '';
    img.style.transformOrigin = '50% 94%';
    if (!animate || continuous) return;

    const idle = resting;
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
    if (idle) {
      session.breathing = img;
      session.animation.currentTime = performance.now() % model.breath;
      if (!inView) session.animation.pause();
    }
  }

  function idle(session) {
    clearTimeout(session.timer);
    session.pose = 'idle';
    paint(session);
    if (inView && session.blink && !motion.matches && !panel.dataset.wcEvolutionRunning)
      session.timer = setTimeout(() => react(session, 'blink'), 8000 + Math.random()*6000);
  }

  function react(session, pose) {
    if (current !== session || panel.dataset.wcEvolutionRunning) return;
    if (pose !== 'blink') session.pending = null;
    if (!session.assets[pose]) {
      if (pose !== 'blink' && session.loading.has(pose)) {
        session.pending = { pose, time: performance.now() };
      }
      return idle(session);
    }
    session.pending = null;
    clearTimeout(session.timer);
    session.pose = pose;
    paint(session);
    session.timer = setTimeout(() => idle(session), pose === 'blink' ? 165 + Math.random()*35 : duration[pose]);
  }

  function release(session) {
    session.animation?.cancel();
    session.breathing = null;
    const { img } = session;
    window.wcStory?.original(img);
    img.removeAttribute('srcset');
    img.style.translate = img.style.transformOrigin = '';
    delete img.dataset.pose;
  }

  const modelFor = (species, stage) => stage === 1 ? models[species] : advanced.get(species + ':' + stage);
  function sourceFor(model, species, pose) {
    if (!model) return '';
    if (model.poses) return './' + (pose === 'idle' ? model.idle : model.poses[pose]);
    const name = model[pose] || (species === 'cat' ? pose[0].toUpperCase() + pose.slice(1) : pose);
    const file = pose === 'idle' && model.idlePath ? model.idlePath : model.base + name;
    return './assets/Creature_models/' + file + '.png';
  }

  async function decodeFrame(src, model) {
    if (!src) return '';
    const asset = new Image();
    asset.src = src;
    await asset.decode();
    if (!model?.placement) return asset.src;
    // Frame poses in the original idle canvas before showing them.
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = model.idleSize;
    const [x, y, scale] = model.placement;
    canvas.getContext('2d').drawImage(asset, x, y, asset.width * scale, asset.height * scale);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    return blob ? URL.createObjectURL(blob) : '';
  }

  window.WheelChildPoseArt = {
    idle: (species, stage) => sourceFor(modelFor(species, stage), species, 'idle'),
    frame: (species, stage, pose) => {
      const model = modelFor(species, stage);
      return decodeFrame(sourceFor(model, species, pose), pose === 'idle' ? null : model);
    },
    duration
  };

  async function prepare(session, pose) {
    const { model, species } = session;
    try {
      const costume = session.costume?.[pose];
      const legacy=costume ? './'+costume : sourceFor(model,species,pose);
      const art=window.wcStory?.fromSource(legacy);
      const frame=art && await window.wcStory.warm(art[0]) ? legacy
        : await decodeFrame(legacy,costume ? null : model);
      if (current !== session) {
        if (frame?.startsWith('blob:')) URL.revokeObjectURL(frame);
        return;
      }
      if (frame) session.assets[pose] = frame;
      const pending = session.pending;
      if (pending?.pose === pose) {
        session.pending = null;
        if (performance.now() - pending.time < duration[pose]) react(session, pose);
      }
    } catch {
      // A missing frame should not stall other poses or hide the original idle.
    } finally {
      session.loading.delete(pose);
    }
  }

  function sync() {
    const { wcSpecies: species, wcScreen } = document.body.dataset;
    const stage = Number(label.textContent.match(/Stage\s+(\d+)\b/i)?.[1]);
    if (wcScreen === 'game') window.wcDefaultScene(holder.closest('.stage'), species, stage);
    const model = modelFor(species, stage);
    const img = holder.querySelector('img');
    const visible = wcScreen === 'game' && !document.hidden && !panel.closest('[hidden]') && !holder.hidden;
    const idlePath = sourceFor(model, species, 'idle');
    const active = visible && idlePath && img?.src.endsWith(idlePath.slice(1));
    const id = active && window.WheelChildArt?.read()?.activeCreatureId;
    const costume = active && window.WheelChildCostumeFrames?.(species, stage);
    if (current && (!active || current.model !== model || current.id !== id || current.costume !== costume)) {
      clearTimeout(current.timer);
      release(current);
      if (current.model.placement) Object.values(current.assets).forEach(url => URL.revokeObjectURL(url));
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
    const blink = steadyBlink(costume?.blink || sourceFor(model,species,'blink'), costume?.idle || idlePath);
    const loading = new Set(poses);
    if (!blink) loading.delete('blink');
    current = { img, id, species, model, costume, assets: {}, loading, blink };
    for (const pose of loading) prepare(current, pose);
    idle(current);
    return current;
  }

  document.addEventListener('wc:story-background',()=>{if(current)paint(current);});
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
  if (window.IntersectionObserver) new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (!current || !['idle','blink'].includes(current.pose)) return;
    if (!inView) {
      clearTimeout(current.timer);
      if (current.pose === 'blink') idle(current);
      current.breathing && current.animation.pause();
    } else {
      if (current.breathing && !motion.matches && !panel.dataset.wcEvolutionRunning) current.animation.play();
      idle(current);
    }
  }).observe(holder);
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('wc:wardrobe-outfit', sync);
  document.addEventListener('wc:evolution-presentation', () => { const session=sync();if(session)idle(session); });

  motion.addEventListener('change', () => { if (current) idle(current); });
  sync();
})();
