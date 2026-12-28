const assert = require('node:assert/strict');
const { generate, solve, solved, gaps, decoy, error } = require('../scripts/shelf-fit-puzzle.js');
const { assets } = require('../assets/MiniGames/ShelfFit/piece-manifest.json');
const samples = require('../assets/MiniGames/ShelfFit/sample-puzzles.json');

const rename = piece => ({ ...piece, id: piece.instanceId, sprite: piece.spriteId });
for (const fixture of samples.fixtures) {
  const board = {
    rows: fixture.rows.map(row => ({ ...row, fixed: row.fixed.map(rename) })),
    tray: fixture.tray.map(rename)
  };
  const example = fixture.verifiedExampleSolution.map(({ instanceId, row, x }) =>
    ({ ...board.tray.find(piece => piece.id === instanceId), row, x }));
  assert(solved(board, example));
  assert(solved(board, solve(board)));
  assert(!solved(board, example.slice(1)));
  const first = example[0];
  assert(error(board, example, first, first.row, -1));
  const fixed = board.rows[first.row].fixed[0];
  assert(error(board, example, first, first.row, fixed.x));
  assert(!solved(board, example.map((piece, i) => i === 0 ? { ...piece, x: fixed.x } : piece)));
  assert(!solved(board, example.map((piece, i) => i === 0 ? { ...piece, id: example[1].id } : piece)));
}

for (const level of ['standard', 'challenging']) {
  const seen = new Set();
  const clearances = new Set();
  const capacities = new Set();
  const draw = date => generate(date, level, assets);
  for (let i = 0; i < 500; i++) {
    const seed = 'shelf-fit:fixture:' + i;
    const board = draw(seed);
    assert.deepEqual(draw(seed), board);
    const answer = solve(board);
    assert(solved(board, answer));
    assert(gaps(board, []).length >= (level === 'challenging' ? 5 : 4));
    assert(!solved(board, []));
    const bad = decoy(board);
    assert(bad && !error(board, [], bad, bad.row, bad.x));
    assert.equal(solve(board, [bad]), null);
    assert.notDeepEqual(draw(seed + ':replay'), board);
    seen.add(JSON.stringify(board));
    clearances.add(board.rows[1].maxHeight);
    for (const row of board.rows) capacities.add(row.width);
  }
  assert(seen.size >= 495);
  assert(clearances.size === 3 && capacities.size === 3);
}
console.log('PASS: both supplied fixtures and 1,000 seeded boards, exact coverage, overlaps, tall items, dead-end placements and randomized replay.');
