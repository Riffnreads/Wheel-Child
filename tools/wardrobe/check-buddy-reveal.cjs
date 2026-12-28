const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment,assertFails} = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');
const {doc,getDoc,setDoc,updateDoc,deleteDoc,getDocs,collection} = sdk;
const {connect} = require('../../scripts/buddy-evolution-reveal');
const group = 'reveal-group', creature = 'otter', next = 'dragon';
const projectId = 'demo-wheel-child-wardrobe-accrual';
const path=(db,uid,id=creature)=>doc(db,'wcGroups',group,'evolutionReveals',uid,'companions',id);
const pointer=db=>doc(db,'wcGroups',group,'companionCare','_current');
const membership=db=>doc(db,'wcGroups',group);
async function main(){
  const test = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')}});
  const admin=work=>test.withSecurityRulesDisabled(ctx=>work(ctx.firestore()));
  const as=uid=>test.authenticatedContext(uid).firestore();
  const host=as('host'),guest=as('guest'),pending=as('pending');
  try {
    await admin(async db=>{
      await setDoc(membership(db),{hostId:'host',memberIds:['host','guest','pending']});
      await setDoc(pointer(db),{careId:creature,stage:1});
      await setDoc(doc(db,'wcBuddyInvites',group+'_guest'),{groupId:group,toId:'guest',status:'accepted'});
      await setDoc(doc(db,'wcBuddyInvites',group+'_pending'),{groupId:group,toId:'pending',status:'pending'});
    });
    const store=(db,uid)=>connect({...sdk,db,user:()=>uid});
    const verb=(db,uid,from,id=creature)=>store(db,uid).reveal(uid,group,id,from,()=>true);
    await assertFails(setDoc(path(host,'host'),{stage:2}));
    await assertFails(setDoc(path(host,'host'),{stage:1,xp:1}));
    await assertFails(setDoc(path(host,'guest'),{stage:1}));
    await assertFails(setDoc(path(pending,'pending'),{stage:1}));
    await assertFails(getDoc(path(guest,'host')));
    await assertFails(getDocs(collection(path(host,'host').parent.parent,'companions')));
    const clicks=await Promise.all([verb(host,'host',0),verb(host,'host',0)]);
    assert.deepEqual(clicks.map(result=>result.animate).sort(),[false,true]);
    assert.equal(await store(host,'host').read('host',group,creature),1);
    assert.equal(await store(guest,'guest').read('guest',group,creature),0);
    assert.equal((await getDoc(pointer(host))).data().stage,1);
    await assertFails(deleteDoc(path(host,'host')));
    await assertFails(updateDoc(path(host,'host'),{stage:0}));
    await assertFails(updateDoc(path(host,'host'),{stage:2}));
    await admin(db=>updateDoc(pointer(db),{stage:2}));
    await assertFails(setDoc(path(guest,'guest'),{stage:2}));
    assert.deepEqual(await verb(guest,'guest',0),{stage:1,animate:true});
    await admin(db=>updateDoc(pointer(db),{careId:next,stage:1}));
    await assertFails(updateDoc(path(guest,'guest'),{stage:2}));
    assert.deepEqual(await verb(guest,'guest',0,next),{stage:1,animate:true});
    await admin(db=>updateDoc(pointer(db),{careId:creature,stage:2}));
    assert.deepEqual(await verb(guest,'guest',1),{stage:2,animate:true});
    await admin(db=>updateDoc(membership(db),{hostId:'guest',memberIds:['guest']}));
    await assertFails(getDoc(path(host,'host')));
    await assertFails(updateDoc(path(host,'host'),{stage:2}));
    assert.equal(await store(guest,'guest').read('guest',group,creature),2);
    assert.deepEqual((await getDoc(pointer(guest))).data(),{careId:creature,stage:2});
    console.log('Buddy reveal: one private receipt per sequential step, concurrent replay inert; host/guest isolated; pending/removed denied; companion switch and transferred host stage preserved.');
  } finally {await test.cleanup();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
