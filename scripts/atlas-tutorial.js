/* Atlas-v2 uses fixed 192 × 208 cells from the original sprite sheet. */
(function () {
  const cellWidth = 192, cellHeight = 208;
  const idle = [0, 0];
  const poses = {
    wave: [3, [180, 240, 420, 240]],
    jump: [4, [230, 155, 230, 170, 270]],
    gesture: [6, [190, 280, 380, 320, 220, 160]],
    think: [7, [380, 290, 330, 290, 420, 210]],
    read: [8, [260, 480, 480, 420, 340, 250]],
    blink: [0, [70, 65, 90, 65, 110]]
  };
  const cues = {
    menu: ['wave', 'gesture', 'glance', 'idle', 'think', 'idle', 'gesture', 'jump', 'idle'],
    solo: ['wave', 'gesture', 'idle', 'glance', 'think', 'gesture', 'idle', 'glance', 'read', 'jump', 'idle']
  };

  window.WheelChildAtlas = canvas => {
    const context = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let sprite, ready, timer, cue, target;
    const frames=new Map();

    function warm() {
      if (!ready) {
        sprite = new Image();
        ready = (async()=>{
          if(window.wcStory) {
            const keys=Object.keys(window.wcFantasyPack.atlas).filter(k=>k.includes(':'));
            await Promise.all(keys.map(async key=>{const frame=await window.wcStory.atlas(key);if(frame)frames.set(key,frame);}));
            if(frames.size===40)return;
          }
          await new Promise(resolve => {
          sprite.onload = sprite.onerror = resolve;
          sprite.src = './assets/Tutorial/Atlas/Atlas.png';
          });
        })();
      }
      return ready;
    }

    function draw(row, column, pose) {
      const frame=frames.get(row+':'+column);
      if (!context || !frame && !sprite?.naturalWidth) return;
      context.clearRect(0, 0, cellWidth, cellHeight);
      if(frame)context.drawImage(frame.image,96-frame.x/2,202-frame.y/2,frame.image.width/2,frame.image.height/2);
      else context.drawImage(sprite, column * cellWidth, row * cellHeight,
        cellWidth, cellHeight, 0, 0, cellWidth, cellHeight);
      canvas.dataset.atlasPose = pose;
      canvas.dataset.atlasFrame = row + ':' + column;
    }

    function animate(frames, pose, done) {
      let index = 0;
      function advance() {
        if (index === frames.length) return done();
        const [row, column, dwell] = frames[index++];
        draw(row, column, pose);
        timer = setTimeout(advance, dwell);
      }
      advance();
    }

    function named(pose) {
      const [row, intervals] = poses[pose];
      animate(intervals.map((dwell, column) => [row, column, dwell]), pose, settle);
    }

    function settle() {
      clearTimeout(timer);
      if (!cue) return;
      draw(...idle, 'idle');
      if (!reduced.matches && !document.hidden) {
        timer = setTimeout(() => named('blink'), 5600);
      }
    }

    function glance() {
      if (!target) return settle();
      const face = canvas.getBoundingClientRect();
      const dx = (target.left + target.right - face.left - face.right) / 2;
      const dy = (target.top + target.bottom - face.top - face.bottom) / 2;
      if (Math.hypot(dx, dy) < 24) return settle();
      // Natural diagonals from the sheet. Stay shallow on downward targets,
      // and preserve a gently lifted gaze toward controls above the card.
      const side = dx >= 0;
      const lifted = dy < -Math.abs(dx) * .65;
      const near = side ? 2 : 14;
      const far = lifted ? (side ? 1 : 15) : (side ? 3 : 13);
      const direction = (index, time) => [9 + Math.floor(index / 8), index % 8, time];
      animate([direction(near, 240), direction(far, 440), direction(near, 260)], 'look', settle);
    }

    function show(mode, step) {
      clearTimeout(timer);
      cue = cues[mode]?.[step] || 'idle';
      target = null;
      draw(...idle, 'idle');
      if (reduced.matches || document.hidden || cue === 'idle') return settle();
      timer = setTimeout(cue === 'glance' ? glance : () => named(cue),
        cue === 'glance' ? 720 : cue === 'wave' ? 180 : 340);
    }

    function aim(rect) {
      if (cue === 'glance') target = rect;
    }

    function hide() {
      clearTimeout(timer);
      cue = null;
      target = null;
    }

    reduced.addEventListener('change', settle);
    document.addEventListener('visibilitychange', settle);
    return {warm, show, aim, hide};
  };
})();
