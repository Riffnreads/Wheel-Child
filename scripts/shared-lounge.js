/* The Lounge stores shared titles, replies, votes and notices separately. */
(function () {
  'use strict';
  const general = 'general-lounge';
  const reviews = 'reviews';
  const byAge = (a, b) => (a.created?.toMillis() || 0) - (b.created?.toMillis() || 0) || a.id.localeCompare(b.id);

  function connect(api, group, uid, current) {
    const {db, doc, collection, query, orderBy, limit, onSnapshot, runTransaction, serverTimestamp} = api;
    const root = ['wcGroups', group];
    const ref = (...p) => doc(db, ...root, ...p);
    const list = (...p) => collection(db, ...root, ...p);
    const thread = (space, id) => ref('loungeSpaces', space, 'threads', id);
    const notice = space => ref('loungeNotices', space);
    const spaceRef = space => ref('loungeSpaces', space);
    const watched = (queryRef, draw, fail) => onSnapshot(queryRef, result =>
      draw(result.docs.map(item => ({...item.data(), id: item.id}))), fail);
    const watchDoc = (docRef, draw, fail) => onSnapshot(docRef, result => draw(result.data()), fail);
    const run = operation => runTransaction(db, async transaction => {
      if (!current()) throw Error('Reopen this Buddy Read to continue.');
      return operation(transaction);
    });
    const makeThread = fields => ({
      author: uid, created: serverTimestamp(), locked: false, archived: false,
      deleted: false, closed: false, revision: 0, round: 0, options: [], chapter: 0, ...fields
    });
    const amend = (transaction, address, before, fields) =>
      transaction.update(address, {...fields, revision: before.revision + 1});

    return {
      watchThreads: (space, draw, fail) => watched(list('loungeSpaces', space, 'threads'), draw, fail),
      watchOrder: (space, draw, fail) => watchDoc(spaceRef(space), value => draw(value?.order || []), fail),
      watchNotice: (space, draw, fail, serverOnly = false) => serverOnly
        ? onSnapshot(notice(space), {includeMetadataChanges:true}, snapshot => {
          if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) draw(snapshot.data());
        }, fail)
        : watchDoc(notice(space), draw, fail),
      watchReplies: (space, id, size, draw, fail) => watched(
        query(list('loungeSpaces', space, 'threads', id, 'replies'), orderBy('created', 'desc'), limit(size)), draw, fail),
      watchVote: (space, id, draw, fail) => watchDoc(
        ref('loungeSpaces', space, 'threads', id, 'votes', uid), draw, fail),
      watchVotes: (space, id, draw, fail) => watched(list('loungeSpaces', space, 'threads', id, 'votes'), draw, fail),
      create(space, fields) {
        const id = crypto.randomUUID();
        return run(tx => tx.set(thread(space, id), makeThread(fields)));
      },
      chapters(space, size) {
        return run(async tx => {
          const address = spaceRef(space);
          const before = (await tx.get(address)).data() || {};
          const first = (before.chapter || 0) + 1;
          if (first + size - 1 > 10000) throw Error('Chapter numbers cannot exceed 10,000.');
          tx.set(address, {...before, chapter: first + size - 1});
          for (let chapter = first; chapter < first + size; chapter += 1) {
            tx.set(thread(space, 'chapter-' + chapter), makeThread({title: 'Chapter ' + chapter, kind: 'discussion', chapter}));
          }
        });
      },
      change(space, items, fields) {
        return run(async tx => {
          const records = await Promise.all(items.map(item => tx.get(thread(space, item.id))));
          for (const [i, record] of records.entries()) {
            const before = record.data();
            if (!before || before.revision !== items[i].revision) throw Error('This thread changed. Try again from the updated Lounge.');
            amend(tx, record.ref, before, fields);
          }
        });
      },
      move(space, ordered, source, destination, suppliedOrder) {
        const ids = [...ordered];
        const from = ids.indexOf(source), to = ids.indexOf(destination);
        if (from < 0 || to < 0 || from === to) return Promise.resolve();
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        return run(async tx => {
          const address = spaceRef(space);
          const old = (await tx.get(address)).data() || {};
          if (JSON.stringify(old.order || []) !== JSON.stringify(suppliedOrder)) throw Error('Thread order changed. Try again from the updated Lounge.');
          tx.set(address, {...old, order: ids});
        });
      },
      reply(space, id, fields) {
        const replyId = crypto.randomUUID();
        return run(async tx => {
          const address = thread(space, id);
          const before = (await tx.get(address)).data();
          if (id === reviews && !before) {
            tx.set(address, makeThread({title: 'Completed / Final Thoughts', kind: 'review'}));
          } else if (!before || before.locked || before.archived || before.deleted) {
            throw Error('This discussion is no longer open.');
          }
          const throttle = ref('loungeReplyRate', uid);
          tx.set(throttle, {space, thread: id, reply: replyId, at: serverTimestamp()});
          tx.set(ref('loungeSpaces', space, 'threads', id, 'replies', replyId), {
            author: uid, created: serverTimestamp(), parent: '', rating: 0, spoiler: false, ...fields
          });
        });
      },
      vote(space, item, choice) {
        const ballot = ref('loungeSpaces', space, 'threads', item.id, 'votes', uid);
        return run(tx => choice === null ? tx.delete(ballot)
          : tx.set(ballot, {choice, round: item.round, created: serverTimestamp()}));
      },
      saveNotice(space, text, before) {
        return run(async tx => {
          const address = notice(space);
          const saved = (await tx.get(address)).data();
          if ((saved?.revision || 0) !== (before?.revision || 0)) throw Error('This announcement changed. Open the updated noticeboard.');
          tx.set(address, {text, author: uid, updated: serverTimestamp(), revision: (saved?.revision || 0) + 1});
        });
      }
    };
  }

  window.WheelChildLounge = {connect, general, reviews, byAge};
})();
