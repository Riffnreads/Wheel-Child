(() => {
  'use strict';

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const drifts = {
    arcane: [14,-42,1], snow: [12,42,.9], embers: [19,-51,.66],
    bubbles: [-7,-38,1.4], fireflies: [23,-16,.75], petals: [-22,31,1.15],
    stars: [18,-23,1.2], shadow: [-13,-35,1.4]
  };
  const catalog = window.WheelChildSharedChapter.extend(fetch('./assets/Auras/manifest.json').then(async response => {
    if (!response.ok) throw Error('Aura catalog unavailable.');
    const {auraItems:items} = await response.json();
    if (!Array.isArray(items) || items.length !== 8 || new Set(items.map(item => item.id)).size !== 8) {
      throw Error('Invalid aura catalog.');
    }
    for (const item of items) {
      const m = item.motion;
      const a = item.textureAnchor;
      if (!/^[a-z][a-z-]+$/.test(item.id) || typeof item.displayName !== 'string' ||
          item.tokenPrice !== 150 || item.texture !== 'assets/Auras/' + item.id + '.png' ||
          item.appliesTo !== 'all' || a?.x !== .5 || a.y !== .8046875 ||
          !Object.hasOwn(drifts,m?.preset) || !Number.isFinite(m.loopSeconds) ||
          m.loopSeconds < 3 || m.loopSeconds > 12 || !/^#[a-f0-9]{6}$/i.test(m.particleColor) ||
          !Number.isInteger(m.particleLimit) || m.particleLimit < 0 || m.particleLimit > 8 ||
          m.pulseScale?.join(',') !== '0.985,1.025' || m.opacity?.join(',') !== '0.77,1') {
        throw Error('Invalid aura.');
      }
    }
    return items.map(item => ({...item,priceTokens:item.tokenPrice}));
  }).catch(() => []),'aura');

  // Use the same idle/costume artwork for each care frame. The alpha footprint
  // keeps breathing, blinking and other pose swaps from moving the ring.
  const bounds = new Map();
  function footprint(source) {
    if (!bounds.has(source)) bounds.set(source, (async () => {
      const sprite = new Image();
      sprite.src = source;
      await sprite.decode();
      const size = 88;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      ctx.drawImage(sprite,0,0,size,size);
      const rgba = ctx.getImageData(0,0,size,size).data;
      let left = size, right = 0, bottom = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (rgba[(y * size + x) * 4 + 3] < 42) continue;
          left = Math.min(left,x);
          right = Math.max(right,x+1);
          bottom = Math.max(bottom,y+1);
        }
      }
      return right > left ? [left/size,right/size,bottom/size] : [0,1,1];
    })().catch(() => [0,1,1]));
    return bounds.get(source);
  }

  function position(value) {
    if (value === 'left' || value === 'top') return 0;
    if (value === 'right' || value === 'bottom') return 1;
    return value?.endsWith('%') ? parseFloat(value) / 100 : .5;
  }

  function mount(scene, item, resolve) {
    const ring = document.createElement('div');
    const texture = new Image();
    texture.src = './' + item.texture;
    texture.alt = '';
    ring.className = 'wc-aura-ring';
    ring.dataset.aura = item.id;
    ring.dataset.preset = item.motion.preset;
    ring.setAttribute('aria-hidden','true');
    ring.hidden = true;
    ring.append(texture);
    const [dx,dy,scale] = drifts[item.motion.preset];
    const style = ring.style;
    style.setProperty('--aura-duration', item.motion.loopSeconds+'s');
    style.setProperty('--aura-color', item.motion.particleColor);
    style.setProperty('--aura-anchor', item.textureAnchor.y * 100+'%');
    style.setProperty('--aura-min', item.motion.pulseScale[0]);
    style.setProperty('--aura-max', item.motion.pulseScale[1]);
    style.setProperty('--aura-faint', item.motion.opacity[0]);
    style.setProperty('--aura-bright', item.motion.opacity[1]);
    for (let i = 0; i < item.motion.particleLimit; i++) {
      const node = document.createElement('i');
      node.style.left = (i % 2 ? 82 - (i % 3) * 7 : 17 + i * 4) + '%';
      node.style.top = (48 + (i * 13 % 34)) + '%';
      node.style.setProperty('--aura-delay', -i * .58+'s');
      node.style.setProperty('--aura-dx', (i % 2 ? -dx : dx)+'px');
      node.style.setProperty('--aura-dy', dy+'px');
      node.style.setProperty('--aura-drift-scale', scale);
      ring.append(node);
    }
    scene.prepend(ring);
    scene.dataset.wcAuraMounted = '';
    let live = true, visible = false, queued = false;

    function playing() {
      ring.dataset.running = String(visible && !document.hidden && !motion.matches && !ring.hidden);
    }

    async function layout() {
      queued = false;
      const active = resolve();
      const resting = image => !image.dataset.pose || image.dataset.pose === 'idle';
      if (!active?.source || !active.image?.naturalWidth || !resting(active.image)) return;
      const [left,right,bottom] = window.wcStory?.footprint(active.image) || await footprint(active.source);
      const next = resolve();
      if (!live || next?.source !== active.source || next?.image !== active.image || !resting(next.image)) return;
      const image = active.image;
      const style = getComputedStyle(image);
      const box = scene.getBoundingClientRect();
      const art = image.getBoundingClientRect();
      if (!box.width || !box.height || !art.width || !art.height) return;
      let width = art.width, height = art.height, x = art.left, y = art.top;
      if (style.objectFit === 'contain') {
        const factor = Math.min(width/image.naturalWidth,height/image.naturalHeight);
        const [horizontal,vertical] = style.objectPosition.split(' ');
        width = image.naturalWidth * factor;
        height = image.naturalHeight * factor;
        x += (art.width-width) * position(horizontal);
        y += (art.height-height) * position(vertical);
      }
      const size = Math.min(box.width * .94, box.height * 1.2, Math.max(78,(right-left) * width * 1.48));
      const center = Math.max(size/2,Math.min(box.width-size/2,x-box.left+(left+right)*width/2));
      const baseline = Math.min(box.height-size*.105-2,y-box.top+bottom*height);
      Object.assign(ring.style,{width:size+'px',height:size+'px',left:(center-size*item.textureAnchor.x)+'px',
        top:(baseline-size*item.textureAnchor.y)+'px'});
      ring.hidden = false;
      playing();
    }

    function schedule() {
      if (!live || queued) return;
      queued = true;
      requestAnimationFrame(layout);
    }

    const observeSize = new ResizeObserver(schedule);
    observeSize.observe(scene);
    const observeArt = new MutationObserver(schedule);
    const holder = scene.querySelector('#petPlaceholder');
    if (holder) observeArt.observe(holder,{childList:true,subtree:true});
    const observeVisibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .10;
      schedule();
      playing();
    },{threshold:[0,.1]});
    observeVisibility.observe(scene);
    scene.addEventListener('load',schedule,true);
    document.addEventListener('visibilitychange',playing);
    motion.addEventListener('change',playing);
    schedule();
    return () => {
      live = false;
      observeSize.disconnect();
      observeArt.disconnect();
      observeVisibility.disconnect();
      scene.removeEventListener('load',schedule,true);
      document.removeEventListener('visibilitychange',playing);
      motion.removeEventListener('change',playing);
      ring.remove();
      delete scene.dataset.wcAuraMounted;
    };
  }

  function init() {
    const scene = document.querySelector('[data-panel="home"] .stage');
    let last, dispose;
    function draw() {
      const current = document.body.dataset.wcScreen === 'game' && window.WheelChildAura?.();
      if (current === last) return;
      dispose?.();
      last = current;
      dispose = current ? mount(scene,current,() => {
        const image = scene.querySelector('#petPlaceholder img');
        const species = document.body.dataset.wcSpecies;
        const step = Number(document.getElementById('speciesDisplay').textContent.match(/Stage\s+(\d+)/i)?.[1]) || 1;
        const costume = window.WheelChildCostumeFrames?.(species,step)?.idle;
        return {image,source:costume ? './'+costume : window.WheelChildPoseArt?.idle(species,step) || image?.src};
      }) : undefined;
    }
    document.addEventListener('wc:wardrobe-outfit',draw);
    new MutationObserver(draw).observe(document.body,{attributeFilter:['data-wc-screen']});
    draw();
  }

  window.WheelChildAuras = {catalog,mount};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
