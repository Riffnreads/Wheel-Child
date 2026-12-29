(() => {
  'use strict';

  const stableId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
  const stageIndex = value => Number.isInteger(value) && value >= 0 && value <= 4 ? value : 0;

  function connect({db, doc, getDocFromServer, onSnapshot, runTransaction, user}) {
    const ref = (uid, group, creature) => doc(db, 'wcGroups', group, 'evolutionReveals', uid, 'companions', creature);
    const pointer = group => doc(db, 'wcGroups', group, 'companionCare', '_current');
    const valid = (uid, group, creature) => !!uid && uid === user() && stableId.test(group) && stableId.test(creature);

    async function read(uid, group, creature) {
      if (!valid(uid, group, creature)) return 0;
      const snapshot = await getDocFromServer(ref(uid,group,creature));
      return uid === user() ? stageIndex(snapshot.data()?.stage) : 0;
    }

    function watch(uid, group, creature, draw, fail) {
      return onSnapshot(ref(uid,group,creature), {includeMetadataChanges:true}, snapshot => {
        if (valid(uid,group,creature) && !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          draw(stageIndex(snapshot.data()?.stage));
          void window.wcCollectionsPersistence?.observeBuddy(uid,group,creature);
        }
      }, fail);
    }

    async function reveal(uid, group, creature, from, current) {
      if (!valid(uid,group,creature) || !current()) throw Error('This companion is no longer selected.');
      const perform = (withDiscovery) => runTransaction(db, async tx => {
        const record = ref(uid,group,creature);
        const active = (await tx.get(pointer(group))).data();
        const shown = stageIndex((await tx.get(record)).data()?.stage);
        if (!valid(uid,group,creature) || !current() || active?.careId !== creature) {
          throw Error('This companion is no longer selected.');
        }
        if (shown > from) return {stage:shown,animate:false};
        const next = from + 1;
        if (shown !== from || next > stageIndex(active.stage)) throw Error('This evolution is not unlocked yet.');
        const remember = withDiscovery
          ? await window.wcCollectionsPersistence.prepareBuddy(tx,uid,group,creature,active,next) : null;
        if (!valid(uid,group,creature) || !current()) throw Error('This companion is no longer selected.');
        tx.set(record,{stage:next});
        remember?.();
        return {stage:next,animate:true};
      });
      // Discovery is optional until its cumulative rules are approved. A
      // missing rule or a proof that becomes stale during the transaction
      // must never stop the ordinary reveal or replay its animation.
      if (!window.wcCollectionsPersistence) return perform(false);
      try { return await perform(true); }
      catch (error) {
        if (error.code !== 'permission-denied') throw error;
        if (!current() || !valid(uid,group,creature)) throw error;
        return perform(false);
      }
    }
    return {read,watch,reveal};
  }

  function control({button, scene, repaint, feedback}) {
    let selection, stop, cancel, shown = 0, receipt, pending = false;

    function close() {
      const unsubscribe=stop,abort=cancel;
      stop = cancel = selection = receipt = undefined;
      shown = 0;
      pending = false;
      button.hidden = true;
      unsubscribe?.();
      abort?.();
    }

    function same(next) {
      return selection && ['uid','group','creature'].every(field => selection[field] === next[field]);
    }

    function stageFor(next) {
      return same(next) ? Math.min(shown,stageIndex(next.unlocked)) : 0;
    }

    function sync(next) {
      const store = window.wcBuddyEvolutionReveal;
      if (!next || !store || !next.uid || !stableId.test(next.group) || !stableId.test(next.creature)) {
        close();
        return 0;
      }
      if (!same(next)) {
        close();
        selection = next;
        const identity = next;
        stop = store.watch(next.uid,next.group,next.creature,stage => {
          if (selection !== identity || !identity.current()) return;
          receipt = Math.max(receipt ?? 0,stage);
          if (!pending) shown = receipt;
          repaint();
        }, () => {
          if (selection !== identity) return;
          receipt = undefined;
          repaint();
        });
      } else {
        selection.unlocked = next.unlocked;
      }
      button.hidden = receipt === undefined || stageIndex(next.unlocked) <= shown;
      button.disabled = pending;
      return stageFor(next);
    }

    button.textContent = 'Evolve';
    button.addEventListener('click', async () => {
      const selected = selection;
      if (!selected?.current() || pending || button.hidden || receipt === undefined) return;
      const current = () => selection === selected && selected.current();
      pending = true;
      button.disabled = true;
      const finish = () => {
        if (!current()) return;
        pending = false;
        cancel = undefined;
        shown = receipt ?? shown;
        repaint();
      };
      try {
        const result = await window.wcBuddyEvolutionReveal.reveal(selected.uid,selected.group,selected.creature,shown,current);
        if (!current()) return;
        receipt = Math.max(receipt ?? 0,result.stage);
        const unveil = () => {
          if (!current()) return;
          shown = result.stage;
          repaint();
        };
        if (result.animate && window.WheelChildEvolution) {
          cancel = window.WheelChildEvolution.play(scene,{
            species:selected.species,from:shown,to:result.stage,current
          },unveil,finish);
        } else {
          finish();
        }
      } catch (error) {
        if (current()) {
          feedback.textContent = error.message;
          finish();
        }
      }
    });

    return {sync,close,stageFor};
  }

  const api = {connect,control};
  if (typeof module === 'object') module.exports = api;
  else window.WheelChildBuddyReveal = api;
})();
