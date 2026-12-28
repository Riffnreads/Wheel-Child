const assert = require('node:assert/strict');
const plan = require('./plan-opening.cjs');

const updateTime = '2026-12-28T01:00:00.123456Z';
const group = {approved:true,group:'crew',opening:315,hostSave:'host',
  creatures:[{id:'otter',xp:95,careAt:5,readAt:10},{id:'wolf',xp:215,careAt:10,readAt:0}],
  observed:['wcGroups/crew','wcGroups/crew/companionCare/_current','wcGroups/crew/companionCare/otter',
    'wcGroups/crew/companionCare/wolf','wcGroups/crew/readingRewards/otter','wcGroups/crew/readingRewards/wolf',
    'users/host/adventures/main'].map(path=>({path,updateTime:path.endsWith('readingRewards/wolf')?null:updateTime}))};
const solo = {approved:true,uid:'solo',adventure:'library',opening:410,
  creatures:[{id:'cat',xp:470,care:{pet:42,play:0,feed:0}}],
  observed:[{path:'users/solo/adventures/main',updateTime}]};
const result = plan([group,solo]);
assert.deepEqual(result.map(row=>[row.scope,row.opening,row.creates.length]),[['g~crew',315,3],['s~solo~library',410,2]]);
assert(result.flatMap(row=>row.creates).every(create=>create.currentDocument.exists===false));
assert.deepEqual(result[0].conditions.find(row=>row.verify.endsWith('readingRewards/wolf')).currentDocument,{exists:false});
assert.equal(result[0].conditions[0].currentDocument.updateTime,updateTime);
assert.equal(result[1].creates[0].data.stage,'closed');
assert.throws(()=>plan([{...solo,approved:false}]));
assert.throws(()=>plan([{...group,unresolved:true}]));
assert.throws(()=>plan([{...group,observed:group.observed.slice(1)}]));
assert.throws(()=>plan([{...solo,observed:[{path:solo.observed[0].path,updateTime:null}]}]));
assert.throws(()=>plan([solo,solo]));
assert.throws(()=>plan([{...solo,opening:-1}]));
console.log('Opening dry run: 315 shared and 410 Solo preserved with precise source versions, missing-ledger verification and create-only writes. Unapproved, unresolved, missing, duplicate and invalid inputs rejected.');
