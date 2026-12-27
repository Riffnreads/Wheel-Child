// Run only against a loopback Firestore emulator with a demo Firebase project.
// Usage: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/check_shared_care_rules.cjs <merged.rules>
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const endpoint = /^(127\.0\.0\.1|localhost):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
if (!endpoint || !process.argv[2]) {
  console.error('Requires a loopback Firestore emulator and the complete merged rules file.');
  process.exit(2);
}

const rules = fs.readFileSync(process.argv[2], 'utf8');
const requiresAcceptedLegacyRead = [
  '3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
  '2de10c925e656032ca9ea3a4ea48f8d9c35c5f41df6b5e29266716ad6f6bfac9'
].includes(createHash('sha256').update(rules).digest('hex'));
const {initializeTestEnvironment, assertSucceeds, assertFails} = require('@firebase/rules-unit-testing');
const {doc, getDoc, setDoc, getDocs, collection, updateDoc, deleteDoc, runTransaction} = require('firebase/firestore');
const care = require('../scripts/shared-companion-care.js');
const group = 'host_buddy';
const root = 'wcGroups/' + group;
const current = root + '/companion/current';
const pointer = root + '/companionCare/_current';
const ledger = root + '/companionCare/otter';
const prototype = {species: 'otter', name: 'Tide', stage: 1, xp: 97, level: 1, happiness: 93};
const projection = {...prototype, careId: 'otter', careXP: 0, tokens: 7};
const roster = {hostId: 'host', name: 'Fixture', memberIds: ['host','reader','admin','noinvite'],
  roles: {admin: 'admin'}, adminPermissions: {admin: {invite: true}}};
const factory = (db, uid) => care.service({doc, db, runTransaction, user: () => uid});

(async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-wheel-child-287',
    firestore: {host: endpoint[1], port: Number(endpoint[2]), rules}
  });
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await setDoc(doc(db, root), roster);
      for (const uid of ['reader', 'admin']) {
        await setDoc(doc(db, 'wcBuddyInvites', group + '_' + uid), {
          groupId: group, fromId: uid === 'reader' ? 'admin' : 'host', toId: uid, status: 'accepted'
        });
      }
    });
    const dbFor = uid => env.authenticatedContext(uid).firestore();
    const host = dbFor('host'), reader = dbFor('reader'), admin = dbFor('admin');
    const outsider = dbFor('outsider'), noinvite = dbFor('noinvite');
    const anonymous = env.unauthenticatedContext().firestore();
    const read = (db, path) => getDoc(doc(db, path));
    const write = (db, path, data) => setDoc(doc(db, path), data);
    await assertSucceeds(write(host, current, prototype));
    await assertSucceeds(read(reader, current));
    if (requiresAcceptedLegacyRead) await assertFails(read(noinvite, current));
    else await assertSucceeds(read(noinvite, current));
    await assertFails(write(reader, current, prototype));
    await assertFails(write(host, current, projection)); // Legacy schema is still exact.
    const source = {id: 'otter', happiness: 93, happinessUpdated: Date.now()};
    await assertSucceeds(factory(host, 'host').publish(group, 'host', projection, source, () => true));
    await assertSucceeds(write(host, current, {...prototype, happiness: 100}));
    assert.equal((await read(reader, pointer)).data().careId, 'otter');
    for (const db of [outsider, anonymous, noinvite]) {
      await assertFails(read(db, pointer));
      await assertFails(read(db, ledger));
    }
    await assertFails(getDocs(collection(reader, root + '/companionCare')));
    await assertFails(write(reader, pointer, projection));
    await assertFails(updateDoc(doc(host, pointer), {careXP: 1}));
    await assertFails(deleteDoc(doc(host, ledger)));

    const initial = (await read(reader, ledger)).data();
    const now = Date.now();
    const pet = care.apply(initial, 'reader', 'pet', now, roster.memberIds.length).state;
    await assertFails(write(reader, ledger, {...pet, earned: pet.earned + 1}));
    await assertFails(write(reader, ledger, {...pet, happiness: 864000000}));
    await assertFails(write(reader, ledger, {...pet, at: now + 3600000}));
    await assertFails(write(reader, ledger, care.apply(initial, 'admin', 'pet', now, roster.memberIds.length).state));

    await assertSucceeds(factory(reader, 'reader').mutate(group, 'otter', 'pet'));
    await assertSucceeds(factory(admin, 'admin').mutate(group, 'otter', 'pet'));
    const state = (await read(reader, ledger)).data();
    assert.equal(state.earned, 5);
    assert.equal(await factory(reader, 'reader').mutate(group, 'otter', 'pet'), null);
    await assertSucceeds(updateDoc(doc(host, root), {memberIds: roster.memberIds.filter(uid => uid !== 'reader')}));
    await assertFails(read(reader, pointer));
    await assertFails(read(reader, ledger));
    await assertFails(write(reader, ledger, care.apply(state, 'reader', 'feed', Date.now(), 3).state));
    console.log('Merged Firestore rules emulator role, schema, reward, cooldown and revocation checks passed.');
  } finally {
    await env.cleanup();
  }
})().catch(error => {console.error(error);process.exitCode = 1;});
