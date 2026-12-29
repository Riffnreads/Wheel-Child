const assert = require('node:assert/strict');
const { course, verify, solution, input, makeRun, advance } = require('../scripts/library-dash-course.js');
const { sprites } = require('../assets/MiniGames/LibraryDash/obstacles/obstacles-manifest.json');

const date = 'library-dash:2026-12-28';
const daily = course(date, sprites);
assert.deepEqual(course(date, sprites), daily);
assert.notDeepEqual(course(date + ':replay:0.421', sprites), daily);
assert.notDeepEqual(course('library-dash:2026-12-29', sprites), daily);

for (let index = 0; index < 1000; index++) {
  const run = course('library-dash:fixture:' + index, sprites);
  for (const [tier, { rows, lookahead }] of run.entries()) {
    const route = solution(rows);
    assert([-85, 0, 85].every(offset => verify(rows, route, offset)));
    assert(verify(rows, route.map(({ time, action }, i) => ({ time: time + (i % 2 ? 45 : -45), action }))));
    assert(rows.every(r => lookahead - r.moveLead - 85  >= [660, 500, 430][tier]), 'tier-specific reaction time including 85ms early input');
    assert(rows.every((r,i) => !i || r.time - rows[i-1].time  >= 920), 'space to land (900ms jump, minimum 20ms spacing)');
    assert(route.every((r,i) => !i || r.time > route[i-1].time));
    const jumpSteps=route.filter(step=>step.action==='jump');
    assert(jumpSteps.every((r,i)=>!i||r.time-jumpSteps[i-1].time>=900+170),'required jumps allow landing plus full jitter margin');
    assert(!verify(rows, []) || rows === run[0].rows);

  }

  const required = run[2].rows.find(row => row.props.length === 3);
  assert(required.props.filter(prop => prop.category === 'jumpable').length === 1);
  assert(solution(run[2].rows).some(step => step.action === 'jump'));
}

for (const category of ['blocker', 'jumpable']) {
  const prop = { ...sprites.find(item => item.category === category), lane: 1 };
  const row = [{ time: 1500, props: [prop] }];
  assert.equal(advance(makeRun(), 2200, row), prop);
  const jumper = makeRun();
  advance(jumper, 1070, row);
  input(jumper, 'jump');
  assert.equal(advance(jumper, 2200, row), category === 'blocker' ? prop : null);
  const dodger = makeRun();
  advance(dodger, 500, row);
  input(dodger, 'left');
  assert.equal(advance(dodger, 2200, row), null);
}
console.log('PASS: daily/replay seeds, 3,000 verified round paths, timing tolerances and tall/low collision behavior.');

const { sizes, JUMP } = require('../scripts/library-dash-course.js');
for (const narrow of [false, true]) {
  for (const item of sprites.filter(sprite => sprite.category === 'jumpable')) {
    const obstacle = { ...item, lane: 1 };
    const rows = [{ time: 1500, props: [obstacle] }];
    const clears = lead => {
      const run = makeRun();
      if (advance(run, 1500 - lead, rows, sizes(narrow))) return false;
      input(run, 'jump');
      const hit = advance(run, 1800, rows, sizes(narrow));
      if (hit) assert.equal(run.time, 1500, 'freeze on the contact frame');
      return !hit;
    };
    const window = [];
    for (let ms = 0; ms <= JUMP; ms++) if (clears(ms)) window.push(ms);
    assert.equal(window.length, window.at(-1) - window[0] + 1);
    assert(!clears(20) && !clears(JUMP - 20) && !clears(JUMP + 20));
    assert(clears(220) && clears(650));
    console.log(narrow ? 'mobile' : 'desktop', item.id, window[0], window.at(-1), 'ms lead');
  }
}
