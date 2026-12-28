(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const dialog = byId('wcMiniGames');
  if (!dialog) return;

  const open = byId('wcMiniGamesOpen');
  const back = byId('wcMiniGamesBack');
  const heading = byId('wcMiniGamesTitle');
  const hall = dialog.querySelector('.wc-mini-hall');
  const sigil = dialog.querySelector('.wc-mini-sigil');
  const reward = dialog.querySelector('.wc-mini-reward');
  const dash = byId('wcLibraryDash');
  const dashOpen = byId('wcLibraryDashOpen');
  const shelf = byId('wcShelfFit');
  const shelfOpen = byId('wcShelfFitOpen');
  const bingo = byId('wcReadingBingo');
  const bingoOpen = byId('wcReadingBingoOpen');
  const sigilOpen = byId('wcSigilOpen');
  const rewardOpen = byId('wcRewardPreviewOpen');
  const play = byId('wcSigilPlay');
  const board = byId('wcSigilBoard');
  const status = byId('wcSigilStatus');
  let page = hall;
  let day = '';
  let deck = [];
  let cards = [];
  let first = null;
  let matched = 0;
  let moves = 0;
  let mismatch = null;
  let busy = false;
  let sigils;
  let wheelPromise;

  async function manifest(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error('Art package unavailable');
    return response.json();
  }

  function dailyRandom(key) {
    // Stable UTC practice layout. This generator has no role in issuing rewards.
    let seed = [...key].reduce((value, letter) => (Math.imul(value, 31) + letter.charCodeAt(0)) >>> 0, 721);
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function shuffle(values, random) {
    const result = [...values];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function setCard(card, state) {
    const { index, name, button } = card;
    card.state = state;
    button.dataset.state = state;
    button.setAttribute('aria-label', state === 'hidden'
      ? `Card ${index + 1}, face down`
      : `Card ${index + 1}, ${name}${state === 'matched' ? ', matched' : ''}`);
    button.setAttribute('aria-disabled', String(state === 'matched'));
  }

  function announce(message = '') {
    status.textContent = `Pairs ${matched} of 6 · Moves ${moves}.${message ? ' ' + message : ''}`;
  }

  function closeMismatch() {
    if (!mismatch) return;
    clearTimeout(mismatch.timer);
    mismatch.cards.forEach(card => setCard(card, 'hidden'));
    mismatch = null;
    announce();
  }

  function flip(card) {
    if (mismatch || card.state !== 'hidden') return;
    setCard(card, 'revealed');
    if (!first) {
      first = card;
      announce(`${card.name} revealed.`);
      return;
    }

    const pair = [first, card];
    first = null;
    moves++;
    if (pair[0].name === card.name) {
      pair.forEach(entry => setCard(entry, 'matched'));
      matched++;
      if (matched === 6) {
        announce('All six pairs matched!');
        play.hidden = false;
        play.focus();
      } else {
        announce(`Matched ${card.name}.`);
      }
      return;
    }

    announce(`${pair[0].name} and ${card.name}. Try another pair.`);
    mismatch = { cards: pair, timer: setTimeout(closeMismatch, 820) };
  }

  function makeCard(path, index) {
    const button = document.createElement('button');
    const art = new Image();
    const name = path.split('/').at(-1).replace(/\.png$/, '').replaceAll('-', ' ');
    const card = { index, name, button };
    const face = document.createElement('span');
    face.className = 'wc-sigil-back';
    face.setAttribute('aria-hidden', 'true');
    art.src = path;
    art.alt = '';
    button.type = 'button';
    button.className = 'wc-sigil-card';
    button.append(face, art);
    setCard(card, 'hidden');
    button.addEventListener('click', () => flip(card));
    return card;
  }

  async function start() {
    if (busy) return;
    busy = true;
    play.disabled = true;
    try {
      sigils ??= (await manifest('assets/MiniGames/SigilMatch/manifest.json')).existingArt;
      if (sigils.length !== 6 || new Set(sigils).size !== 6) throw new Error('Expected six sigils');
      if (!dialog.open || page !== sigil) return;

      const today = new Date().toISOString().slice(0, 10);
      const next = shuffle([...sigils, ...sigils], today === day ? Math.random : dailyRandom(today));
      if (next.every((path, i) => path === deck[i])) next.push(next.shift());
      closeMismatch();
      day = today;
      deck = next;
      first = null;
      matched = 0;
      moves = 0;
      cards = deck.map(makeCard);
      board.replaceChildren(...cards.map(card => card.button));
      board.hidden = false;
      play.textContent = 'Replay';
      play.hidden = true;
      announce();
      cards[0].button.focus();
    } catch {
      status.textContent = 'Could not load the cards. Choose Play to retry.';
    } finally {
      play.disabled = false;
      busy = false;
    }
  }

  function wheelArt(art, cssClass) {
    const image = new Image();
    image.src = art;
    image.alt = '';
    image.className = cssClass;
    return image;
  }

  function buildWheel({ assets, proposed, visual }) {
    const wheel = reward.querySelector('.wc-mini-wheel');
    const values = proposed.wheelSectors;
    const angle = 360 / values.length;
    wheel.style.setProperty('--wc-mini-wedges', `conic-gradient(from -${angle / 2}deg,${visual.wedgeColors.map(
      (color, i) => `#ba965d ${angle * i}deg ${angle * i + 0.5}deg, ${color} ${angle * i + 0.5}deg ${angle * (i + 1)}deg`
    ).join(',')})`);
    wheel.setAttribute('role', 'img');
    wheel.setAttribute('aria-label', `Eight equal sectors in Pages, clockwise from top: ${values.join(', ')}`);
    wheel.append(wheelArt(assets.rim, 'wc-mini-rim'), wheelArt(assets.medallion, 'wc-mini-medallion'),
      wheelArt(assets.pointer, 'wc-mini-pointer'));
    values.forEach((value, i) => {
      const label = document.createElement('span');
      const radians = i * angle * Math.PI / 180;
      label.className = 'wc-mini-wedge-label';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = value;
      label.style.left = `${50 + Math.sin(radians) * 27}%`;
      label.style.top = `${50 - Math.cos(radians) * 27}%`;
      wheel.append(label);
    });
    wheel.hidden = false;
  }

  function route(next, title, focus = heading) {
    [hall, sigil, reward, dash, shelf, bingo].forEach(section => { section.hidden = section !== next; });
    page = next;
    heading.textContent = title;
    back.textContent = next === hall ? '← Home' : '← Mini-Games';
    dialog.scrollTop = 0;
    focus.focus();
    dialog.dispatchEvent(new Event('wc:mini-games-route'));
  }

  function goBack() {
    closeMismatch();
    if (page === hall) {
      dialog.close();
      return;
    }
    route(hall, 'Mini-Games', page === sigil ? sigilOpen : page === dash ? dashOpen : page === shelf ? shelfOpen : page === bingo ? bingoOpen : rewardOpen);
  }

  open.addEventListener('click', () => {
    dialog.showModal();
    route(hall, 'Mini-Games');
  });
  back.addEventListener('click', goBack);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    goBack();
  });
  dialog.addEventListener('close', () => {
    closeMismatch();
    if (!open.closest('[hidden]')) open.focus({ preventScroll: true });
  });
  bingoOpen.addEventListener('click', () => route(bingo, 'Reading Bingo'));
  shelfOpen.addEventListener('click', () => route(shelf, 'Shelf Fit'));
  dashOpen.addEventListener('click', () => route(dash, 'Library Dash'));
  sigilOpen.addEventListener('click', () => route(sigil, 'Sigil Match'));
  rewardOpen.addEventListener('click', () => {
    route(reward, 'Daily Reward Wheel');
    const error = reward.querySelector('.wc-mini-wheel-error');
    error.hidden = true;
    wheelPromise ??= manifest('assets/DailyRewards/manifest.json').then(buildWheel).catch(() => {
      error.hidden = false;
      wheelPromise = null;
    });
  });
  play.addEventListener('click', start);
})();
