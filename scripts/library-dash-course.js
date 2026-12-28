/* Timing and collision model shared by the runner and the course verifier. */
((root) => {
  'use strict';

  const LANE_CHANGE = 170;
  const RECOVERY = 240;
  const JUMP = 860;
  const COLLISION = 105;
  const LOOKAHEAD = 2300;
  const LANES = [0, 1, 2];
  const ROUNDS = [
    { count: 5, gap: 2350, lookahead: LOOKAHEAD },
    { count: 6, gap: 2010, lookahead: 2100 },
    { count: 7, gap: 1770, lookahead: 1920 },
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

  function advance(run, target, rows) {
    while (run.time < target) {
      run.time = Math.min(run.time + 12, target);
      for (const row of rows) {
        if (Math.abs(row.time - run.time) > COLLISION) continue;
        const lane = position(run);
        const hit = row.props.find(prop => Math.abs(prop.lane - lane) < .39 &&
          (prop.category === 'blocker' || height(run) < .78));
        if (hit) return hit;
      }
    }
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
        actions.push({ time: row.time - 1240 + step * 340, action });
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
    return !advance(run, rows.at(-1).time + COLLISION + 12, rows);
  }

  function course(seed, sprites) {
    const random = seededRandom(seed);
    const choose = options => options[Math.floor(random() * options.length)];
    const tall = sprites.filter(sprite => sprite.category === 'blocker');
    const low = sprites.filter(sprite => sprite.category === 'jumpable');
    if (!tall.length || !low.length) throw new Error('Obstacle artwork is incomplete');
    return ROUNDS.map(({ count, gap, lookahead }, round) => {
      const rows = Array.from({ length: count }, (_, index) => {
        const time = 2850 + index * gap + Math.floor(random() * 100);
        const lane = choose(LANES);
        const props = [{ ...choose(index % 2 ? low : tall), lane }];
        if (round === 2 && index % 3 === 2) {
          props.length = 0;
          LANES.forEach(position => props.push({ ...choose(position === lane ? low : tall), lane: position }));
        } else if (round > 0 && index % 2) {
          const second = choose(LANES.filter(other => other !== lane));
          props.push({ ...choose(tall), lane: second });
        }
        return { time, props };
      });
      const path = solution(rows);
      if (![-85, 0, 85].every(offset => verify(rows, path, offset))) throw new Error('Course timing is unreachable');
      return { rows, lookahead, duration: rows.at(-1).time + 725 };
    });
  }

  const api = { JUMP, makeRun, input, position, height, advance, course, solution, verify };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WheelChildDashCourse = api;
})(globalThis);
