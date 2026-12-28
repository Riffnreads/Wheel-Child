/* Integer-width geometry and exact-fit search used by the Shelf Fit practice game. */
((root) => {
  'use strict';

  function seededRandom(seed) {
    let state = [...seed].reduce((hash, letter) => (Math.imul(hash, 31) + letter.charCodeAt(0)) >>> 0, 721);
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function scramble(values, random) {
    const ordered = [...values];
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
    return ordered;
  }

  function occupants(board, placed, row) {
    return [...board.rows[row].fixed, ...placed.filter(piece => piece.row === row)];
  }

  function error(board, placed, piece, row, x) {
    const shelf = board.rows[row];
    if (!shelf || !Number.isInteger(x) || x < 0 || x + piece.width > shelf.width) {
      return 'The piece must stay within the shelf.';
    }
    if (piece.height > shelf.maxHeight) return 'That piece is too tall for this shelf.';
    if (occupants(board, placed, row).some(other => other.id !== piece.id &&
      x < other.x + other.width && x + piece.width > other.x)) return 'That space is occupied.';
    return '';
  }

  function gaps(board, placed) {
    return board.rows.flatMap((shelf, row) => {
      const spaces = [];
      let start = 0;
      const items = occupants(board, placed, row).sort((a, b) => a.x - b.x);
      for (const piece of items) {
        if (piece.x > start) spaces.push({ row, x: start, width: piece.x - start });
        start = piece.x + piece.width;
      }
      if (start < shelf.width) spaces.push({ row, x: start, width: shelf.width - start });
      return spaces;
    });
  }

  function solved(board, placed) {
    return placed.length === board.tray.length
      && new Set(placed.map(piece => piece.id)).size === board.tray.length
      && board.tray.every(piece => {
        const position = placed.find(item => item.id === piece.id);
        return position && position.width === piece.width && position.height === piece.height
          && !error(board, placed, piece, position.row, position.x);
      })
      && gaps(board, placed).length === 0;
  }

  function solve(board, placed = []) {
    const pending = board.tray.filter(piece => !placed.some(item => item.id === piece.id));
    const spaces = gaps(board, placed);
    if (pending.reduce((sum, piece) => sum + piece.width, 0) !== spaces.reduce((sum, gap) => sum + gap.width, 0)) return null;
    // The order within each unbroken gap is interchangeable for geometry. Fill the
    // narrowest gap first and memoize failed assignments, ignoring sprite identity.
    spaces.sort((a, b) => a.width - b.width || board.rows[a.row].maxHeight - board.rows[b.row].maxHeight);
    const failed = new Set();
    function fill(index, used, left, width) {
      if (index === spaces.length) return [];
      const gap = spaces[index];
      if (width === 0) {
        const next = spaces[index + 1];
        return fill(index + 1, used, next?.x, next?.width);
      }
      const key = `${index};${used};${width}`;
      if (failed.has(key)) return null;
      const seen = new Set();
      for (const [i, piece] of pending.entries()) {
        const bit = 1 << i;
        const size = `${piece.width},${piece.height}`;
        if (used & bit || seen.has(size) || piece.width > width ||
          piece.height > board.rows[gap.row].maxHeight || width - piece.width === 1) continue;
        seen.add(size);
        const tail = fill(index, used | bit, left + piece.width, width - piece.width);
        if (tail) return [{ ...piece, row: gap.row, x: left }, ...tail];
      }
      failed.add(key);
      return null;
    }
    return fill(0, 0, spaces[0]?.x, spaces[0]?.width);
  }

  function decoy(board) {
    for (const gap of gaps(board, [])) {
      for (const piece of board.tray) {
        if (gap.width - piece.width === 1 || error(board, [], piece, gap.row, gap.x)) continue;
        const move = { ...piece, row: gap.row, x: gap.x };
        if (!solve(board, [move])) return move;
      }
    }
    return null;
  }

  function rowPieces(assets, width, maxHeight, random) {
    const allowed = assets.filter(piece => piece.heightUnits <= maxHeight);
    function fit(left) {
      if (!left) return [];
      const options = scramble(allowed, random).filter(piece => piece.widthUnits <= left && left - piece.widthUnits !== 1);
      for (const piece of options) {
        const tail = fit(left - piece.widthUnits);
        if (tail) return [piece, ...tail];
      }
      return null;
    }
    return fit(width);
  }

  function generate(seed, difficulty, assets) {
    const random = seededRandom(seed);
    const hard = difficulty === 'challenging';
    const choose = values => values[Math.floor(random() * values.length)];
    for (let attempt = 0; attempt < 150; attempt++) {
      const tray = [];
      const rows = [choose([9.65, 9.95, 10.2]), choose(hard ? [6.55, 6.8, 7.1] : [7.1, 7.3, 7.75])]
        .map((maxHeight, row) => {
          const width = choose([22, 23, 24]);
          const pieces = rowPieces(assets, width, maxHeight, random);
          const candidates = scramble(pieces.map((_, i) => i).filter(i => i > 0 && i < pieces.length - 1), random);
          const fixedSlots = candidates.slice(0, hard && pieces.length >= 8 ? 3 : 2);
          const fixed = [];
          let x = 0;
          pieces.forEach((asset, index) => {
            const piece = { id: `r${row}-p${index}`, sprite: asset.id, width: asset.widthUnits, height: asset.heightUnits };
            if (fixedSlots.includes(index)) fixed.push({ ...piece, row, x });
            else tray.push(piece);
            x += piece.width;
          });
          return { width, maxHeight, fixed };
        });
      const board = { rows, tray: scramble(tray, random).map((piece, i) => ({ ...piece, id: "piece-" + i })) };
      const distinctWidths = new Set(tray.map(piece => piece.width));
      if (tray.length < (hard ? 8 : 7) || tray.length > 14 || distinctWidths.size < 3 || gaps(board, []).length < (hard ? 5 : 4)
        || !tray.some(piece => piece.height > rows[1].maxHeight) || !tray.some(piece => piece.width >= 5)) continue;
      const answer = solve(board);
      if (answer && solved(board, answer) && decoy(board)) return board;
    }
    throw new Error('Could not find a varied exact-fit board.');
  }

  const api = { generate, solve, solved, error, gaps, decoy };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WheelChildShelfFit = api;
})(globalThis);
