/* Timing and collision model shared by the runner and the course verifier. */
((root) => {
  'use strict';

  const LANE_CHANGE = 170;
  const RECOVERY = 240;
  const JUMP = 900;
  // Feet and obstacles share the same projected floor at the instant a row arrives.
  const LIFT = .56;

  // Keep the running stride for take-off and landing, with a fixed head anchor.
  function airborne(run) {
    const elapsed = run.time - run.jumpedAt;
    return elapsed >= 60 && elapsed <= JUMP - 60;
  }

  // Tucked boots clear the ground by 72 / 512 on ascent, 24 / 512 on descent.
  // Keep the physics independent of animation rate and reduced-motion settings.
  function clearance(run) {
    const tuck = !airborne(run) ? 0 : (run.time - run.jumpedAt < JUMP / 2 ? 72 : 24) / 512;
    return height(run) * LIFT + tuck;
  }

  const desktop = { atlas: .265, prop: .252 };
  const mobile = { atlas: .46, prop: .33 };
  const sizes = narrow => narrow ? mobile : desktop;
  const LANES = [0, 1, 2];
  // Milliseconds. Travel speed and the interval between rows are separate.
  // A clear beat after a crossing lets Atlas land and reposition; the tier
  // difficulty comes from tighter gaps and the same increasingly mixed rows,
  // not a slow-moving foreground obstacle. With ±99ms row jitter, the shortest
  // gap (round 3) is still 1601ms.
  const ROUNDS = [
    { count: 6, gap: 2150, lookahead: 1450, moveLead: 700, jumps: [] },
    { count: 9, gap: 1900, lookahead: 1400, moveLead: 800, jumps: [3, 7] },
    { count: 12, gap: 1700, lookahead: 1320, moveLead: 800, jumps: [1, 4, 6, 9, 11] },
  ];

  function seededRandom(seed) {
    let state = [...seed].reduce((hash, letter) => (Math.imul(hash, 31) + letter.charCodeAt(0)) >>> 0, 721);
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function makeRun() {
    return { time: 0, lane: 1, from: 1, steppedAt: -Infinity, jumpedAt: -Infinity };
  }

  function height(run, time = run.time) {
    const phase = (time - run.jumpedAt) / JUMP;
    return phase >= 0 && phase <= 1 ? 4 * phase * (1 - phase) : 0;
  }

  function position(run, time = run.time) {
    const progress = Math.min(1, (time - run.steppedAt) / LANE_CHANGE);
    return run.from + (run.lane - run.from) * progress;
  }

  function input(run, action) {
    if (action === 'jump') {
      if (run.time - run.jumpedAt < JUMP) return;
      run.jumpedAt = run.time;
      return;
    }
    if (run.time - run.steppedAt < RECOVERY) return;
    const next = run.lane + (action === 'left' ? -1 : 1);
    if (!LANES.includes(next)) return;
    run.from = run.lane;
    run.lane = next;
    run.steppedAt = run.time;
  }

  function advance(run, target, rows, size = desktop) {
    // Sweep every crossed row, including frames that skipped its exact timestamp.
    for (const row of rows) {
      if (row.time <= run.time || row.time > target) continue;
      run.time = row.time;
      const lane = position(run);
      const feet = clearance(run) * size.atlas;
      const hit = row.props.find(prop => {
        if (Math.abs(prop.lane - lane) >= .39) return false;
        if (prop.category === 'blocker') return true;
        const top = prop.anchorNormalized[1] - prop.alphaBounds[1] / prop.dimensions[1];
        return feet < top * size.prop * .95; // Allow the soft upper fringe.
      });
      if (hit) return hit;
    }
    run.time = target;
    return null;
  }

  function solution(rows) {
    let lane = 1;
    const actions = [];
    for (const row of rows) {
      const clear = LANES.filter(index => !row.props.some(prop => prop.lane === index));
      const options = clear.length ? clear : row.props.filter(prop => prop.category === 'jumpable').map(prop => prop.lane);
      if (!options.length) throw new Error('No traversable lane');
      const next = options.sort((a, b) => Math.abs(lane - a) - Math.abs(lane - b))[0];
      const action = next < lane ? 'left' : 'right';
      for (let step = 0; step < Math.abs(next - lane); step++) {
        actions.push({ time: row.time - row.moveLead + step * 340, action });
      }
      if (!clear.length) actions.push({ time: row.time - JUMP / 2, action: 'jump' });
      lane = next;
    }
    return actions;
  }

  function verify(rows, commands, offset = 0) {
    const run = makeRun();
    for (const { time, action } of commands) {
      if (advance(run, time + offset, rows)) return false;
      input(run, action);
    }
    return !advance(run, rows.at(-1).time + 12, rows);
  }

  function course(seed, sprites) {
    const random = seededRandom(seed);
    const choose = options => options[Math.floor(random() * options.length)];
    const tall = sprites.filter(sprite => sprite.category === 'blocker');
    const low = sprites.filter(sprite => sprite.category === 'jumpable');
    if (!tall.length || !low.length) throw new Error('Obstacle artwork is incomplete');
    return ROUNDS.map(({ count, gap, lookahead, moveLead, jumps }, round) => {
      let lastRoute = 1;
      const rows = Array.from({ length: count }, (_, index) => {
        const time = 2400 + index * gap + Math.floor(random() * 100);
        const required = jumps.includes(index);
        const pair = round === 2 || (round === 1 && index % 3 !== 0) || index === 5;
        // Alternate the open lane or low hurdle. A mixed pair also offers a shortcut.
        const route = choose(LANES.filter(lane => lane !== lastRoute));
        lastRoute = route;
        const others = LANES.filter(lane => lane !== route);
        const lane = choose(others);
        const props = [{ ...choose(!required && index % 2 ? low : tall), lane }];
        if (pair || required) props.push({ ...choose(tall), lane: others.find(i => i !== lane) });
        if (required) props.push({ ...choose(low), lane: route });
        return { time, props, moveLead };
      });
      const path = solution(rows);
      if (![-85, 0, 85].every(offset => verify(rows, path, offset))) throw new Error('Course timing is unreachable');
      return { rows, lookahead, duration: rows.at(-1).time + 725 };
    });
  }

  const api = { JUMP, LIFT, airborne, sizes, makeRun, input, position, height, advance, course, solution, verify };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WheelChildDashCourse = api;
})(globalThis);
