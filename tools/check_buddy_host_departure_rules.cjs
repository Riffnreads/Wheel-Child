const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const {doc, getDocFromServer, setDoc, updateDoc, writeBatch, runTransaction, serverTimestamp} = require('firebase/firestore');

const port = /^(?:127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(port && process.argv[2], 'Pass full rules and use a loopback Firestore emulator');
const group = (db, id) => doc(db, 'wcGroups', id);
const invite = (db, id, uid) => doc(db, 'wcBuddyInvites', id + '_' + uid);
const data = async ref => (await getDocFromServer(ref)).data();
const departed = (db,id,uid) => doc(db,'wcGroups',id,'hostDepartures',uid);
const closed = (db, id) => doc(db, 'wcGroups', id, 'lifecycle', 'closed');
const shared = (db, id, name, item) => doc(db, 'wcGroups', id, name, item);
const active = {name:'Club',hostId:'host',memberIds:['host','reader','admin'],
  roles:{admin:'admin',reader:'member'}, adminPermissions:{admin:{invite:true,books:true}}};
const snapshot = {species:'cat',name:'Moon',stage:1,xp:40,level:2,happiness:90};
const spare = {name:'Unrelated',hostId:'host',memberIds:['host']};
const pending = {status:'pending',fromId:'host',toId:'pending',groupName:'Club'};
const results={accepted:0,denied:0,checked:0};
const rejected=async op=>{await assertFails(op);results.denied++;};
const accepted=async op=>{await op;results.accepted++;};
function same(actual, expected){assert.deepEqual(actual,expected);results.checked++;}
function transfer(db,id,before,to) {
  const keep=roles=>Object.fromEntries(Object.entries(roles).filter(([uid])=>uid!==before.hostId&&uid!==to));
  const batch=writeBatch(db);
  batch.update(group(db,id),{hostId:to,memberIds:before.memberIds.filter(uid=>uid!==before.hostId),
    roles:keep(before.roles),adminPermissions:keep(before.adminPermissions),ownershipTransferredAt:serverTimestamp()});
  batch.set(departed(db,id,before.hostId),{departedAt:serverTimestamp()});
  return batch.commit();
}
function close(db,id){
  const batch=writeBatch(db);
  batch.update(group(db,id),{memberIds:[],roles:{},adminPermissions:{},closedAt:serverTimestamp()});
  batch.set(closed(db,id),{closedAt:serverTimestamp()});
  return batch.commit();
}
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:Number(port[1]),rules:fs.readFileSync(process.argv[2],'utf8')}});
  const auth=uid=>env.authenticatedContext(uid).firestore();
  try{
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      for(const id of ['club','race','legacy']){
        await setDoc(group(db,id),active);
        await setDoc(shared(db,id,'companion','current'),snapshot);
        await setDoc(invite(db,id,'reader'),{groupId:id,fromId:'host',toId:'reader',status:'accepted'});
        if(id!=='legacy')await setDoc(invite(db,id,'admin'),{groupId:id,fromId:'host',toId:'admin',status:'accepted'});
      }
      await setDoc(invite(db,'club','pending'),{...pending,groupId:'club'});
      for(const [owner,friend] of [['reader','pending'],['pending','reader'],['reader','host'],['host','reader']])
        await setDoc(doc(db,'wcFriendEdges',owner+'_'+friend),{owner,friend});
      await setDoc(group(db,'spare'),spare);
      await setDoc(invite(db,'spare','pending'),{...pending,groupId:'spare',groupName:'Unrelated'});
    });
    const host=auth('host'), reader=auth('reader'), admin=auth('admin'), outsider=auth('outsider'), invited=auth('pending');
    await rejected(transfer(admin,'club',active,'reader'));
    await rejected(transfer(outsider,'club',active,'reader'));
    await rejected(transfer(host,'club',active,'pending'));
    await rejected(transfer(host,'legacy',active,'admin'));
    await rejected(close(host,'club'));
    await rejected(updateDoc(group(host,'club'),{hostId:'reader',ownershipTransferredAt:serverTimestamp()}));
    await rejected(updateDoc(group(host,'club'),{hostId:'reader',memberIds:['reader','admin'],
      ownershipTransferredAt:serverTimestamp(),roles:{admin:'member'},adminPermissions:{}}));
    // Explicit selection may choose a regular reader even if an admin is present.
    await accepted(transfer(host,'club',active,'reader'));
    const next=await data(group(reader,'club'));
    same([next.hostId,next.memberIds,next.roles,next.adminPermissions],
      ['reader',['reader','admin'],{admin:'admin'},{admin:{invite:true,books:true}}]);
    same(await data(shared(reader,'club','companion','current')),snapshot);
    await rejected(getDocFromServer(group(host,'club')));
    await rejected(getDocFromServer(shared(host,'club','companion','current')));
    await rejected(updateDoc(group(host,'club'),{name:'Former host edit'}));
    await rejected(updateDoc(invite(invited,'club','pending'),{status:'accepted'}));
    assert((await data(departed(invited,'club','host'))).departedAt);
    results.checked++;
    await rejected(getDocFromServer(departed(outsider,'club','host')));
    await rejected(setDoc(departed(reader,'club','reader'),{departedAt:serverTimestamp()}));
    await accepted(setDoc(invite(reader,'club','pending'),{...pending,groupId:'club',fromId:'reader',createdAt:serverTimestamp()}));
    await accepted(setDoc(invite(reader,'club','host'),{groupId:'club',groupName:'Club',fromId:'reader',toId:'host',status:'pending',createdAt:serverTimestamp()}));
    const rejoin=writeBatch(host);
    rejoin.update(group(host,'club'),{memberIds:['reader','admin','host']});
    rejoin.update(invite(host,'club','host'),{status:'accepted'});
    await accepted(rejoin.commit());
    same((await data(group(host,'club'))).hostId,'reader');
    const leaveAgain=writeBatch(host);
    leaveAgain.update(group(host,'club'),{memberIds:['reader','admin']});
    await accepted(leaveAgain.commit());
    await accepted(updateDoc(group(reader,'club'),{name:'New host edit'}));
    await accepted(updateDoc(shared(reader,'club','companion','current'),{happiness:91}));
    await accepted(transfer(reader,'club',next,'admin'));
    same((await data(group(admin,'club'))).memberIds,['admin']);
    await rejected(getDocFromServer(group(reader,'club')));
    await accepted(close(admin,'club'));
    same((await data(group(admin,'club'))).memberIds,[]);
    assert((await data(closed(invited,'club'))).closedAt);
    results.checked++;
    await rejected(getDocFromServer(closed(outsider,'club')));
    await rejected(getDocFromServer(group(invited,'club')));
    await rejected(getDocFromServer(shared(admin,'club','companion','current')));
    const reopen=writeBatch(invited);
    reopen.update(group(invited,'club'),{memberIds:['pending']});
    reopen.update(invite(invited,'club','pending'),{status:'accepted'});
    await rejected(reopen.commit());
    const contenders=await Promise.allSettled(['reader','admin'].map(to=>runTransaction(host,async tx=>{
      const before=(await tx.get(group(host,'race'))).data();
      tx.update(group(host,'race'),{hostId:to, memberIds:before.memberIds.filter(uid=>uid!=='host'),
        roles:to==='reader'?{admin:'admin'}:{reader:'member'},
        adminPermissions:to==='reader'?{admin:{invite:true,books:true}}:{},
        ownershipTransferredAt:serverTimestamp()});
      tx.set(departed(host,'race','host'),{departedAt:serverTimestamp()});
    })));
    same(contenders.filter(result=>result.status==='fulfilled').length,1);
    same((await data(group(reader,'race'))).memberIds,['reader','admin']);
    await rejected(setDoc(closed(host,'spare'),{closedAt:serverTimestamp()}));
    await accepted(close(host,'spare'));
    assert((await data(closed(invited,'spare'))).closedAt);
    results.checked++;
    console.log('Host departure rules',JSON.stringify(results));
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
