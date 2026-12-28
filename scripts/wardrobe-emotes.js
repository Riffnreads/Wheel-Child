(() => {
  'use strict';

  const presets = {
    'heart-pulse': ['scale(.72)', 'translateY(-5px) scale(1.14)', 'translateY(-12px) scale(.98)', 'translateY(-23px) scale(1.08)'],
    'giggle-bounce': ['translateY(6px) rotate(-8deg)', 'translateY(-11px) rotate(9deg)', 'translateY(-2px) rotate(-6deg)', 'translateY(-23px)'],
    'startled-pop': ['scale(.55)', 'translateY(-12px) scale(1.18)', 'translateY(-10px)', 'translateY(-19px) scale(.94)'],
    'question-wobble': ['rotate(-12deg)', 'rotate(13deg)', 'translateY(-6px) rotate(-8deg)', 'translateY(-18px) rotate(4deg)'],
    'grumpy-shake': ['translateX(-6px)', 'translateX(6px)', 'translateX(-4px)', 'translateY(-13px)'],
    'sleepy-drift': ['translateY(3px)', 'translate(3px,-8px)', 'translate(-3px,-15px)', 'translateY(-22px)'],
    'book-sparkles': ['scale(.78)', 'translateY(-9px) scale(1.08)', 'translateY(-13px)', 'translateY(-22px) scale(.94)'],
    'celebration': ['scale(.66)', 'translateY(-13px) scale(1.13)', 'translateY(-8px) rotate(5deg)', 'translateY(-21px)'],
    'music-sway': ['rotate(-10deg)', 'translateY(-6px) rotate(12deg)', 'translateY(-12px) rotate(-10deg)', 'translateY(-21px)'],
    'heart-orbit': ['translateX(-9px) scale(.77)', 'translate(8px,-7px) scale(1.08)', 'translate(6px,-16px)', 'translate(-5px,-23px)'],
    'storm-cloud': ['scale(.8)', 'translateX(-5px)', 'translateX(6px)', 'translateY(-15px)'],
    'shooting-star': ['translate(-10px,9px) scale(.74)', 'translate(0px,-2px)', 'translate(9px,-13px)', 'translate(17px,-28px)']
  };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const catalog = window.WheelChildSharedChapter.extend(fetch('./assets/Emotes/manifest.json').then(async response => {
    if (!response.ok) throw Error('Emote catalog unavailable.');
    const {emotes} = await response.json();
    if (!Array.isArray(emotes) || emotes.length !== 12 ||
        new Set(emotes.map(item => item.id)).size !== 12) throw Error('Invalid emote catalog.');
    for (const item of emotes) {
      const animation = item.animation;
      if (!/^[a-z][a-z-]+$/.test(item.id) || item.image !== 'assets/Emotes/' + item.id + '.png' ||
          typeof item.name !== 'string' || !['basic', 'premium'].includes(item.tier) ||
          item.priceTokens !== (item.tier === 'basic' ? 100 : 150) ||
          !Object.hasOwn(presets, animation?.preset) || animation.durationMs < 1000 ||
          animation.durationMs > 2500 || !Number.isInteger(animation.durationMs) ||
          !/^#[0-9a-f]{6}$/i.test(animation.accentColor) || !Number.isInteger(animation.particleBudget) ||
          animation.particleBudget < 0 || animation.particleBudget > 8) throw Error('Invalid emote.');
    }
    if (emotes.filter(item => item.tier === 'basic').length !== 6) throw Error('Invalid emote tiers.');
    return emotes;
  }).catch(() => []),'emote');

  function image(item) {
    const img = new Image();
    img.src = './' + item.image;
    img.alt = '';
    return img;
  }

  function animate(container, item, finish, remaining) {
    const {preset, durationMs, particleBudget, accentColor} = item.animation;
    const duration = durationMs;
    const offset = remaining === undefined ? 0 : duration - remaining;
    const fade = motion.matches
      ? [{opacity:1, offset:0}, {opacity:1, offset:.72}, {opacity:0, offset:1}]
      : presets[preset].map((transform, index) =>
        ({transform, offset:[0,.28,.60,1][index], opacity:[0,1,1,0][index]}));
    const icon = image(item);
    container.replaceChildren(icon);
    const effect = icon.animate(fade, {duration, easing:'ease-out', fill:'both'});
    effect.currentTime = offset;
    effect.onfinish = finish;
    if (!motion.matches && item.tier === 'premium') {
      for (let index = 0; index < particleBudget; index++) {
        const particle = document.createElement('i');
        const angle = index * (2 * Math.PI / particleBudget);
        const radius = 24 + (index % 3) * 9;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius - 11;
        particle.style.backgroundColor = accentColor;
        container.append(particle);
        const spark = particle.animate([
          {opacity:0, transform:'translate(-50%,-50%) scale(.3)'},
          {opacity:.85, offset:.30},
          {opacity:0, transform:`translate(calc(-50% + ${x}px),calc(-50% + ${y}px)) scale(.4)`}
        ], {duration, delay:index*45, easing:'ease-out', fill:'both'});
        spark.currentTime = offset;
      }
    }
  }

  function init() {
    const trigger = document.getElementById('wcCompanionEmotes');
    const stage = trigger.closest('.stage');
    const panel = stage.closest('[data-panel]');

    // Preserve the same controls, listeners and focus order on narrow screens.
    // Place them outside the illustration so even the widest wings stay clear.
    const compact = matchMedia('(max-width:600px)');
    const actions = document.createElement('div');
    actions.className = 'wc-scene-actions';
    actions.dataset.wcSharedField = '';
    const children = document.getElementById('creatureCollectionControls');
    const customize = document.getElementById('companionEditOpen');
    function placeActions() {
      const focus = document.activeElement;
      if (compact.matches) {
        stage.before(actions);
        actions.append(children, customize, trigger);
      } else if (actions.isConnected) {
        stage.prepend(children);
        stage.append(customize, trigger);
        actions.remove();
      }
      if (focus && !focus.matches(':focus') && (children.contains(focus) || focus === customize || focus === trigger)) {
        focus.focus({preventScroll:true});
      }
    }
    compact.addEventListener('change', placeActions);
    placeActions();
    const shopScreen = document.getElementById('wcShopScreen');
    const dialog = document.createElement('dialog');
    const heading = document.createElement('h2');
    const details = document.createElement('div');
    const close = document.createElement('button');
    const sceneStatus = document.createElement('span');
    heading.id = 'wcEmoteHeading';
    dialog.className = 'wc-emote-picker';
    dialog.setAttribute('aria-labelledby', heading.id);
    close.type = 'button';
    close.textContent = 'Close';
    close.className = 'small-btn';
    close.addEventListener('click', () => dialog.close());
    dialog.append(heading, details, close);
    document.body.append(dialog);
    sceneStatus.className = 'wc-emote-status';
    sceneStatus.setAttribute('role', 'status');
    stage.append(sceneStatus);
    let view, observerVisible = false, cleanup, overlay, pending, lastSolo = 0, generation = 0;
    let previewOpen = false, restoreFocus = false;
    const store = () => window.wcWardrobeStore;
    const current = () => store()?.currentScope();
    const visible = () => observerVisible && !panel.hidden && !document.hidden &&
      document.body.dataset.wcScreen === 'game' && stage.getClientRects().length > 0;
    const key = scope => scope && [scope.uid,scope.id,scope.creature].join('/');
    const present = own => view === own && visible() && key(current()) === key(own.scope);

    function dispose() {
      overlay?.remove();
      overlay = undefined;
    }
    function play(own, item, remaining) {
      if (!present(own)) return;
      dispose();
      const layer = document.createElement('div');
      layer.className = 'wc-emote-scene wc-emote-animation';
      layer.dataset.emote = item.id;
      layer.setAttribute('aria-hidden', 'true');
      const scene = stage.getBoundingClientRect();
      const art = stage.querySelector('#petPlaceholder img')?.getBoundingClientRect();
      if (art?.width) {
        const left = art.left - scene.left;
        const right = scene.right - art.right;
        layer.dataset.side = left > right ? 'left' : 'right';
        layer.style.top = Math.max(54, Math.min(scene.height * .36, art.top - scene.top + art.height * .17)) + 'px';
      }
      overlay = layer;
      stage.append(layer);
      animate(layer, item, () => {
        if (overlay === layer) dispose();
      }, remaining);
    }

    function attach() {
      if (previewOpen && dialog.open && (shopScreen.hidden || document.body.dataset.wcScreen !== 'game')) dialog.close();
      const scope = visible() ? current() : null;
      if (key(scope) === key(view?.scope) && Boolean(scope) === Boolean(view)) return;
      cleanup?.();
      cleanup = undefined;
      view = undefined;
      sceneStatus.textContent = '';
      dispose();
      if (dialog.open) dialog.close();
      trigger.hidden = !scope;
      if (!scope) return;
      if (restoreFocus) {
        restoreFocus = false;
        trigger.focus();
      }
      const own = {scope, entered:Date.now(), seen:new Set()};
      view = own;
      if (!scope.group) return;
      cleanup = store().watchEmote(scope, async (event, initial) => {
        if (own.seen.has(event.id)) return;
        own.seen.add(event.id);
        if (own.seen.size > 16) own.seen.delete(own.seen.values().next().value);
        if (initial || event.creature !== scope.creature || event.actor === scope.uid) return;
        const item = (await catalog).find(entry => entry.id === event.product);
        const at = event.at?.toMillis();
        const age = Date.now() - at;
        if (item && at > own.entered && age >= -1000 && age < item.animation.durationMs) {
          play(own, item, item.animation.durationMs - Math.max(0, age));
        }
      }, () => {
        if (view === own) dispose();
      });
    }

    async function use(own, item) {
      dialog.close();
      if (!present(own) || pending) return;
      if (!own.scope.group) {
        if (Date.now() - lastSolo < 800) return;
        lastSolo = Date.now();
        play(own, item);
        return;
      }
      pending = true;
      trigger.disabled = true;
      try {
        sceneStatus.textContent = '';
        await store().sendEmote(own.scope, item.id, () => present(own));
        play(own, item);
      } catch (error) {
        if (present(own)) sceneStatus.textContent = error.code === 'permission-denied'
          ? 'This emote is unavailable in the current scene.' : error.message || 'Emote could not be sent.';
      } finally {
        pending = false;
        trigger.disabled = false;
      }
    }

    function open(title) {
      const session = ++generation;
      heading.textContent = title;
      details.replaceChildren();
      if (!dialog.open) dialog.showModal();
      close.focus();
      return session;
    }

    trigger.addEventListener('click', async () => {
      const own = view;
      if (!own || !present(own)) return;
      const session = open('Emotes');
      details.textContent = 'Loading your emotes…';
      try {
        const [items, owned] = await Promise.all([catalog,store().icons(own.scope.uid)]);
        if (!dialog.open || session !== generation || !present(own)) return;
        details.replaceChildren();
        const choices = items.filter(item => owned.has(item.id));
        if (!choices.length) {
          const note = document.createElement('p');
          note.textContent = items.length ? 'You don’t own any emotes yet.' : 'The emote catalog is unavailable.';
          details.append(note);
          if (items.length) {
            const shop = document.createElement('button');
            shop.type = 'button';
            shop.className = 'small-btn';
            shop.textContent = 'Browse Shop emotes';
            shop.onclick = () => { dialog.close(); document.dispatchEvent(new Event('wc:open-emotes')); };
            details.append(shop);
          }
          return;
        }
        const grid = document.createElement('div');
        grid.className = 'wc-emote-grid';
        for (const item of choices) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'small-btn';
          button.append(image(item), item.name);
          button.onclick = () => use(own, item);
          grid.append(button);
        }
        details.append(grid);
      } catch {
        if (dialog.open && session === generation) details.textContent = 'Your owned emotes couldn’t be loaded.';
      }
    });

    window.WheelChildEmotes.preview = item => {
      previewOpen = true;
      open(item.name);
      const preview = document.createElement('div');
      preview.className = 'wc-emote-preview wc-emote-animation';
      preview.setAttribute('aria-hidden', 'true');
      details.append(preview);
      animate(preview, item, () => { preview.replaceChildren(image(item)); });
    };
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      previewOpen = false;
      generation++;
      details.replaceChildren();
    });
    motion.addEventListener('change', dispose);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && dialog.open) dialog.close();
      attach();
    });
    new IntersectionObserver(([entry]) => {
      observerVisible = entry.isIntersecting && entry.intersectionRatio >= .15;
      attach();
    }, {threshold:[0,.15]}).observe(stage);
    const changes = new MutationObserver(attach);
    changes.observe(panel, {attributeFilter:['hidden']});
    changes.observe(shopScreen, {attributeFilter:['hidden']});
    changes.observe(document.body, {attributeFilter:['data-wc-screen','data-wc-wardrobe-creature','data-wc-joined-hub']});
    document.addEventListener('wc:emote-shop-return', () => {
      restoreFocus = true;
      if (!trigger.hidden) {
        restoreFocus = false;
        trigger.focus();
      }
    });
    for (const event of ['wc:wardrobe-scope','wc:wardrobe-roster']) document.addEventListener(event, attach);
    for (const event of ['wc229-avatar-clear','wheelchild:account-hydrated','wheelchild:creature-changed']) window.addEventListener(event, attach);
  }

  window.WheelChildEmotes = {catalog};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
