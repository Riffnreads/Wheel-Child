// Run only against a loopback emulator with the full 289, 290 or 292 rules candidate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {initializeTestEnvironment, assertFails, assertSucceeds} = require('@firebase/rules-unit-testing');
const {doc, getDocFromServer, setDoc, updateDoc, runTransaction} = require('firebase/firestore');
const care = require('../scripts/shared-companion-care.js');

const endpoint = /^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(endpoint && process.argv[2], 'Use a loopback emulator and pass the complete Deployment 289, 290 or 292 rules.');
const rules = fs.readFileSync(process.argv[2], 'utf8');
assert([
  '8a3443e686339fe5487021a68747d51d3ab66c042b022896aa8bff011a714d63',
  '3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
  '2de10c925e656032ca9ea3a4ea48f8d9c35c5f41df6b5e29266716ad6f6bfac9'
].includes(createHash('sha256').update(rules).digest('hex')), 'Use a complete reviewed rules file.');
const id = 'host_evolution';
const group = 'wcGroups/' + id;
const pointer = group + '/companionCare/_current';
const legacy = group + '/companion/current';
const ledger = group + '/companionCare/kitten';
const snapshot = {species:'cat', name:'Kitten', stage:0, xp:0, level:1, happiness:95};
const initial = {...snapshot, careId:'kitten', tokens:0, careXP:0};
const evolution = {progress:1.5, completed:3, eligible:2};
const source = {id:'kitten', happiness:95};
const get = (db,path) => getDocFromServer(doc(db,path));
const set = (db,path,body) => setDoc(doc(db,path),body);
const publish = (db,uid,data) => care.service({db,doc,runTransaction,user:()=>uid}).publish(id,uid,data,source,()=>true);

(async()=>{
  const env=await initializeTestEnvironment({
    projectId:'demo-wheel-child-287',firestore:{rules,host:'127.0.0.1',port:Number(endpoint[1])}
  });
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      await set(db,group,{hostId:'host',name:'Companion evolution fixture',memberIds:['host','reader','uninvited']});
      await set(db,'wcBuddyInvites/'+id+'_reader',{groupId:id,fromId:'host',toId:'reader',status:'accepted'});
    });
    const dbFor=uid=>env.authenticatedContext(uid).firestore();
    const host=dbFor('host'),reader=dbFor('reader');
    await assertSucceeds(set(host,legacy,snapshot));
    assert.equal((await assertSucceeds(get(reader,legacy))).data().evolution,undefined);
    assert.equal(await publish(host,'host',initial),true);
    assert.deepEqual((await assertSucceeds(get(reader,pointer))).data(),initial);
    const careBefore=(await get(host,ledger)).data();
    assert.equal(await publish(host,'host',{...initial,evolution}),true);
    assert.deepEqual((await assertSucceeds(get(reader,pointer))).data().evolution,evolution);
    assert.deepEqual((await get(reader,ledger)).data(),careBefore);
    assert.equal((await get(reader,legacy)).data().evolution,undefined);
    await assertFails(updateDoc(doc(host,legacy),{evolution}));
    await assertFails(updateDoc(doc(host,ledger),{evolution}));

    for(const malformed of [
      null, [], {}, {completed:3}, {progress:'1.5'}, {progress:NaN}, {progress:Infinity},
      {progress:-0.5}, {progress:1000001}, {progress:1,completed:-1},
      {progress:1,completed:1.5}, {progress:1,completed:null}, {progress:1,eligible:'2'},
      {progress:1,eligible:1000001}, {progress:1,bookTitle:'Private fixture'},
      {progress:1,completed:3,eligible:2,privateProfile:'Private fixture'}
    ]) await assertFails(updateDoc(doc(host,pointer),{evolution:malformed}));
    assert.deepEqual((await get(reader,pointer)).data().evolution,evolution);
    await assertFails(updateDoc(doc(reader,pointer),{evolution:{progress:2}}));
    for(const db of [env.unauthenticatedContext().firestore(),dbFor('outside'),dbFor('uninvited')]){
      await assertFails(get(db,pointer));
      await assertFails(updateDoc(doc(db,pointer),{evolution}));
    }
    assert.equal(await publish(host,'host',{...initial,stage:1,evolution:{progress:2}}),true);
    const reopened=(await assertSucceeds(get(dbFor('reader'),pointer))).data();
    assert.equal(reopened.stage,1);
    assert.deepEqual(reopened.evolution,{progress:2});
    // A previous host may still replace the snapshot using the original fields.
    await assertSucceeds(set(host,pointer,{...initial,stage:1}));
    assert.equal((await get(reader,pointer)).data().evolution,undefined);
    await assertSucceeds(updateDoc(doc(host,group),{memberIds:['host','uninvited']}));
    await assertFails(get(reader,pointer));
    await assertFails(updateDoc(doc(reader,pointer),{evolution}));
    console.log('Evolution rules passed: legacy and optional snapshots, host publish, accepted read/reopen, 16 invalid shapes, 9 permission denials, 2 schema-boundary denials, unchanged care ledger.');
  } finally {
    await env.cleanup();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
