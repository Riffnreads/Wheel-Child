(() => {
  'use strict';

  const panel = document.getElementById('wcShelfFit');
  if (!panel) return;
  const byId = id => document.getElementById(id);
  const dialog = panel.closest('dialog');
  const status = byId('wcShelfStatus');
  const game = byId('wcShelfGame');
  const startBox = panel.querySelector('.wc-shelf-start');
  const play = byId('wcShelfPlay');
  const difficulty = byId('wcShelfDifficulty');
  const undo = byId('wcShelfUndo');
  const returnButton = byId('wcShelfReturn');
  const tray = byId('wcShelfTray');
  const rows = [...panel.querySelectorAll('.wc-shelf-row')];
  const valances = panel.querySelector('.wc-shelf-valances');
  const directory = 'assets/MiniGames/ShelfFit/';
  const rowNames = ['Upper', 'Lower'];
  const puzzle = window.WheelChildShelfFit;
  let manifest;
  let assets;
  let board;
  let placed = [];
  let history = [];
  let date;
  let won = false;
  let picked;
  let cursor = { row: 0, x: 0 };
  let pointer;
  let ghost;
  let skipClick = false;
  let loadId = 0;

  function name(piece) {
    const title = piece.sprite.replaceAll('-', ' ');
    return title[0].toUpperCase() + title.slice(1);
  }

  function describe(piece) {
    return `${name(piece)}, ${piece.width} units wide, ${Number(piece.height.toFixed(1))} high`;
  }

  function image(piece) {
    const img = new Image();
    img.src = directory + assets.get(piece.sprite).image;
    img.alt = '';
    img.draggable = false;
    return img;
  }

  function placeGeometry(element, piece, row, x) {
    const { width, maxHeight } = board.rows[row];
    element.style.left = `${100 * x / width}%`;
    element.style.width = `${100 * piece.width / width}%`;
    element.style.height = `${100 * piece.height / maxHeight}%`;
  }

  function pieceElement(piece, fixed = false) {
    const element = document.createElement(fixed ? 'div' : 'button');
    element.className = 'wc-shelf-piece';
    if (fixed) {
      element.classList.add('wc-shelf-fixed');
      element.setAttribute('role', 'img');
      element.setAttribute('aria-label', `${describe(piece)}, fixed in place`);
      element.title = element.getAttribute('aria-label');
    } else {
      element.type = 'button';
      element.dataset.shelfPiece = piece.id;
      element.setAttribute('aria-label', describe(piece));
      element.setAttribute('aria-pressed', String(picked?.id === piece.id));
    }
    const art = image(piece);
    if (piece.row === undefined) art.style.height = `${piece.height * 4.2}px`;
    element.append(art);
    if (piece.row !== undefined) placeGeometry(element, piece, piece.row, piece.x);
    return element;
  }

  function drawFrame() {
    const art = manifest.visualReference;
    const scale = (art.interiorRight - art.interiorLeft) / art.unitsPerShelfReference;
    const floors = [art.upperFloor, art.lowerFloor];
    const tops = [.084, .567];
    const ratio = 1317 / 1084;
    valances.replaceChildren();
    rows.forEach((row, index) => {
      const shelf = board.rows[index];
      const physicalHeight = shelf.maxHeight * scale * ratio;
      const top = floors[index] - physicalHeight;
      const right = art.interiorLeft + shelf.width * scale;
      row.style.left = `${art.interiorLeft * 100}%`;
      row.style.width = `${shelf.width * scale * 100}%`;
      row.style.top = `${top * 100}%`;
      row.style.height = `${physicalHeight * 100}%`;
      row.setAttribute('aria-label', `${rowNames[index]} shelf, ${shelf.width} units wide, clearance ${shelf.maxHeight} units`);
      const lintel = document.createElement('span');
      Object.assign(lintel.style, {
        left: `${art.interiorLeft * 100}%`, top: `${tops[index] * 100}%`,
        width: `${(right - art.interiorLeft) * 100}%`, height: `${Math.max(0, top - tops[index]) * 100}%`
      });
      const side = document.createElement('span');
      Object.assign(side.style, {
        left: `${right * 100}%`, top: `${tops[index] * 100}%`,
        width: `${(art.interiorRight - right) * 100}%`, height: `${(floors[index] - tops[index]) * 100}%`
      });
      valances.append(lintel, side);
    });
  }

  function render(message = '') {
    rows.forEach((row, index) => {
      row.replaceChildren(
        ...board.rows[index].fixed.map(piece => pieceElement(piece, true)),
        ...placed.filter(piece => piece.row === index).map(piece => pieceElement(piece))
      );
    });
    const remaining = board.tray.filter(piece => !placed.some(entry => entry.id === piece.id));
    tray.replaceChildren(...remaining.map(piece => pieceElement(piece)));
    if (!remaining.length) {
      const empty = document.createElement('p');
      empty.textContent = 'All items placed.';
      tray.append(empty);
    }
    markSelection();
    status.textContent = message || `${remaining.length} item${remaining.length === 1 ? '' : 's'} left.`;
  }

  function markSelection() {
    clearGhost();
    undo.textContent = picked ? 'Cancel' : 'Undo';
    undo.disabled = !picked && history.length === 0;
    panel.querySelectorAll('[data-shelf-piece]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.shelfPiece === picked?.id));
    });
    returnButton.hidden = false;
    returnButton.disabled = !picked || !placed.some(piece => piece.id === picked.id);
  }

  function choose(id) {
    picked = board.tray.find(piece => piece.id === id);
    const current = placed.find(piece => piece.id === id);
    cursor = current ? { row: current.row, x: current.x } : { row: 0, x: 0 };
    markSelection();
    status.textContent = current ? 'Move this item or choose Return to tray.' : `${name(picked)} selected. Tap a gap.`;
  }

  function checkWin() {
    won = puzzle.solved(board, placed);
    startBox.hidden = !won;
    play.textContent = won ? 'Replay' : 'Play';
    if (won) {
      status.textContent = 'Shelf complete! Every gap is filled.';
      play.focus();
    }
  }

  function commitPiece(row, x, keyboard = false) {
    const issue = puzzle.error(board, placed, picked, row, x);
    if (issue) {
      status.textContent = issue;
      return;
    }
    const piece = picked;
    history.push(placed);
    placed = [...placed.filter(entry => entry.id !== piece.id), { ...piece, row, x }];
    picked = undefined;
    render();
    checkWin();
    if (keyboard && !won) {
      panel.querySelector(`[data-shelf-piece="${piece.id}"]`).focus();
    }
  }

  function clearSelection() {
    picked = undefined;
    markSelection();
    status.textContent = 'Selection cancelled.';
  }

  function positionAt(clientX, clientY, tap = false) {
    const row = rows.findIndex(element => {
      const box = element.getBoundingClientRect();
      return clientX >= box.left && clientX < box.right && clientY >= box.top && clientY < box.bottom;
    });
    if (row < 0) return null;
    const box = rows[row].getBoundingClientRect();
    const { width } = board.rows[row];
    const unit = (clientX - box.left) * width / box.width;
    const x = Math.max(0, Math.min(width - picked.width, Math.round(unit - picked.width / 2)));
    if (puzzle.error(board, placed, picked, row, x)) {
      // Only a tap in an exact fit has one unambiguous anchor. Keep drag and wider gaps local.
      if (tap) {
        const others = placed.filter(piece => piece.id !== picked.id);
        const gap = puzzle.gaps(board, others).find(space => space.row === row &&
          space.width === picked.width && unit >= space.x && unit < space.x + space.width);
        if (gap && !puzzle.error(board, placed, picked, row, gap.x)) return { row, x: gap.x };
      }
      for (const near of [x - 1, x + 1]) {
        if (unit >= near && unit < near + picked.width && !puzzle.error(board, placed, picked, row, near)) {
          return { row, x: near };
        }
      }
    }
    return { row, x };
  }

  function clearGhost() {
    ghost?.remove();
    ghost = undefined;
  }

  function moveGhost(point) {
    clearGhost();
    if (!point) return;
    const issue = puzzle.error(board, placed, picked, point.row, point.x);
    ghost = document.createElement('span');
    ghost.className = 'wc-shelf-ghost';
    ghost.dataset.fit = issue ? 'invalid' : 'valid';
    ghost.dataset.hint = issue ? 'Blocked' : 'Fits';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.append(image(picked));
    placeGeometry(ghost, picked, point.row, point.x);
    rows[point.row].append(ghost);
  }

  async function start() {
    const ticket = ++loadId;
    play.disabled = true;
    try {
      if (!manifest) {
        const response = await fetch(directory + 'piece-manifest.json');
        if (!response.ok) throw new Error('Artwork manifest unavailable');
        manifest = await response.json();
        assets = new Map(manifest.assets.map(asset => [asset.id, asset]));
      }
      if (ticket !== loadId || panel.hidden || !dialog.open) return;
      const today = new Date().toISOString().slice(0, 10);
      const level = difficulty.value;
      const replay = date === today && board && board.level === level;
      const seed = `shelf-fit:${today}:${level}${replay ? ':replay:' + Math.random() : ''}`;
      board = { ...puzzle.generate(seed, level, manifest.assets), level };
      date = today;
      placed = [];
      history = [];
      picked = undefined;
      won = false;
      game.hidden = false;
      startBox.hidden = true;
      drawFrame();
      render();
      tray.querySelector('button')?.focus({ preventScroll: true });
    } catch {
      if (ticket === loadId) status.textContent = 'Could not set up the puzzle. Choose Play to retry.';
    } finally {
      if (ticket === loadId) play.disabled = false;
    }
  }

  function close() {
    loadId++;
    pointer = undefined;
    clearGhost();
    picked = undefined;
    board = undefined;
    date = undefined;
    game.hidden = true;
    startBox.hidden = false;
    play.disabled = false;
    play.textContent = 'Play';
    status.textContent = '';
  }

  play.addEventListener('click', start);
  undo.addEventListener('click', () => {
    if (picked) {
      const button = panel.querySelector(`[data-shelf-piece="${picked.id}"]`);
      clearSelection();
      button?.focus();
      return;
    }
    if (!history.length) return;
    placed = history.pop();
    picked = undefined;
    render('Last move undone.');
    checkWin();
    if (undo.disabled) tray.querySelector('button')?.focus();
  });
  byId('wcShelfReset').addEventListener('click', () => {
    history = [];
    placed = [];
    picked = undefined;
    render('Board reset.');
    checkWin();
  });
  returnButton.addEventListener('click', () => {
    const piece = picked;
    if (!piece || !placed.some(entry => entry.id === piece.id)) return;
    history.push(placed);
    placed = placed.filter(entry => entry.id !== piece.id);
    picked = undefined;
    render(`${name(piece)} returned to the tray.`);
    checkWin();
    tray.querySelector(`[data-shelf-piece="${piece.id}"]`)?.focus();
  });

  panel.addEventListener('pointerdown', event => {
    skipClick = false;
    const button = event.target.closest('[data-shelf-piece]');
    if (!board || !button || !event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, button, dragging: false };
  });
  document.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId || panel.hidden) return;
    if (!pointer.dragging) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 7) return;
      pointer.dragging = true;
      pointer.button.setPointerCapture(event.pointerId);
      choose(pointer.button.dataset.shelfPiece);
    }
    moveGhost(positionAt(event.clientX, event.clientY));
  });
  document.addEventListener('pointerup', event => {
    if (pointer?.id !== event.pointerId) return;
    const { dragging, button } = pointer;
    pointer = undefined;
    if (!dragging) {
      // A browser may suppress the first synthetic click after a touch drag.
      if (event.pointerType === 'touch' && button.isConnected && !panel.hidden) {
        skipClick = true;
        togglePiece(button, false);
      }
      return;
    }
    clearGhost();
    skipClick = true;
    const point = positionAt(event.clientX, event.clientY);
    if (point) commitPiece(point.row, point.x);
    else status.textContent = 'Move the piece over a shelf to place it.';
  });
  document.addEventListener('pointercancel', event => {
    if (pointer?.id !== event.pointerId) return;
    pointer = undefined;
    clearGhost();
  });
  function togglePiece(button, keyboard) {
    if (picked?.id === button.dataset.shelfPiece) clearSelection();
    else {
      choose(button.dataset.shelfPiece);
      if (keyboard) rows[cursor.row].focus({ preventScroll: true });
    }
  }
  panel.addEventListener('click', event => {
    if (skipClick && event.detail !== 0) {
      skipClick = false;
      return;
    }
    const button = event.target.closest('[data-shelf-piece]');
    if (button) {
      togglePiece(button, event.detail === 0);
    } else if (picked && event.target.closest('.wc-shelf-row') && event.detail !== 0) {
      const point = positionAt(event.clientX, event.clientY, true);
      if (point) commitPiece(point.row, point.x);
    }
  });

  function announceCursor() {
    moveGhost(cursor);
    const issue = puzzle.error(board, placed, picked, cursor.row, cursor.x);
    status.textContent = `${rowNames[cursor.row]} shelf, position ${cursor.x + 1}. ${issue || 'Fits here.'}`;
  }

  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && picked) {
      event.preventDefault();
      event.stopPropagation();
      const previous = panel.querySelector(`[data-shelf-piece="${picked.id}"]`);
      clearSelection();
      previous?.focus();
      return;
    }
    const row = event.target.closest('.wc-shelf-row');
    if (!picked || !row || event.target !== row) return;
    const index = Number(row.dataset.row);
    cursor.row = index;
    switch (event.key) {
      case 'ArrowLeft': cursor.x--; break;
      case 'ArrowRight': cursor.x++; break;
      case 'ArrowUp': cursor.row = 0; break;
      case 'ArrowDown': cursor.row = 1; break;
      case 'Home': cursor.x = 0; break;
      case 'End': cursor.x = board.rows[index].width - picked.width; break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        commitPiece(index, cursor.x, true);
        return;
      default: return;
    }
    event.preventDefault();
    cursor.x = Math.max(0, Math.min(cursor.x, board.rows[cursor.row].width - picked.width));
    rows[cursor.row].focus({ preventScroll: true });
    announceCursor();
  });
  panel.addEventListener('focusin', event => {
    if (!picked || !rows.includes(event.target)) return;
    cursor.row = Number(event.target.dataset.row);
    cursor.x = Math.min(cursor.x, board.rows[cursor.row].width - picked.width);
    announceCursor();
  });
  dialog.addEventListener('wc:mini-games-route', () => { if (panel.hidden) close(); });
  dialog.addEventListener('close', close);
})();
