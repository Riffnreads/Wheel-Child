const assert = require('node:assert/strict');
const plan = require('./plan-opening.cjs');

const updateTime = '2026-12-28T01:00:00.123456Z';
const group = {approved:true,group:'crew',opening:315,hostSave:'host',
  creatures:[{id:'otter',xp:95,careAt:5,readAt:10},{id:'wolf',xp:215,careAt:10,readAt:0}],
  observed:['wcGroups/crew','wcGroups/crew/companionCare/_current','wcGroups/crew/companionCare/otter',
    'wcGroups/crew/companionCare/wolf','wcGroups/crew/readingRewards/otter','wcGroups/crew/readingRewards/wolf',
    'users/host/adventures/main'].map(path=>({path,updateTime:path.endsWith('readingRewards/wolf')?null:updateTime}))};
const solo = {approved:true,uid:'solo',opening:410,
  observed:[{path:'users/solo/adventures/main',updateTime}],
  adventures:[{adventure:'library',activeCreature:'cat',opening:410,creatures:[{id:'cat',xp:470,care:{pet:42,play:0,feed:0}}],
  booksReviewed:true,books:[{title:'First / Read',pages:90,start:0,position:45000,peak:67500,marks:3,
    started:'2026-12-27T01:00:00Z',done:false},{title:'Past read',pages:90,start:0,position:90000,peak:90000,
    marks:4,started:'2026-12-27T01:00:00Z',done:true}]}]};
const result = plan([group,solo]);
assert.deepEqual(result.map(row=>[row.scope,row.opening,row.creates.length]),[['g~crew',315,3],['s~solo',410,5]]);
assert(result.flatMap(row=>row.creates).every(create=>create.currentDocument.exists===false));
assert.deepEqual(result[0].conditions.find(row=>row.verify.endsWith('readingRewards/wolf')).currentDocument,{exists:false});
assert.equal(result[0].conditions[0].currentDocument.updateTime,updateTime);
assert.equal(result[1].creates[0].data.stage,'closed');
assert.equal(result[1].creates[3].path,'wcWardrobeWallets/s~solo/books/library~b~first %2f read');
assert.equal(result[1].creates[3].data.marks,3);
assert.equal(result[1].creates[4].data.done,true);
assert.throws(()=>plan([{...solo,adventures:[{...solo.adventures[0],booksReviewed:false}]}]));
assert.throws(()=>plan([{...solo,adventures:[{...solo.adventures[0],books:[{...solo.adventures[0].books[0],marks:2}]}]}]));
assert.throws(()=>plan([{...solo,approved:false}]));
assert.throws(()=>plan([{...group,unresolved:true}]));
assert.throws(()=>plan([{...group,observed:group.observed.slice(1)}]));
assert.throws(()=>plan([{...solo,observed:[{path:solo.observed[0].path,updateTime:null}]}]));
assert.throws(()=>plan([solo,solo]));
assert.throws(()=>plan([{...solo,opening:-1}]));
console.log('Opening dry run: 315 shared and 410 Solo preserved with precise source versions, missing-ledger verification and create-only writes. Unapproved, unresolved, missing, duplicate and invalid inputs rejected.');

const owner = 'cutover-owner';
const review = id=>({id:'s~'+owner+'~'+id,owner,approved:true,updateTime:'2026-12-28T00:00:00.100Z'});
const capacity = plan.planCapacity(owner,[review('approved-legacy')]);
assert.deepEqual(capacity.data.slots,{s0:'s~cutover-owner~approved-legacy'});
assert.deepEqual(capacity.currentDocument,{exists:false});
assert.throws(()=>plan.planCapacity(owner,Array.from({length:11},(_,i)=>review('scope-'+i))),/exceeds/);
console.log('Owner-reviewed imported wallets occupy the same active capacity slots. Full accounts stop at dry run.');
