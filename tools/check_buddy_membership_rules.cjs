// Run with firebase 11.10.0 and @firebase/rules-unit-testing 4.0.1 against a loopback Firestore emulator.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {initializeTestEnvironment, assertFails, assertSucceeds} = require('@firebase/rules-unit-testing');
const {
  arrayUnion, collection, deleteField, doc, FieldPath, getDocFromServer, getDocsFromServer,
  query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch
} = require('firebase/firestore');

const endpoint = /^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(endpoint && process.argv[2], 'Use a loopback emulator and pass the complete 290 or 292 rules.');
const rules = fs.readFileSync(process.argv[2], 'utf8');
assert([
  '3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
  'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6'
].includes(createHash('sha256').update(rules).digest('hex')), 'Use a complete reviewed rules file.');

const groupId = 'host_adventure';
const group = db => doc(db,'wcGroups',groupId);
const invite = (db,reader) => doc(db,'wcBuddyInvites',groupId+'_'+reader);
const companion = db => doc(db,'wcGroups',groupId,'companion','current');
const post = db => doc(db,'wcGroups',groupId,'posts','fixture');
const body = (fromId,toId) => ({fromId,toId,groupId,groupName:'Adventure',status:'pending',createdAt:serverTimestamp()});
const send = (db,from,to) => setDoc(invite(db,to),body(from,to));
const reply = (db,uid,status) => runTransaction(db,async tx=>{
  const ref = invite(db,uid);
  const current = (await tx.get(ref)).data();
  if(current.status === status){
    if(status==='accepted'){
      const roster=(await tx.get(group(db))).data();
      assert(roster.memberIds.includes(uid));
    }
    return;
  }
  if(current.status !== 'pending') throw Error('Invitation is no longer pending');
  if(status==='accepted')tx.update(group(db),'memberIds',arrayUnion(uid),
    new FieldPath('roles',uid),deleteField(),new FieldPath('adminPermissions',uid),deleteField());
  tx.update(ref,{status});
});
const remove = (db,uid) => runTransaction(db,async tx=>{
  const ref=group(db);
  const current=(await tx.get(ref)).data();
  const roles={...current.roles},adminPermissions={...current.adminPermissions};
  delete roles[uid];delete adminPermissions[uid];
  tx.update(ref,{memberIds:current.memberIds.filter(reader=>reader!==uid),roles,adminPermissions});
});
const totals={allowed:0,denied:0};
const allow=async promise=>{const result=await assertSucceeds(promise);totals.allowed++;return result;};
const deny=async promise=>{await assertFails(promise);totals.denied++;};

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{rules,host:'127.0.0.1',port:Number(endpoint[1])}});
  try{
    await env.clearFirestore();
    const client=uid=>env.authenticatedContext(uid).firestore();
    const host=client('host'),admin=client('admin'),reader=client('reader'),last=client('last');
    const other=client('other'),legacy=client('legacy'),oneWay=client('oneway'),outsider=client('outsider');
    const signedOut=env.unauthenticatedContext().firestore();
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      const pairs=[['host','admin'],['host','reader'],['host','last'],['host','other'],['host','legacy'],['host','extra'],['admin','reader'],['admin','other']];
      await Promise.all(pairs.flatMap(([a,b])=>[[a,b],[b,a]]).concat([['host','oneway']]).map(([owner,friend])=>
        setDoc(doc(db,'wcFriendEdges',owner+'_'+friend),{owner,friend})));
    });
    await allow(setDoc(group(host),{name:'Adventure',hostId:'host',memberIds:['host']}));
    await deny(updateDoc(group(host),{memberIds:arrayUnion('reader')}));
    await deny(remove(host,'host'));
    await deny(send(host,'host','oneway'));
    await deny(send(oneWay,'oneway','host'));
    await deny(send(signedOut,'host','reader'));
    await deny(send(outsider,'host','reader'));

    await allow(send(host,'host','admin'));
    await deny(updateDoc(invite(admin,'admin'),{status:'accepted'}));
    await deny(updateDoc(group(admin),{memberIds:arrayUnion('admin')}));
    await allow(reply(admin,'admin','accepted'));
    await allow(reply(admin,'admin','accepted'));
    await deny(send(admin,'admin','reader'));
    await deny(updateDoc(group(admin),{roles:{admin:'admin'},adminPermissions:{admin:{invite:true}}}));
    await deny(updateDoc(group(host),{roles:{admin:'admin'},adminPermissions:{admin:{invented:true}}}));
    await deny(updateDoc(group(host),{roles:{admin:'admin'},adminPermissions:{admin:{invite:'yes'}}}));
    await allow(updateDoc(group(host),{roles:{admin:'admin'},adminPermissions:{admin:{invite:true,remove:false,wheel:false}}}));
    await allow(send(admin,'admin','reader'));

    const outgoing=query(collection(host,'wcBuddyInvites'),where('groupId','==',groupId));
    assert.equal((await allow(getDocsFromServer(outgoing))).size,2);
    await deny(getDocsFromServer(query(collection(outsider,'wcBuddyInvites'),where('groupId','==',groupId))));
    await deny(updateDoc(invite(outsider,'reader'),{status:'cancelled'}));
    await allow(updateDoc(invite(host,'reader'),{status:'cancelled'}));
    await allow(send(admin,'admin','reader'));
    await allow(reply(reader,'reader','declined'));
    await allow(send(host,'host','reader'));
    await deny(send(admin,'admin','reader'));
    await allow(reply(reader,'reader','accepted'));
    await deny(send(host,'host','reader'));
    await deny(remove(admin,'reader'));
    await allow(updateDoc(group(host),{'adminPermissions.admin.remove':true}));
    await deny(remove(admin,'host'));
    await allow(updateDoc(group(host),{'roles.reader':'admin'}));
    await deny(remove(admin,'reader'));
    await allow(updateDoc(group(host),{'roles.reader':'member'}));
    await deny(remove(reader,'admin'));
    await deny(updateDoc(group(reader),{name:'Private'}));

    const snapshot={name:'Companion',species:'cat',stage:0,xp:0,level:1,happiness:100};
    await allow(setDoc(companion(host),snapshot));
    await allow(getDocFromServer(companion(reader)));
    await allow(setDoc(post(reader),{authorId:'reader',text:'Fixture post'}));
    await deny(getDocFromServer(companion(outsider)));
    await allow(remove(admin,'reader'));
    await deny(reply(reader,'reader','accepted'));
    await deny(getDocFromServer(group(reader)));
    await deny(getDocFromServer(companion(reader)));
    await deny(getDocFromServer(post(reader)));
    await allow(send(admin,'admin','reader'));
    await allow(reply(reader,'reader','accepted'));
    await allow(remove(admin,'admin'));
    const afterLeave=(await getDocFromServer(group(host))).data();
    assert.equal(afterLeave.roles.admin,undefined);
    assert.equal(afterLeave.adminPermissions.admin,undefined);
    await allow(send(host,'host','admin'));
    await allow(reply(admin,'admin','accepted'));
    await deny(send(admin,'admin','other'));

    // Migration-free compatibility for an old roster entry and an old orphaned role.
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      await updateDoc(group(db),{memberIds:arrayUnion('legacy'),'roles.other':'admin','adminPermissions.other':{invite:true,remove:true}});
    });
    await deny(getDocFromServer(companion(legacy)));
    await deny(getDocFromServer(post(legacy)));
    await allow(remove(host,'legacy'));
    await allow(send(host,'host','legacy'));
    await allow(reply(legacy,'legacy','accepted'));
    assert.equal((await getDocFromServer(group(host))).data().memberIds.length,4);
    await allow(send(host,'host','other'));
    await allow(send(host,'host','last'));
    const results=await Promise.allSettled([reply(other,'other','accepted'),reply(last,'last','accepted')]);
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(results.find(result=>result.status==='rejected').reason.code,'permission-denied');
    const filled=(await getDocFromServer(group(host))).data();
    assert.equal(new Set(filled.memberIds).size,5);
    const [winner,loser]=results[0].status==='fulfilled'?[[other,'other'],[last,'last']]:[[last,'last'],[other,'other']];
    assert.equal((await getDocFromServer(invite(winner[0],winner[1]))).data().status,'accepted');
    assert.equal((await getDocFromServer(invite(loser[0],loser[1]))).data().status,'pending');
    await deny(send(host,'host','extra'));
    await allow(remove(winner[0],winner[1]));
    await allow(reply(loser[0],loser[1],'accepted'));
    const final=(await getDocFromServer(group(host))).data();
    assert.equal(final.roles.other,undefined);
    assert.equal(final.adminPermissions.other,undefined);
    await allow(remove(host,loser[1]));
    await allow(updateDoc(group(host),{'roles.admin':'admin','adminPermissions.admin':{invite:true}}));
    await allow(send(admin,'admin','other'));
    await allow(updateDoc(group(host),{'adminPermissions.admin.invite':false}));
    await deny(reply(other,'other','accepted'));
    await allow(updateDoc(invite(host,'other'),{status:'cancelled'}));

    // Simultaneous eligible senders compete for one immutable pending invitation.
    await allow(updateDoc(group(host),{'adminPermissions.admin.invite':true}));
    const sends=await Promise.allSettled([send(host,'host','other'),send(admin,'admin','other')]);
    assert.equal(sends.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(sends.find(result=>result.status==='rejected').reason.code,'permission-denied');
    const accepted=await Promise.allSettled([reply(other,'other','accepted'),reply(other,'other','accepted')]);
    assert(accepted.some(result=>result.status==='fulfilled'));
    assert(accepted.filter(result=>result.status==='rejected').every(result=>result.reason.code==='permission-denied'));
    await allow(reply(other,'other','accepted'));
    assert.equal((await getDocFromServer(group(host))).data().memberIds.filter(uid=>uid==='other').length,1);
    // A legacy hostId can outlive membership on imported data. It grants no roster access.
    const staleId='host_stale_roster';
    const staleGroup=db=>doc(db,'wcGroups',staleId);
    const staleInvite=(db,uid)=>doc(db,'wcBuddyInvites',staleId+'_'+uid);
    const staleBody=uid=>({fromId:'host',toId:uid,groupId:staleId,groupName:'Stale roster',status:'pending',createdAt:serverTimestamp()});
    const extra=client('extra');
    await allow(setDoc(staleGroup(host),{name:'Stale roster',hostId:'host',memberIds:['host']}));
    await allow(setDoc(staleInvite(host,'extra'),staleBody('extra')));
    await env.withSecurityRulesDisabled(context=>updateDoc(staleGroup(context.firestore()),{memberIds:['reader']}));
    await deny(getDocFromServer(staleGroup(host)));
    await deny(setDoc(staleInvite(host,'admin'),staleBody('admin')));
    await deny(updateDoc(staleGroup(host),{name:'Edited by old host'}));
    await deny(updateDoc(staleGroup(host),{memberIds:[]}));
    const batch=writeBatch(extra);
    batch.update(staleGroup(extra),{memberIds:arrayUnion('extra')});
    batch.update(staleInvite(extra,'extra'),{status:'accepted'});
    await deny(batch.commit());

    console.log('Buddy membership rules passed:',totals,'plus concurrent last seat, duplicate send and duplicate acceptance.');
  }finally{
    await env.cleanup();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
