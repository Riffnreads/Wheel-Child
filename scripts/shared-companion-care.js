// The authoritative care ledger is separate from the host's private adventure save.
// Happiness uses integer units so JavaScript and Firestore rules agree exactly.
(() => {
  const units = 8640000;
  const rules = {
    pet: {ms: 14400000, xp: 5, happy: [4, 2.5, 2, 1.5]},
    play: {ms: 21600000, xp: 10, happy: [6, 4, 3, 2.5]},
    feed: {ms: 43200000, xp: 15, happy: [8, 5, 4, 3]}
  };
  const labels = {pet: 'Pet', play: 'Play', feed: 'Feed'};
  const target = cycle => Math.min(200, 100 + 25 * cycle);
  const tokenReward = bar => [10, 15, 25, 30, 35, 40, 45, 50][Math.min(7, Math.max(0, Math.floor(Number(bar) || 1) - 1))];

  function addReward(model, amount) {
    let {xp, cycle, tokens} = model;
    xp += amount;
    while (xp < 0 && cycle > 0) {
      tokens = Math.max(0, tokens - tokenReward(cycle));
      cycle--;
      xp += target(cycle);
    }
    xp = Math.max(0, xp);
    while (xp >= target(cycle)) {
      xp -= target(cycle);
      cycle++;
      tokens += tokenReward(cycle);
    }
    return {xp, cycle, tokens};
  }

  function seed(state, host, now) {
    const stamp = value => Math.max(0, Math.min(now, Math.floor(Number(value) || 0)));
    const cooldowns = key => Object.fromEntries(Object.keys(rules).map(action => [action, stamp(key(action))]));
    return {
      earned: 0,
      happiness: Math.round(Math.min(100, Math.max(0, (state.happiness ?? 100))) * units),
      updated: stamp(state.happinessUpdated) || now,
      xpAt: cooldowns(action => state.care?.[action]),
      happyAt: {[host]: cooldowns(action => state.careHappiness?.[action + ':buddy1'])},
      action: '', at: 0
    };
  }

  function availability(state, uid, action, now, count) {
    const rule = rules[action];
    const left = last => last ? Math.max(0, rule.ms - (now - last)) : 0;
    return {
      xp: left(state.xpAt[action]),
      happiness: left(state.happyAt[uid]?.[action]),
      // The existing rules saturate at four; the fifth reader uses that same tier.
      gain: rule.happy[Math.max(2, Math.min(4, count)) - 1]
    };
  }

  function decay(state, now) {
    return Math.max(0, state.happiness - Math.max(0, now - state.updated));
  }

  function apply(state, uid, action, now, count) {
    if (!Object.hasOwn(rules, action)) throw Error('Unknown care action.');
    const wait = availability(state, uid, action, now, count);
    if (wait.xp && wait.happiness) return null;
    const xp = wait.xp ? 0 : rules[action].xp;
    const before = decay(state, now);
    const happiness = Math.min(100 * units, before + (wait.happiness ? 0 : wait.gain * units));
    return {
      state: {
        earned: state.earned + xp,
        happiness,
        updated: Math.max(now, state.updated),
        xpAt: xp ? {...state.xpAt, [action]: now} : state.xpAt,
        happyAt: wait.happiness ? state.happyAt : {...state.happyAt, [uid]: {
          pet: 0, play: 0, feed: 0, ...state.happyAt[uid], [action]: now
        }},
        action, at: now
      },
      xp,
      happiness: Math.round((happiness - before) / units * 10) / 10
    };
  }

  function project(snapshot, state) {
    const progress = addReward({
      xp: snapshot.xp, cycle: snapshot.level - 1, tokens: snapshot.tokens
    }, Math.max(0, state.earned - snapshot.careXP));
    return {...snapshot, xp: progress.xp, level: progress.cycle + 1, tokens: progress.tokens,
      happiness: state.happiness / units, happinessUpdated: state.updated, careXP: state.earned};
  }

  function authorized(group, uid, invite, groupId) {
    return Array.isArray(group?.memberIds) && group.memberIds.includes(uid)
      && (group.hostId === uid || (invite?.groupId === groupId && invite.toId === uid
        && invite.status === 'accepted'));
  }

  // Firestore's authenticated BatchGet returns a server readTime even with an
  // empty field mask. Only the current reader's group is read for this clock.
  function serverClock(auth, request = fetch, monotonic = () => performance.now()) {
    let sample, generation = 0;
    const maxRoundTrip = 4000, reuseFor = 5000, expireAction = 18000, displayFor = 60000;
    const unavailable = () => new Error('Shared care could not check server time. Check your connection and try again.');
    function matching(group, uid, limit) {
      const elapsed = sample && monotonic() - sample.received;
      return sample && auth.currentUser === sample.user && sample.user.uid === uid && sample.group === group
        && elapsed >= 0 && elapsed <= limit;
    }
    function time(anchor) {
      // Advance from receipt. The full round trip is bounded, so this stays
      // slightly behind Firestore time instead of awarding an early cooldown.
      return anchor.server + Math.floor(monotonic() - anchor.received);
    }
    return {
      clear() { sample = undefined; generation++; },
      peek(group, uid) {return matching(group, uid, displayFor) ? time(sample) : null;},
      async action(group, uid) {
        const current = auth.currentUser, active = generation;
        if (!current || current.uid !== uid) throw unavailable();
        if (!matching(group, uid, reuseFor)) {
          const project = auth.app.options.projectId;
          const root = 'projects/' + project + '/databases/(default)/documents';
          const name = root + '/wcGroups/' + group;
          const controller = new AbortController();
          let timer;
          try {
            const token = await current.getIdToken();
            if (auth.currentUser !== current || active !== generation) throw unavailable();
            timer = setTimeout(() => controller.abort(),maxRoundTrip);
            const started = monotonic();
            const response = await request('https://firestore.googleapis.com/v1/' + root + ':batchGet',{
              method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
              body:JSON.stringify({documents:[name],mask:{fieldPaths:['careClockOnly']}}),
              cache:'no-store',redirect:'error',signal:controller.signal
            });
            if (!response.ok) throw unavailable();
            const rows = await response.json();
            const readTime = rows?.[0]?.readTime;
            const stamp = typeof readTime==='string' &&
              /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(readTime);
            const server = stamp && Date.parse(stamp[1]+'.'+(stamp[2]||'').slice(0,3).padEnd(3,'0')+'Z');
            const received = monotonic();
            if (rows?.length!==1 || rows[0]?.found?.name!==name || !Number.isFinite(server)
              || received<started || received-started>maxRoundTrip
              || auth.currentUser!==current || active!==generation) throw unavailable();
            sample = {user:current,group,server,received};
          } catch {
            throw unavailable();
          } finally { clearTimeout(timer); }
        }
        const anchor = sample;
        return {at:time(anchor), fresh:()=>{
          const elapsed = monotonic() - anchor.received;
          return auth.currentUser===current && active===generation && elapsed>=0 && elapsed<=expireAction;
        }};
      }
    };
  }

  function service({doc, db, runTransaction, user, now = Date.now, clock, newsStore = () => null}) {
    const group = id => doc(db, 'wcGroups', id);
    const current = id => doc(db, 'wcGroups', id, 'companion', 'current');
    const care = (id, creature) => doc(db, 'wcGroups', id, 'companionCare', creature);
    const pointer = id => care(id, '_current');
    const invite = (id, uid) => doc(db, 'wcBuddyInvites', id + '_' + uid);

    async function mutate(id, creature, action, isCurrent = () => true) {
      const uid = user();
      if (!uid) throw Error('Sign in to care for this companion.');
      if (!isCurrent() || user() !== uid) return null;
      // Check optional News alongside the existing server clock. Never let
      // a cold or unavailable feed delay ordinary care by more than 1s.
      const news = newsStore();
      let publish = Boolean(news);
      async function probeNews() {
        if (!news || news.enabled(uid)) return;
        let timer;
        try {
          await Promise.race([news.available(uid),
            new Promise(resolve => { timer = setTimeout(resolve, 1000); })]);
        } catch {} finally { clearTimeout(timer); }
      }
      // Reuse the original time on retries so one click cannot become a later action.
      const [reading] = await Promise.all([clock ? clock.action(id,uid) : {at:now(),fresh:()=>true}, probeNews()]);
      if (!isCurrent() || user() !== uid) return null;
      const {at} = reading;
      const ledgerVersion = state => JSON.stringify(state, (_key, value) =>
        value && typeof value === 'object'
          ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
          : value);
      let attemptedLedger, attached = false;
      const transact = (previousLedger, denied) => runTransaction(db, async tx => {
        attemptedLedger = undefined;
        if (!isCurrent() || user()!==uid) return null;
        if (!reading.fresh()) throw Error('The shared care request took too long. Try again when connected.');
        const membership = (await tx.get(group(id))).data();
        const accepted = membership?.hostId === uid ? null : (await tx.get(invite(id, uid))).data();
        if (user() !== uid || !authorized(membership, uid, accepted, id)) throw Error('Membership unavailable.');
        const active = (await tx.get(pointer(id))).data();
        if (active?.careId !== creature || !creature) throw Error('The active companion changed. Try again.');
        const ref = care(id, creature);
        const state = (await tx.get(ref)).data();
        if (!state || user() !== uid) throw Error('Shared care is unavailable.');
        if (!isCurrent()) return null;
        const version = ledgerVersion(state);
        if (denied && version === previousLedger) throw denied;
        const result = apply(state, uid, action, at, membership.memberIds.length);
        if (result) {
          if (!reading.fresh()) throw Error('The shared care request took too long. Try again when connected.');
          attemptedLedger = version;
          tx.set(ref, result.state);
          // A real ledger transition, not a positive reward or an animation,
          // is the evidence. Both writes commit or neither does.
          if (publish && news.enabled(uid)) {
            attached = true;
            news.care(tx, id, creature, uid, action, at);
          }
        }
        return result;
      });
      async function confirmed() {
        try {
          return await transact();
        } catch (error) {
          // Firestore can evaluate rules on a stale write before reporting a version
          // conflict. Retry once if an authorized re-read shows a changed ledger.
          if (error.code !== 'permission-denied' || attemptedLedger === undefined || user() !== uid) throw error;
          return transact(attemptedLedger, error);
        }
      }
      try { return await confirmed(); }
      catch (error) {
        // A disabled gate, an older rules deployment, or a denied optional row
        // must not prevent otherwise-authorized care. Keep the original action
        // time and all original membership, creature, and cooldown checks.
        if (!attached || error.code !== 'permission-denied' || !isCurrent() || user() !== uid) throw error;
        publish = false;
        return confirmed();
      }
    }

    async function publish(id, uid, snapshot, source, isCurrent, prepareSource) {
      return runTransaction(db, async tx => {
        const membership = (await tx.get(group(id))).data();
        if (membership?.hostId !== uid || !membership.memberIds?.includes(uid)) return false;
        const activeRef = pointer(id);
        const active = (await tx.get(activeRef)).data();
        const legacyRef = current(id);
        const legacy = (await tx.get(legacyRef)).data();
        const ref = care(id, source.id);
        const state = (await tx.get(ref)).data();
        const enrollment = await prepareSource?.(tx, id, source, state);
        if (user() !== uid || !isCurrent()) return false;
        if (active?.careId === source.id && active.careXP > snapshot.careXP) return false;
        const published = active?.careId === source.id && active.stage > snapshot.stage
          ? {...snapshot, stage:active.stage} : snapshot;
        if (!state && membership.memberIds.length < 2 && !enrollment?.early) return false;
        if (!state && snapshot.careXP) throw Error('Shared care ledger is unavailable.');
        if (state && snapshot.careXP > state.earned) throw Error('Shared care history is out of date.');
        const at = now();
        let nextState = state || seed(source, uid, at);
        if (state) {
          const happiness = decay(state, at);
          if (Math.round(happiness / units) !== Math.round(state.happiness / units)) {
            nextState = {...state, updated: at, happiness};
          }
        }
        if (nextState !== state) tx.set(ref, nextState);
        enrollment?.write?.();
        // Keep the six-field 286 snapshot writable by older hosts. The new pointer
        // carries the host checkpoint so an old client cannot detach the care ledger.
        const evolutionChanged = ['progress', 'completed', 'eligible'].some(
          key => active?.evolution?.[key] !== published.evolution?.[key]
        );
        if (evolutionChanged || Object.entries(published).some(([key, value]) => key !== 'evolution' && active?.[key] !== value)) {
          tx.set(activeRef, published);
        }
        const {species, name, stage, xp, level, happiness} = project(published, nextState);
        const presentation = {species, name, stage, xp, level, happiness: Math.round(happiness)};
        if (Object.entries(presentation).some(([key, value]) => legacy?.[key] !== value)) {
          tx.set(legacyRef, presentation);
        }
        return true;
      });
    }
    return {mutate, publish, care, current, pointer};
  }

  const api = {rules, labels, target, tokenReward, addReward, seed, availability, apply, project, authorized, serverClock, service};
  if (typeof module === 'object') module.exports = api;
  else window.wc287SharedCare = api;
})();
