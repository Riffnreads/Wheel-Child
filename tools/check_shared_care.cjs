// Local production-function regression. Transactions retry on read conflicts;
// the browser fixture separately exercises the hosted and joined entry points.
const assert = require('node:assert/strict');
const care = require('../scripts/shared-companion-care.js');

const group = 'host_p';
const root = 'wcGroups/' + group;
const current = root + '/companion/current';
const pointer = root + '/companionCare/_current';
const ledger = root + '/companionCare/c1';
const users = ['host', 'reader', 'admin', 'fourth', 'fifth'];
const now = 1800000000000;
const invitation = id => 'wcBuddyInvites/' + group + '_' + id;
const docs = new Map([
  [root, {hostId: 'host', memberIds: users, roles: {admin: 'admin'}}],
  ...users.slice(1).map(uid => [invitation(uid), {status: 'accepted', groupId: group, fromId: uid === 'reader' ? 'admin' : 'host', toId: uid}])
]);
const versions = new Map();
const writes = [];
let rejected = false;
let retries = 0;

async function runTransaction(_db, callback) {
  for (;;) {
    const reads = new Map(), changes = new Map();
    const result = await callback({
      async get(path) {
        reads.set(path, versions.get(path));
        return {data: () => structuredClone(docs.get(path))};
      },
      set(path, data) {changes.set(path, structuredClone(data));}
    });
    if (rejected) {
      rejected = false;
      throw Error('offline');
    }
    if ([...reads].some(([path, version]) => versions.get(path) !== version)) {
      retries++;
      continue;
    }
    for (const [path, data] of changes) {
      writes.push(path);
      docs.set(path, data);
      versions.set(path, (versions.get(path) ?? 0) + 1);
    }
    return result;
  }
}

const source = {id: 'c1', happiness: 93, happinessUpdated: now, care: {}, careHappiness: {}};
const base = {name: 'Tide', species: 'otter', stage: 1, xp: 97, level: 1, tokens: 7, careId: 'c1', careXP: 0, happiness: 93};
const client = (user, clock = () => now) => care.service({
  doc: (_db, ...keys) => keys.join('/'), db: {}, runTransaction,
  user: typeof user === 'function' ? user : () => user,
  now: clock
});

(async () => {
  const host = client('host'), reader = client('reader');
  assert(await host.publish(group, 'host', base, source, () => true));
  await host.publish(group, 'host', base, source, () => true);
  assert.deepEqual(writes, [ledger, pointer, current], 'unchanged publish does not write');
  assert.deepEqual(Object.keys(docs.get(current)).sort(), ['happiness','level','name','species','stage','xp']);
  // A 286 host can replace the six-field snapshot without clobbering 287 care.
  docs.set(current, {...docs.get(current), happiness: 100});
  assert.equal(docs.get(pointer).careId, 'c1');
  assert.equal(care.project(base, docs.get(ledger)).happiness, 93);

  const simultaneous = await Promise.all([
    host.mutate(group, 'c1', 'pet'), reader.mutate(group, 'c1', 'pet')
  ]);
  assert(retries > 0);
  assert.deepEqual(simultaneous.map(r => r.xp).sort((a, b) => a - b), [0, 5]);
  assert.equal(docs.get(ledger).earned, 5);
  assert.equal(care.project(base, docs.get(ledger)).happiness, 96, 'both readers earn the existing four-reader gain');
  assert.deepEqual(care.project(base, docs.get(ledger)), {...base, xp: 2, level: 2, tokens: 17,
    happiness: 96, happinessUpdated: now, careXP: 5});
  assert.equal(await reader.mutate(group, 'c1', 'pet'), null);
  const beforeRetry = writes.length;
  rejected = true;
  await assert.rejects(reader.mutate(group, 'c1', 'feed'), /offline/);
  assert.equal(writes.length, beforeRetry);
  assert.equal((await reader.mutate(group, 'c1', 'feed')).xp, 15);
  assert.equal((await client('admin').mutate(group, 'c1', 'play')).xp, 10);
  assert.equal(await reader.mutate(group, 'c1', 'feed'), null);
  const beforeCooldown = client('reader', () => now + care.rules.feed.ms - 1);
  const afterCooldown = client('reader', () => now + care.rules.feed.ms);
  assert.equal(await beforeCooldown.mutate(group, 'c1', 'feed'), null);
  assert.equal((await afterCooldown.mutate(group, 'c1', 'feed')).xp, 15);
  const latest = structuredClone(docs.get(ledger));
  await host.publish(group, 'host', base, source, () => true);
  assert.deepEqual(docs.get(ledger), latest, 'host publish cannot undo newer care');
  const checkpoint = care.project(base, latest);
  await host.publish(group, 'host', checkpoint, source, () => true);
  assert.equal(care.project(checkpoint, docs.get(ledger)).tokens, checkpoint.tokens);
  await assert.rejects(client('outsider').mutate(group, 'c1', 'feed'), /Membership/);
  docs.set(invitation('fourth'), {...docs.get(invitation('fourth')), groupId: 'other'});
  await assert.rejects(client('fourth').mutate(group, 'c1', 'pet'), /Membership/);
  docs.set(invitation('fifth'), {...docs.get(invitation('fifth')), status: 'pending'});
  await assert.rejects(client('fifth').mutate(group, 'c1', 'pet'), /Membership/);
  docs.get(root).memberIds = users.filter(uid => uid !== 'reader');
  await assert.rejects(reader.mutate(group, 'c1', 'feed'), /Membership/);

  const switched = {...base, careId: 'c2'};
  await host.publish(group, 'host', switched, {...source, id: 'c2'}, () => true);
  await assert.rejects(host.mutate(group, 'c1', 'feed'), /changed/);
  await host.publish(group, 'host', base, source, () => true);
  assert.deepEqual(docs.get(ledger), latest, 'switching back retains the original ledger');
  let authenticated = 'host';
  const change = client(() => authenticated).mutate(group, 'c1', 'feed');
  authenticated = 'admin';
  await assert.rejects(change, /Membership/);

  for (const [action, rule] of Object.entries(care.rules)) {
    const initial = care.seed({...source, happiness: 70, happinessUpdated: now - 86400000}, 'host', now);
    for (const count of [2, 3, 4, 5]) {
      const outcome = care.apply(initial, 'reader', action, now, count);
      assert.equal(outcome.state.happiness, (60 + rule.happy[Math.min(4, count) - 1]) * 8640000);
      assert.equal(outcome.xp, rule.xp);
      assert.equal(care.apply(outcome.state, 'reader', action, now + rule.ms - 1, count), null);
      assert.equal(care.apply(outcome.state, 'reader', action, now + rule.ms, count).xp, rule.xp);
    }
  }
  const legacy = care.seed({...source, care:{pet: now - 500}, careHappiness:{'pet:buddy1': now - 500}}, 'host', now);
  assert.equal(care.apply(legacy, 'host', 'pet', now, 2), null);
  assert.equal(care.apply(legacy, 'reader', 'pet', now, 2).xp, 0);
  console.log('Shared care transaction, permissions, concurrency, XP/tokens, decay, cooldowns, retry and creature-switch fixtures passed.');
})().catch(error => {console.error(error);process.exitCode = 1;});
