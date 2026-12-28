/* Atlas-v2 uses fixed 192 × 208 cells. The original art is drawn without re-encoding it. */
(function () {
  const cellWidth = 192, cellHeight = 208;
  const poses = {
    wave: {row: 3, frames: 4, interval: 155},
    jump: {row: 4, frames: 5, interval: 135},
    think: {row: 8, frames: 6, interval: 165},
    blink: {row: 0, frames: 7, interval: 110}
  };
  const explaining = new Set(['Teaching', 'Explaining', 'Thinking']);

  window.WheelChildAtlas = canvas => {
    const context = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let sprite, ready, timer, mode, direction, playing, followTarget;

    function warm() {
      if (!ready) {
        sprite = new Image();
        ready = new Promise(resolve => {
          sprite.onload = sprite.onerror = resolve;
          sprite.src = './assets/Tutorial/Atlas/Atlas.png';
        });
      }
      return ready;
    }

    function draw(row, column, pose) {
      if (!context || !sprite?.naturalWidth) return;
      context.clearRect(0, 0, cellWidth, cellHeight);
      context.drawImage(sprite, column * cellWidth, row * cellHeight,
        cellWidth, cellHeight, 0, 0, cellWidth, cellHeight);
      canvas.dataset.atlasPose = pose;
      canvas.dataset.atlasFrame = row + ':' + column;
    }

    function settle() {
      playing = false;
      if (!mode) return;
      if (followTarget && direction !== undefined) {
        draw(9 + Math.floor(direction / 8), direction % 8, 'look');
      } else {
        draw(0, 0, 'idle');
        if (!reduced.matches && !document.hidden) {
          timer = setTimeout(() => play('blink'), 5000 + Math.random() * 3000);
        }
      }
    }

    function play(action) {
      clearTimeout(timer);
      if (!mode || reduced.matches || document.hidden) {
        settle();
        return;
      }
      const sequence = poses[action];
      playing = true;
      let frame = 0;
      function advance() {
        if (frame === sequence.frames) {
          settle();
          return;
        }
        draw(sequence.row, frame++, action);
        timer = setTimeout(advance, sequence.interval);
      }
      advance();
    }

    function show(pose, target) {
      clearTimeout(timer);
      direction = undefined;
      followTarget = Boolean(target);
      mode = pose;
      if (pose === 'Welcome') play('wave');
      else if (pose === 'Celebrate') play('jump');
      else if (explaining.has(pose)) play('think');
      else settle();
    }

    function aim(rect) {
      if (!mode || !followTarget) return;
      let next;
      if (rect) {
        const face = canvas.getBoundingClientRect();
        const dx = (rect.left + rect.right - 2 * face.left - face.width) / 2;
        const dy = (rect.top + rect.bottom - 2 * face.top - face.height) / 2;
        if (Math.hypot(dx, dy) > 12) {
          next = (Math.round(Math.atan2(dx, -dy) * 8 / Math.PI) + 16) % 16;
        }
      }
      if (direction !== next) {
        direction = next;
        if (!playing) {
          clearTimeout(timer);
          settle();
        }
      }
    }

    function hide() {
      clearTimeout(timer);
      mode = undefined;
      playing = false;
    }

    function preferenceChanged() {
      if (!mode) return;
      clearTimeout(timer);
      settle();
    }

    reduced.addEventListener('change', preferenceChanged);
    document.addEventListener('visibilitychange', preferenceChanged);
    return {warm, show, aim, hide};
  };
})();
