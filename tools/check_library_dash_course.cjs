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
  for (const { rows, lookahead } of run) {
    const route = solution(rows);
    assert([-85, 0, 85].every(offset => verify(rows, route, offset)));
    assert(verify(rows, route.map(({ time, action }, i) => ({ time: time + (i % 2 ? 45 : -45), action }))));
    assert(lookahead - 1240 >= 680, 'reaction time even for the earliest planned move');
  }

  const required = run[2].rows.find(row => row.props.length === 3);
  assert(required.props.filter(prop => prop.category === 'jumpable').length === 1);
  assert(solution(run[2].rows).some(step => step.action === 'jump'));
}

for (const category of ['blocker', 'jumpable']) {
  const prop = { lane: 1, category };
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
