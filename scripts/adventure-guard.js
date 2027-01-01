/* The working adventure keys are shared by every tab on this origin.
   Only a single hydrated document may change them or publish a snapshot. */
window.wcAdventureGuard = (() => {
  'use strict';
  const name = 'wheel-child-adventure-writer-v1';
  const active = 'wheel-child-active-companion-v01', registry = 'wheel-child-companions-v01';
  const state = 'wheel-child-prototype-v01';
  const keys = [registry, active, state, 'wheel-child-tbr-v02', 'wheel-child-discussions-v01',
    'wheel-child-lounge-books-v01', 'wc179-wheel-authors', 'wc210-remove-on-start', 'wc179-reading-library'];
  let owner, identity, locked = false, stopped = false, leaving = false, release;
  let expected = {};
  let paused = null;
  function stop(message = 'The account or adventure changed. Saving has stopped to protect your progress.') {
    stopped = true;
    paused?.remove();
    paused = null;
    if (!leaving && !document.getElementById('wcSaveBlocked')) notice(message);
    return false;
  }
  // Only the original, hydrated owner can export this tab's unchanged working
  // keys. Never export arbitrary storage, authentication state or another tab.
  function ownsDraft() {
    try {
      return owner && locked && !leaving && identity() === owner &&
        keys.every(k => localStorage.getItem(k) === expected[k]);
    } catch { return false; }
  }
  function pause(retry) {
    if (!stopped && !paused && valid())
      notice('Save not confirmed. Automatic saving is paused. Keep this tab open and retry when connected.', retry);
  }
  function notice(message, retry) {
    const hidden = [];
    const dialog = document.createElement('dialog');
    dialog.id = retry ? 'wcSavePaused' : 'wcSaveBlocked';
    dialog.setAttribute('aria-label', 'Adventure saving paused');
    dialog.style.cssText = 'box-sizing:border-box;width:min(90vw,26rem);max-height:88vh;overflow:auto;padding:22px;background:#30292b;color:#f0e7da;border:1px solid #8b6e48;border-radius:14px';
    dialog.textContent = message + ' Use only one Wheel Child tab. Reloading discards unsaved changes.';
    function action(label, run) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.style.cssText = 'display:block;margin:14px auto 0;padding:10px 14px;min-height:44px';
      button.onclick = run;
      dialog.append(button);
      return button;
    }
    if (retry) {
      paused = dialog;
      const button = action('Retry save', async () => {
        if (button.disabled || paused !== dialog || !valid()) return;
        button.disabled = true;
        try {
          await retry();
          if (paused !== dialog || !valid()) return;
          paused = null;
          dialog.remove();
          for (const child of hidden) child.hidden = false;
          if (transitioning) location.reload();
        } catch {
          button.disabled = false;
          info.textContent = 'Still not confirmed. Keep this tab open. Retry when connected.';
        }
      });
    }
    const info = document.createElement('p');
    info.setAttribute('role','status');
    dialog.append(info);
    if (ownsDraft()) {
      const warning = document.createElement('p');
      warning.textContent = 'Optional private backup of adventure and reading data. No sign-in credentials or upload. Save to this device and keep private. This file won’t restore itself.';
      dialog.append(warning);
      action('Download private copy', () => {
        if (!ownsDraft()) { info.textContent = 'This copy changed or is unavailable. Keep this tab open.'; return; }
        try {
          const bytes = JSON.stringify(Object.fromEntries(keys.map(k=>[k,expected[k]])));
          const link = document.createElement('a');
          link.href = URL.createObjectURL(new Blob([bytes], {type:'application/json'}));
          link.download = 'wheel-child-private-'+Date.now()+'.json';
          dialog.append(link);
          link.click();
          link.remove();
          setTimeout(()=>URL.revokeObjectURL(link.href),60000);
          info.textContent = 'Check Files or Downloads for the private copy before reloading.';
        } catch { info.textContent = 'Download unavailable. Keep this tab open.'; }
      });
    } else info.textContent = 'Keep the original tab open if you need its progress. Do not clear browser data.';
    action('Reload this tab', () => {
      if (confirm('Reload and discard any unsaved changes? Cancel to keep this tab open.')) location.reload();
    });
    dialog.oncancel = e => e.preventDefault();
    document.body.append(dialog);
    document.body.inert = false;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else {
      for (const child of document.body.children) if (child!==dialog && !child.hidden) { hidden.push(child); child.hidden=true; }
      dialog.open=true;
      dialog.style.cssText+=';position:fixed;top:12%;z-index:2147483647;display:block';
    }
    return false;
  }

  // Older WebKit without Web Locks: only an exclusive version upgrade wins.
  // Never wait to take over a blocked upgrade or rely on a heartbeat timeout.
  // Blocked upgrades cannot be cancelled until the original connection closes.
  // Do not enqueue more on Retry. The abandoned upgrade aborts on release.
  let blockedUpgrade;
  function legacyLock(resolve, attempt) {
    if (blockedUpgrade) return resolve('busy');
    function open(version) {
      let upgrading = false;
      let request;
      try { request = version ? indexedDB.open(name, version) : indexedDB.open(name); }
      catch { return resolve('storage'); }
      request.onblocked = () => { blockedUpgrade = request; resolve('busy'); };
      request.onerror = event => {
        event.preventDefault();
        if (blockedUpgrade === request) blockedUpgrade = null;
        resolve('storage');
      };
      request.onupgradeneeded = () => {
        if (attempt.done || stopped || leaving) request.transaction.abort();
        else upgrading = true;
      };
      request.onsuccess = () => {
        const db = request.result;
        if (attempt.done || stopped || leaving) return db.close();
        if (!upgrading) {
          const next = db.version + 1;
          db.close();
          if (version) resolve('busy');
          else open(next);
          return;
        }
        release = () => { db.onclose = null; db.close(); };
        db.onclose = () => { locked = false; stop(); };
        resolve('ok');
      };
    }
    open();
  }
  let pending, changedBoot = false, storageFailed = false;
  function releaseIdle() {
    if (owner || stopped || !locked) return;
    locked = false;
    release?.();
    release = null;
  }
  function acquire() {
    if (stopped || leaving) return Promise.resolve('closed');
    if (locked) return Promise.resolve(intact() ? 'ok' : 'closed');
    if (pending) return pending;
    pending = new Promise(resolve => {
      const attempt = {done:false};
      const timeout = setTimeout(() => finish('timeout'), 5000);
      function finish(result) {
        if (attempt.done) return;
        attempt.done = true;
        clearTimeout(timeout);
        if (result === 'ok') {
          locked = true;
          if (leaving || stopped) { release?.(); locked = false; result = 'closed'; }
          else try {
            // A different tab may have played while this page was signed out.
            // Bind the pre-hydration check now, and never reuse stale closures.
            for (const key of keys) {
              const value = localStorage.getItem(key);
              if (expected[key] !== value) changedBoot = true;
              expected[key] = value;
            }
          } catch { releaseIdle(); result = 'storage'; }
        }
        resolve(result);
      }
      try {
        if (storageFailed) return finish('storage');
        // Check write access before changing the shared sign-in session.
        const probe = name + '-probe-' + Math.random();
        for (const store of [localStorage, sessionStorage]) {
          store.setItem(probe, '1');
          store.removeItem(probe);
        }
        if (!navigator.locks?.request) return legacyLock(finish, attempt);
        navigator.locks.request(name, {ifAvailable:true}, lock => {
          if (attempt.done) return;
          if (!lock) return finish('busy');
          return new Promise(unlock => { release = unlock; finish('ok'); });
        }).catch(() => finish('storage'));
      } catch { finish('storage'); }
    }).finally(() => { pending = null; });
    return pending;
  }
  try {
    for (const key of keys) expected[key] = localStorage.getItem(key);
    sessionStorage.getItem('wc-cloud-loaded-account');
  } catch { storageFailed = true; }
  const boot = expected[active];
  function intact() {
    if (!locked || stopped || leaving) return false;
    try {
      if (keys.every(key => localStorage.getItem(key) === expected[key])) return true;
    } catch {}
    return stop();
  }
  function valid(id = expected[active]) {
    if (!owner || !intact()) return false;
    return (identity() === owner && expected[active] === id) || stop();
  }
  function write(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      expected[key] = value;
    } catch (error) { stop('Browser storage could not save your changes.'); throw error; }
  }
  let transitioning=false;
  function playing(id=boot){
    return !!boot&&!transitioning&&id===boot&&expected[active]===boot&&valid(boot);
  }
  function setItem(key, value) {
    if (paused || transitioning || !valid() || !keys.includes(key) || key===active) return false;
    // Delayed gameplay callbacks belong to the adventure loaded on this page.
    if (key!==registry && !playing() && !(key==='wc179-reading-library' && !boot)) return false;
    write(key, value);
    return true;
  }
  // A deliberate menu archive preserves the book even after leaving a hub.
  // Delayed gameplay saves are still rejected by playing().
  function archiveLibrary(bytes) {
    if (!paused && !transitioning && valid()) write('wc179-reading-library',bytes);
  }
  function hydrate(uid, getIdentity, snapshot) {
    if (!intact() || getIdentity() !== uid || owner) return stop();
    const id = snapshot[active];
    let profiles;
    try { profiles = JSON.parse(snapshot[registry]); } catch {}
    if (!Array.isArray(profiles) || profiles.some(p=>!p||typeof p.id!=='string'||!p.id)
      || new Set(profiles.map(p=>p.id)).size!==profiles.length
      || keys.some(k=>snapshot[k]!=null && typeof snapshot[k]!=='string')) return stop();
    if (id != null) {
      const matches = profiles.filter(p => p?.id === id);
      if (matches.length !== 1 || !snapshot[state] || keys.slice(2,-1).some(k=>(matches[0].data?.[k]??null)!==snapshot[k]))
        return stop('The active adventure does not match its saved copy. Do not edit it. Preserve both copies for review.');
    }
    // Classic scripts captured the registry before asynchronous authentication.
    // Never let those closures publish over a different restored account or save.
    const marker = 'wc-cloud-loaded-account';
    const guard = 'wc-save-reloading';
    if (changedBoot || sessionStorage.getItem(marker) !== uid || keys.some(k => expected[k] !== snapshot[k])) {
      if (sessionStorage.getItem(guard) === uid) return stop('The saved adventure changed again during loading.');
      sessionStorage.setItem(marker, uid);
      sessionStorage.setItem(guard, uid);
      for (const key of keys) write(key, snapshot[key]);
      location.reload();
      return false;
    }
    sessionStorage.removeItem(guard);
    owner = uid;
    identity = getIdentity;
    return true;
  }
  function enter(id, data, profiles) {
    if (paused || transitioning || !valid(null) || !id) return false;
    if (keys.slice(2,-1).some(k=>data[k]!=null && typeof data[k]!=='string'))
      return stop('The selected adventure has an invalid working copy.');
    transitioning=true;
    for (const key of keys.slice(2,-1)) write(key, data[key] ?? null);
    write(registry, profiles);
    write(active, id);
    return true;
  }
  function leave(id) {
    if (!paused && id && valid(id)) write(active, null);
  }
  function snapshot() {
    if (!valid()) throw Error('Adventure save paused.');
    return {...expected};
  }
  function signOut() {
    if (!valid()) return false;
    owner = null;
    stopped = true;
    return true;
  }
  function clearSignedOut() {
    if (leaving || !locked || owner || !stopped || !keys.every(k => expected[k] === localStorage.getItem(k))) return;
    for (const key of keys) write(key, key === registry ? '[]' : null);
  }
  window.addEventListener('storage', event => {
    if (locked && event.storageArea === localStorage && (event.key === null || keys.includes(event.key))) stop();
  });
  window.addEventListener('pagehide', () => {
    leaving = true;
    locked = false;
    release?.();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { leaving = false; if (owner || stopped) stop(); else location.reload(); }
  });
  return {acquire, releaseIdle, pause, paused:()=>!!paused, valid, playing, archiveLibrary, hydrate, enter, leave, snapshot, signOut, clearSignedOut, stop,
    available: intact, setItem, removeItem: key => setItem(key, null)};
})();
