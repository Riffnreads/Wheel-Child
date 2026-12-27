const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const f = require('firebase/firestore');
const care = require(process.env.WC_QA_MODULE || '../scripts/shared-companion-care.js');

const projectId = 'demo-wheel-child-287';
// Run only against a loopback emulator, with the exact 287, 289, 290 or 292 rules candidate.
// Set WC_QA_RELEASE_CONFLICT=1 and WC_QA_MODULE to the release module to reproduce the original race.
assert(process.argv[2], 'Pass the exact Deployment 287, 289, 290 or 292 rules candidate.');
const rules = fs.readFileSync(process.argv[2], 'utf8');
const checksum = crypto.createHash('sha256').update(rules).digest('hex');
assert([
  '9121675a422b1ffb5131025c37f75cca44acbc65a860a1ef5a324dd234a27d93',
  '8a3443e686339fe5487021a68747d51d3ab66c042b022896aa8bff011a714d63',
  '3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
  'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6'
].includes(checksum), 'Use the complete, reviewed rules file.');
const scopedMembership = ['3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d','e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6'].includes(checksum);
const endpoint = /^(127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(endpoint, 'Requires a loopback Firestore emulator.');
const unit = 8640000;
const presentation = {species:'otter', name:'Tide', stage:1, xp:97, level:1, happiness:60};
const initial = {...presentation, careId:'otter', careXP:0, tokens:7};
// Exercise the care rules with the new projection present as well as the old schema.
if (checksum !== '9121675a422b1ffb5131025c37f75cca44acbc65a860a1ef5a324dd234a27d93') {
  initial.evolution = {progress:2.5, completed:4, eligible:3};
}
const counts = {};
let section;
function record(kind) { counts[section] ??= {allowed:0, denied:0, state:0}; counts[section][kind]++; }
const allowed = async operation => { const value = await operation; record('allowed'); return value; };
const denied = async operation => { await assertFails(operation); record('denied'); };
const equal = (actual,expected) => { assert.deepEqual(actual,expected); record('state'); };
const root = id => 'wcGroups/' + id;
const legacy = id => root(id) + '/companion/current';
const pointer = id => root(id) + '/companionCare/_current';
const ledger = (id, creature='otter') => root(id) + '/companionCare/' + creature;
const invitation = (id, uid) => 'wcBuddyInvites/' + id + '_' + uid;
const read = async (db,path) => (await f.getDocFromServer(f.doc(db,path))).data();
const write = (db,path,data) => f.setDoc(f.doc(db,path),data);
const edit = (db,path,data) => f.updateDoc(f.doc(db,path),data);
const membership = (ids) => ({hostId:'host',name:'QA Buddy Read',memberIds:ids,roles:{admin:'admin'},adminPermissions:{admin:{invite:true}}});
const invite = (id,fromId,toId,status='pending') => ({groupId:id,groupName:'QA Buddy Read',fromId,toId,status,createdAt:f.serverTimestamp()});
const service = (db,uid,now=Date.now,runTransaction=f.runTransaction) => care.service({doc:f.doc,db,runTransaction,user:()=>uid,now});
function collide(id) {
  const attempts = [0,0];
  let release;
  const barrier = new Promise(resolve => { release=resolve; });
  let reads=0, timeout;
  const wait = () => {
    if (!timeout) timeout=setTimeout(()=>release(false),8000);
    if (++reads===2) {clearTimeout(timeout);release(true);}
    return barrier;
  };
  const wrapper = side => (db, callback) => f.runTransaction(db, tx => {
    attempts[side]++;
    return callback({
      async get(ref) {
        const loaded = await tx.get(ref);
        if (attempts[side]===1 && ref.path===ledger(id)) {
          assert.equal(await wait(),true,'first attempts did not observe the same pre-commit ledger');
        }
        return loaded;
      },
      set: (...args)=>tx.set(...args)
    });
  });
  return {attempts,wrapper};
}

(async()=>{
  const env = await initializeTestEnvironment({projectId,firestore:{host:endpoint[1],port:Number(endpoint[2]),rules}});
  try {
    await env.clearFirestore();
    const clients = Object.fromEntries(['host','reader','admin','outsider','pending','declined','cancelled','uninvited']
      .map(uid=>[uid,env.authenticatedContext(uid).firestore()]));
    const anonymous=env.unauthenticatedContext().firestore();
    const host=clients.host, reader=clients.reader, admin=clients.admin;
    const setup = async (id, list=['host','reader','admin'], options={}) => {
      // Privileged fixture setup is restricted to the emulator and never used for assertions.
      await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore();
        await write(db,root(id),membership(list));
        await Promise.all(list.filter(uid=>uid!=='host'&&uid!=='uninvited').map(uid=>
          write(db,invitation(id,uid),invite(id,uid==='reader'?'admin':'host',uid,
            ['pending','declined','cancelled'].includes(uid)?uid:'accepted'))));
      });
      const at=options.at??Date.now();
      equal(await allowed(service(host,'host',()=>at).publish(id,'host',initial,
        {id:'otter',happiness:60,happinessUpdated:at,...options.seed},()=>true)),true);
      return at;
    };
    const friends = (db,owner,friend) => write(db,'wcFriendEdges/'+owner+'_'+friend,{owner,friend});
    const accept = (db,id,uid) => {
      const batch=f.writeBatch(db);
      batch.update(f.doc(db,root(id)),{memberIds:f.arrayUnion(uid)});
      batch.update(f.doc(db,invitation(id,uid)),{status:'accepted'});
      return batch.commit();
    };

    section='Authorized and legacy flows';
    const id='host_actual';
    const initialGroup=membership(['host']);
    await allowed(write(host,root(id),scopedMembership
      ? {hostId:initialGroup.hostId,name:initialGroup.name,memberIds:initialGroup.memberIds}
      : initialGroup));
    await allowed(write(host,legacy(id),presentation));
    for (const [first,second] of [['host','admin'],['admin','reader']]) {
      await allowed(friends(clients[first],first,second));
      await allowed(friends(clients[second],second,first));
      await allowed(write(clients[first],invitation(id,second),invite(id,first,second)));
      await denied(edit(clients[second],invitation(id,second),{status:'accepted'}));
      await allowed(accept(clients[second],id,second));
      if (scopedMembership && second==='admin')await allowed(edit(host,root(id),
        {roles:initialGroup.roles,adminPermissions:initialGroup.adminPermissions}));
    }
    equal((await allowed(read(reader,invitation(id,'reader')))).fromId,'admin');
    equal((await allowed(read(admin,root(id)))).memberIds,['host','admin','reader']);
    equal(await allowed(read(reader,legacy(id))),presentation);
    await allowed(service(host,'host').publish(id,'host',initial,{id:'otter',happiness:60},()=>true));
    await allowed(write(host,legacy(id),{...presentation,happiness:99}));
    equal((await allowed(read(reader,pointer(id)))).careId,'otter');
    await denied(write(reader,legacy(id),presentation));
    await denied(write(host,legacy(id),initial));
    await denied(f.getDocsFromServer(f.collection(reader,root(id)+'/companionCare')));
    equal((await allowed(service(host,'host').mutate(id,'otter','pet'))).xp,5);
    equal((await allowed(service(reader,'reader').mutate(id,'otter','play'))).xp,10);
    equal((await allowed(service(admin,'admin').mutate(id,'otter','feed'))).xp,15);
    equal((await allowed(read(host,ledger(id)))).earned,30);

    section='Denied identities';
    const identities=['pending','declined','cancelled','uninvited','outsider','signed-out','removed'];
    for (const uid of identities) {
      const gid='host_denied_'+uid;
      const scoped=uid==='removed'?'reader':uid;
      const isMember=!['signed-out','outsider'].includes(uid);
      const members=['host','admin',...(isMember?[scoped]:[])];
      const at=await setup(gid,members);
      const db=uid==='signed-out'?anonymous:clients[scoped];
      if (uid==='removed') await allowed(edit(host,root(gid),{memberIds:['host','admin']}));
      const state=await read(host,ledger(gid));
      const valid=care.apply(state,scoped,'pet',at,uid==='removed'?2:members.length).state;
      await denied(read(db,pointer(gid)));
      await denied(read(db,ledger(gid)));
      await denied(write(db,ledger(gid),valid));
      equal((await read(host,ledger(gid))).earned,0);
    }

    section='Concurrent transactions';
    const totals=[];
    for (const [a,b] of [['pet','pet'],['play','feed']]) {
      const gid='host_concurrent_'+a;
      const at=await setup(gid);
      const race=collide(gid);
      const outcomes=await Promise.allSettled([
        service(reader,'reader',()=>at,race.wrapper(0)).mutate(gid,'otter',a),
        service(admin,'admin',()=>at,race.wrapper(1)).mutate(gid,'otter',b)
      ]);
      const stored=await allowed(read(host,ledger(gid)));
      const xp=outcomes.map(o=>o.status==='fulfilled'?o.value?.xp:o.reason.code);
      const summary={actions:[a,b],xp,earned:stored.earned,happiness:stored.happiness/unit,attempts:race.attempts};
      console.log('Race:',JSON.stringify(summary));
      totals.push(summary);
      if (process.env.WC_QA_RELEASE_CONFLICT==='1') {
        equal(outcomes.filter(o=>o.status==='rejected').map(o=>o.reason.code),['permission-denied']);
        const winner = outcomes.findIndex(o=>o.status==='fulfilled');
        equal(stored.earned,care.rules[[a,b][winner]].xp);
        equal(stored.happiness,(60+care.rules[[a,b][winner]].happy[2])*unit);
        equal(race.attempts,[1,1]);
      } else {
        equal(outcomes.every(o=>o.status==='fulfilled'),true);
        equal(xp.sort((x,y)=>x-y),a===b?[0,5]:[10,15]);
        equal(stored.earned,a===b?5:25);
        equal(stored.happiness,(a===b?64:67)*unit);
        equal([stored.happyAt.reader[a],stored.happyAt.admin[b]],[at,at]);
        equal(Math.min(...race.attempts)===1&&Math.max(...race.attempts)>=2,true);
      }
    }

    section='Cooldown and replay';
    const boundaries=[];
    for (const action of ['pet','play','feed']) {
      const gid='host_boundary_'+action;
      const at=Date.now();
      const stamp=at-care.rules[action].ms;
      await setup(gid,undefined,{at,seed:{care:{[action]:stamp},careHappiness:{[action+':buddy1']:stamp}}});
      equal(await allowed(service(host,'host',()=>at-1).mutate(gid,'otter',action)),null);
      const before=await allowed(service(reader,'reader',()=>at-1).mutate(gid,'otter',action));
      equal([before.xp,before.happiness],[0,care.rules[action].happy[2]]);
      equal((await read(host,ledger(gid))).xpAt[action],stamp);
      const exact=await allowed(service(reader,'reader',()=>at).mutate(gid,'otter',action));
      equal([exact.xp,exact.happiness],[care.rules[action].xp,0]);
      const state=await allowed(read(host,ledger(gid)));
      equal(await allowed(service(reader,'reader',()=>at).mutate(gid,'otter',action)),null);
      await denied(write(reader,ledger(gid),state));
      equal((await read(host,ledger(gid))).earned,care.rules[action].xp);
      boundaries.push({action,hours:care.rules[action].ms/3600000,before:[before.xp,before.happiness],exact:[exact.xp,exact.happiness]});
    }

    section='Tampered ledger and checkpoint';
    const gid='host_validations';
    const at=await setup(gid);
    const state=await read(host,ledger(gid));
    const valid=care.apply(state,'reader','pet',at,3).state;
    for (const invalid of [
      {...valid,earned:6}, {...valid,earned:10}, {...valid,happiness:864000000},
      {...valid,xpAt:{...valid.xpAt,feed:at}}, {...valid,xpAt:{...valid.xpAt,pet:at-1}},
      {...valid,happyAt:{...valid.happyAt,host:{...valid.happyAt.host,pet:at}}},
      care.apply(state,'admin','pet',at,3).state,
      {...valid,actor:'reader'}, {...valid,action:'other'}, {...valid,at:at+3600000}
    ]) await denied(write(reader,ledger(gid),invalid));
    await denied(write(reader,pointer(gid),{...initial,tokens:999}));
    await denied(edit(host,pointer(gid),{careXP:1}));
    await denied(f.deleteDoc(f.doc(host,ledger(gid))));
    equal((await read(host,ledger(gid))).earned,0);
    equal((await allowed(service(reader,'reader',()=>at).mutate(gid,'otter','pet'))).xp,5);
    const banked=await read(host,ledger(gid));
    const projected=care.project(initial,banked);
    equal([projected.xp,projected.level,projected.tokens,projected.careXP],[2,2,17,5]);
    const checkpoint={...initial,xp:projected.xp,level:projected.level,tokens:projected.tokens,careXP:projected.careXP};
    const source={id:'otter',happiness:60,happinessUpdated:at};
    equal(await allowed(service(host,'host',()=>at).publish(gid,'host',checkpoint,source,()=>true)),true);
    equal(await allowed(service(host,'host',()=>at).publish(gid,'host',checkpoint,source,()=>true)),true);
    equal(await allowed(service(host,'host',()=>at).publish(gid,'host',initial,source,()=>true)),false);
    await denied(edit(host,pointer(gid),{careXP:0}));
    await denied(edit(host,pointer(gid),{careXP:6}));
    const restored=care.project(await allowed(read(reader,pointer(gid))),await read(host,ledger(gid)));
    equal([restored.xp,restored.level,restored.tokens,restored.careXP],[2,2,17,5]);
    equal((await allowed(read(reader,legacy(gid)))).xp,2);
    section='Retry on unchanged denied write';
    let attempts=0;
    const countTransactions=(db,callback)=>f.runTransaction(db,tx=>{attempts++;return callback(tx);});
    const unearned=(await read(host,ledger(gid))).earned;
    await denied(service(reader,'reader',()=>Date.now()+3600000,countTransactions).mutate(gid,'otter','feed'));
    equal(attempts,process.env.WC_QA_RELEASE_CONFLICT==='1'?1:2);
    equal((await read(host,ledger(gid))).earned,unearned);
    console.log(JSON.stringify({projectId,checksum,counts,totals,boundaries},null,2));
  } finally {
    await env.cleanup();
  }
})().catch(error=>{console.error(error);console.error(JSON.stringify(counts));process.exitCode=1;});
