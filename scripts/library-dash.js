(() => {
  'use strict';

  const panel = document.getElementById('wcLibraryDash');
  if (!panel) return;
  const byId = id => document.getElementById(id);
  const dialog = panel.closest('dialog');
  const canvas = byId('wcDashCanvas');
  const stage = byId('wcDashStage');
  const ctx = canvas.getContext('2d');
  const cue = byId('wcDashCue');
  const laneLabel = byId('wcDashLane');
  const roundLabel = byId('wcDashRound');
  const play = byId('wcDashPlay');
  const pause = byId('wcDashPause');
  const controls = panel.querySelector('.wc-dash-controls');
  const engine = window.WheelChildDashCourse;
  const narrow = matchMedia('(max-width: 550px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const directory = 'assets/MiniGames/LibraryDash/';
  const lanes = ['Left', 'Center', 'Right'];
  const countdownBeat = 700;
  const picture = new Map();
  let artPromise;
  let art;
  let rounds;
  let day;
  let round = 0;
  let run = engine.makeRun();
  let mode = 'ready';
  let pausedFrom;
  let pendingFrame = 0;
  let lastFrame;
  let phaseTime = 0;
  let reminder;
  let pointerStart;
  let generation = 0;

  async function getJson(file) {
    const response = await fetch(directory + file);
    if (!response.ok) throw new Error('Manifest unavailable');
    return response.json();
  }

  function loadImage(file) {
    const image = new Image();
    image.src = directory + file;
    return image.decode().then(() => picture.set(file, image));
  }

  function loadArt() {
    artPromise ??= Promise.all([
      getJson('atlas/animation-manifest.json'),
      getJson('atlas/front-sequence-manifest.json'),
      getJson('obstacles/obstacles-manifest.json')
    ]).then(async ([rear, front, obstacles]) => {
      const frames = new Map(rear.frames.map(frame => [frame.name, frame]));
      const files = [
        ...rear.frames.map(frame => 'atlas/' + frame.image),
        'atlas/' + front.sheet,
        ...obstacles.sprites.map(sprite => 'obstacles/' + sprite.filename),
        'environments/library-mobile.webp', 'environments/library-desktop.webp'
      ];
      const story=new Map();
      if(window.wcStory){
        await Promise.all([...rear.frames,...front.frames].map(async ({name})=>{
          const image=await window.wcStory.atlas(name);
          if(image)story.set(name,image);
        }));
      }
      await Promise.all(files.filter(file=>{
        if(file==='atlas/'+front.sheet)return front.frames.some(row=>!story.has(row.name));
        return !story.has(rear.frames.find(row=>file==='atlas/'+row.image)?.name);
      }).map(loadImage));
      art = { rear, front, frames, story, sprites: obstacles.sprites };
      return art;
    }).catch(error => {
      artPromise = undefined;
      throw error;
    });
    return artPromise;
  }

  function projection(lane, depth, w, h) {
    const horizon = narrow.matches ? .29 : .24;
    const floor = .88;
    const spread = narrow.matches ? .236 : .183;
    // The contact plane stays fixed. Past it, accelerate the foreground
    // vertically without changing their established scale: a tall prop's top had been
    // lingering in front of the following row even after its feet passed Atlas.
    // Apply the same projection to the moving floor; no pop at depth 1.
    const foregroundExit = 3.5 * Math.max(0, depth - 1) ** 2;
    return {
      x: w * (.5 + (lane - 1) * spread * (.08 + .92 * depth)),
      y: h * (horizon + (floor - horizon) * depth + foregroundExit),
      scale: .13 + .87 * depth
    };
  }

  function shadow(x, y, width, opacity) {
    ctx.fillStyle = `rgba(29,14,8,${opacity})`;
    ctx.beginPath();
    ctx.ellipse(x, y, width, width * .26, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Same horizon, early warning and contact plane as before. In the near
  // field increase perspective acceleration continuously (no row snapping or
  // change to arrival timestamps, lane coordinates, collision or jump physics).
  function depthAt(distance) {
    const u = (distance + .5) / 1.5;
    const q = Math.max(0, (distance - .35) / .65);
    return u * (.3 + .7 * u) + .40 * q * q * (q - 1);
  }

  function travel() {
    return run.time / rounds[round].lookahead;
  }

  function paintFloor(w, h) {
    if (reduced.matches || !['running', 'paused', 'failed'].includes(mode)) return;
    // Stagger the moving plank joints across lanes. Their anchor, scale,
    // acceleration and phase use the very same world travel as obstacles.
    // A shadow/highlight pair reveals forward movement even between props;
    // original library artwork, borders and camera remain untouched.
    for (const lane of [0, 1, 2]) {
      for (let i = 0; i < 8; i++) {
        const distance = (travel() + i / 4 + lane * .08333) % 2 - .5;
        const depth = depthAt(distance);
        if (depth > 1.24) continue;
        const fade = Math.min(1, depth * 5, (1.24 - depth) * 5);
        const { x, y, scale } = projection(lane, depth, w, h);
        const left = projection(lane - .41, depth, w, h).x;
        const right = projection(lane + .41, depth, w, h).x;
        const thickness = Math.max(.5, h * .004 * scale);
        ctx.fillStyle = `rgba(39,19,11,${.48 * fade})`;
        ctx.fillRect(left, y, right - left, thickness);
        ctx.fillStyle = `rgba(230,170,100,${.32 * fade})`;
        ctx.fillRect(left, y + thickness, right - left, Math.max(.5, thickness * .48));
        if (lane === 1) continue;
        // Keep the light reflections but make them follow these same joints.
        ctx.fillStyle = `rgba(244,192,121,${.14 * fade})`;
        ctx.beginPath();
        ctx.ellipse(x, y, w * .04 * scale, w * .009 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function paintProps(w, h, foreground = false) {
    const track = rounds?.[round];
    if (!track || !['running', 'paused', 'failed'].includes(mode)) return;
    for (const row of [...track.rows].reverse()) {
      // Rows beyond Atlas are behind him; an already crossed row passes
      // in front of him and exits. A collision still freezes on contact.
      if ((row.time < run.time) !== foreground) continue;
      const distance = 1 - (row.time - run.time) / track.lookahead;
      if (distance < -.5 || distance > 1.55) continue;
      const depth = depthAt(distance);
      const opacity = Math.min(1, (distance + .5) * 2, (1.55 - distance) * 4);
      ctx.save();
      ctx.globalAlpha = opacity * opacity * (3 - 2 * opacity);
      for (const prop of row.props) {
        const { x, y, scale } = projection(prop.lane, depth, w, h);
        const size = w * engine.sizes(narrow.matches).prop * scale;
        shadow(x, y, size * .30, .40);
        ctx.drawImage(picture.get('obstacles/' + prop.filename),
          x - size * prop.anchorNormalized[0], y - size * prop.anchorNormalized[1], size, size);
      }
      ctx.restore();
    }
  }

  function drawRear(frame, x, y, size) {
    const asset=art.story.get(frame.name);
    if(asset){
      const scale=size/asset.image.height;
      ctx.drawImage(asset.image,x-scale*asset.x,y-scale*asset.y,asset.image.width*scale,size);
      return;
    }
    const [width, height] = frame.size;
    const [left, bottom] = frame.anchor;
    ctx.drawImage(picture.get('atlas/' + frame.image), x - size * left / width, y - size * bottom / height, size, size);
  }

  function drawAtlas(w, h) {
    const { rear, front, frames } = art;
    const grounded = ['ready', 'loading', 'intro', 'between', 'victory', 'won'].includes(mode);
    const { x, y } = projection(grounded ? 1 : engine.position(run), 1, w, h);
    const size = w * engine.sizes(narrow.matches).atlas;
    const jump = grounded ? 0 : engine.height(run);
    shadow(x, y, size * (.21 - .05 * jump), .52 - .24 * jump);
    const floor = y - jump * size * engine.LIFT;
    if (grounded) {
      const sequence = mode === 'intro' ? front.intro : mode === 'victory' ? front.victory : ['idle'];
      const name = reduced.matches ? (mode === 'victory' || mode === 'won' ? 'wave-2' : 'idle')
        : sequence[Math.min(Math.max(0, Math.floor(mode === 'intro' ? (phaseTime - 1020) / 135 : phaseTime / 100)), sequence.length - 1)];
      if (name === 'rear-run-01') {
        drawRear(frames.get(rear.runOrder[0]), x, floor, size);
        return;
      }
      const asset=art.story.get(name);
      if(asset){
        const scale=size*.78/asset.image.height;
        ctx.drawImage(asset.image,x-scale*asset.x,floor-scale*asset.y,asset.image.width*scale,asset.image.height*scale);
        return;
      }
      const [col, row] = front.frames.find(frame => frame.name === name).cell;
      const [cw, ch] = front.cellSize;
      const ratio = size * .78 / ch;
      ctx.drawImage(picture.get('atlas/' + front.sheet), col * cw, row * ch, cw, ch,
        x - front.anchor[0] * ratio, floor - front.anchor[1] * ratio, cw * ratio, ch * ratio);
      return;
    }
    const frame = engine.airborne(run) ? rear.jumpPhases[run.time - run.jumpedAt < engine.JUMP / 2 ? 0 : 1]
      : rear.runOrder[reduced.matches ? 0 : Math.floor(travel() * 4 * rear.runOrder.length) % rear.runOrder.length];
    drawRear(frames.get(frame), x, floor, size);
  }

  function draw() {
    if (!art || panel.hidden) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    const dpi = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * dpi) || canvas.height !== Math.round(h * dpi)) {
      canvas.width = Math.round(w * dpi);
      canvas.height = Math.round(h * dpi);
    }
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    const environment = picture.get('environments/library-' + (narrow.matches ? 'mobile' : 'desktop') + '.webp');
    const scale = Math.max(w / environment.width, h / environment.height);
    const paintWidth = environment.width * scale;
    const paintHeight = environment.height * scale;
    ctx.drawImage(environment, (w - paintWidth) / 2, (h - paintHeight) / 2, paintWidth, paintHeight);
    paintFloor(w, h);
    paintProps(w, h);
    drawAtlas(w, h);
    paintProps(w, h, true);
  }

  function setMode(next) {
    if (next !== 'running') pointerStart = null;
    mode = next;
    panel.dataset.dashMode = next;
  }

  function describeApproach(track) {
    const next = track.rows.find(row => row.time >= run.time && row.time - run.time <= track.lookahead);
    if (!next) {
      // The old row has passed. Don't leave its lane instructions showing
      // during the clear beat, when the player is free to reposition.
      if (reminder) {
        reminder = null;
        cue.textContent = 'Clear ahead · Reposition';
      }
      return;
    }
    if (next === reminder) return;
    reminder = next;
    // Keep one short instruction per occupied lane so wrapping cannot
    // push the centered game surface up or down as each row passes.
    cue.textContent = next.props.slice().sort((a, b) => a.lane - b.lane)
      .map(prop => lanes[prop.lane] + (prop.category === 'blocker' ? ': dodge' : ': jump or dodge')).join(' · ');
  }

  function finishRound() {
    controls.hidden = true;
    laneLabel.textContent = 'Center lane';
    if (round < rounds.length - 1) {
      setMode('between');
      cue.textContent = `Round ${round + 1} complete.`;
      play.textContent = 'Next round';
      play.hidden = false;
      play.focus();
      return;
    }
    setMode('victory');
    phaseTime = 0;
    cue.textContent = 'All three rounds complete!';
  }

  function stopWithHit(hit) {
    setMode('failed');
    cue.textContent = `Atlas hit the ${hit.name.toLowerCase()}. ${
      hit.category === 'blocker' ? 'Change lanes to avoid it.' : 'Jump or change lanes to avoid it.'}`;
    controls.hidden = true;
    play.textContent = 'Retry round';
    play.hidden = false;
    play.focus();
  }

  function tick(now) {
    pendingFrame = 0;
    const delta = lastFrame === undefined ? 0 : Math.max(0, now - lastFrame);
    if (delta > 450 && mode === 'running') return suspend();
    lastFrame = now;
    if (mode === 'intro') {
      phaseTime += delta;
      const count = 3 - Math.floor(phaseTime / countdownBeat);
      if (count <= 0) {
        setMode('running');
        cue.textContent = 'Go!';
        controls.hidden = false;
        stage.focus({ preventScroll: true });
      } else if (cue.textContent !== `Get ready… ${count}`) {
        cue.textContent = `Get ready… ${count}`;
      }
    } else if (mode === 'running') {
      const track = rounds[round];
      const hit = engine.advance(run, run.time + delta, track.rows, engine.sizes(narrow.matches));
      if (hit) stopWithHit(hit);
      else if (run.time >= track.duration) finishRound();
      else describeApproach(track);
    } else if (mode === 'victory') {
      phaseTime += delta;
      if (phaseTime >= (reduced.matches ? 220 : 1320)) {
        setMode('won');
        play.textContent = 'Replay';
        play.hidden = false;
        play.focus();
      }
    }
    draw();
    if (['intro', 'running', 'victory'].includes(mode)) pendingFrame = requestAnimationFrame(tick);
  }

  function beginRound() {
    run = engine.makeRun();
    reminder = null;
    lastFrame = undefined;
    phaseTime = 0;
    play.hidden = true;
    laneLabel.textContent = 'Center lane';
    roundLabel.textContent = `Round ${round + 1} of 3`;
    cue.textContent = 'Get ready… 3';
    setMode('intro');
    pendingFrame = requestAnimationFrame(tick);
  }

  async function start() {
    if (mode === 'loading') return;
    const previous = mode;
    const ticket = ++generation;
    play.disabled = true;
    try {
      setMode('loading');
      await loadArt();
      if (generation !== ticket || panel.hidden || !dialog.open) return;
      if (previous === 'between') round++;
      if (previous === 'ready' || previous === 'won') {
        const today = new Date().toISOString().slice(0, 10);
        const seed = day === today ? today + ':replay:' + Math.random() : today;
        day = today;
        rounds = engine.course('library-dash:' + seed, art.sprites);
        round = 0;
      }
      beginRound();
    } catch {
      if (generation !== ticket) return;
      setMode('ready');
      cue.textContent = 'Could not prepare the course. Choose Play to retry.';
      play.textContent = 'Play';
    } finally {
      if (generation === ticket) play.disabled = false;
    }
  }

  function stop() {
    generation++;
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    pointerStart = null;
    // Abandoning a course returns to the same daily seed on the next Play.
    day = undefined;
    rounds = undefined;
    round = 0;
    run = engine.makeRun();
    setMode('ready');
    roundLabel.textContent = 'Round 1 of 3';
    laneLabel.textContent = 'Center lane';
    cue.textContent = '';
    play.textContent = 'Play';
    play.disabled = false;
    play.hidden = false;
    pause.textContent = 'Pause';
    controls.hidden = true;
  }

  function suspend() {
    if (mode !== 'running' && mode !== 'intro') return;
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    pausedFrom = mode;
    setMode('paused');
    cue.textContent = 'Paused. Choose Resume when ready.';
    controls.hidden = false;
    pause.textContent = 'Resume';
    pause.focus({ preventScroll: true });
    draw();
  }

  function resume() {
    if (mode !== 'paused') return;
    setMode(pausedFrom);
    lastFrame = undefined;
    reminder = null;
    pause.textContent = 'Pause';
    controls.hidden = mode === 'intro';
    cue.textContent = mode === 'intro' ? 'Get ready…' : 'Go!';
    stage.focus({ preventScroll: true });
    pendingFrame = requestAnimationFrame(tick);
  }

  function move(action) {
    if (mode !== 'running') return;
    engine.input(run, action);
    laneLabel.textContent = lanes[run.lane] + ' lane';
  }

  play.addEventListener('click', start);
  pause.addEventListener('click', () => mode === 'paused' ? resume() : suspend());
  controls.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !event.target.closest('[data-dash-action]')) return;
    event.preventDefault();
    stage.focus({ preventScroll: true });
    move(event.target.closest('[data-dash-action]').dataset.dashAction);
  });
  controls.addEventListener('click', event => {
    if (event.detail) return; // Pointer presses already moved. Keep keyboard activation.
    const button = event.target.closest('[data-dash-action]');
    if (button) move(button.dataset.dashAction);
  });
  dialog.addEventListener('keydown', event => {
    if (panel.hidden || mode !== 'running') return;
    const action = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump', ' ': 'jump' }[event.key];
    if (!action || event.repeat || (event.key === ' ' && event.target.closest('button'))) return;
    event.preventDefault();
    move(action);
  });
  stage.addEventListener('pointerdown', event => {
    if (mode !== 'running' || !event.isPrimary || event.button !== 0) return;
    pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId, at: event.timeStamp, tap: true };
    stage.setPointerCapture(event.pointerId);
  });
  function swipe(event) {
    if (pointerStart?.id !== event.pointerId) return;
    const x = event.clientX - pointerStart.x;
    const y = event.clientY - pointerStart.y;
    if (Math.hypot(x, y) > 10) pointerStart.tap = false;
    if (y < -20 && Math.abs(y) > Math.abs(x)) move('jump');
    else if (Math.abs(x) > 20 && Math.abs(x) > Math.abs(y)) move(x < 0 ? 'left' : 'right');
    else return;
    pointerStart = null;
  }
  stage.addEventListener('pointermove', swipe);
  stage.addEventListener('pointerup', event => {
    swipe(event);
    if (pointerStart?.id !== event.pointerId) return;
    if (pointerStart.tap && event.timeStamp - pointerStart.at <= 300) move('jump');
    pointerStart = null;
  });
  stage.addEventListener('pointercancel', () => { pointerStart = null; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
  dialog.addEventListener('close', stop);
  dialog.addEventListener('wc:mini-games-route', () => {
    if (panel.hidden) {
      stop();
      return;
    }
    loadArt().then(draw).catch(() => {
      if (!panel.hidden) cue.textContent = 'Could not load the artwork. Choose Play to retry.';
    });
  });
  new ResizeObserver(draw).observe(stage);
})();
