const assert=require('node:assert/strict');
const fs=require('node:fs');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,getDocFromServer,getDocsFromServer,setDoc,deleteDoc,writeBatch}=require('firebase/firestore');

async function main(){
 const env=await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
  host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
 }});
 const [owner,friend,stranger]=['owner','friend','stranger'].map(uid=>env.authenticatedContext(uid).firestore());
 const anon=env.unauthenticatedContext().firestore();
 const shelf=db=>doc(db,'users','owner','profilePreferences','upNext');
 const exportRef=db=>doc(db,'wcReaderShelfShares','owner');
 const achievement=db=>doc(db,'wcReaderMilestones','owner');
 const books=[{title:'One',author:'Reader'}];
 const firstEdge=doc(owner,'wcFriendEdges','owner_friend');
 const secondEdge=doc(friend,'wcFriendEdges','friend_owner');
 try {
  await env.clearFirestore();
  await setDoc(firstEdge,{owner:'owner',friend:'friend'});
  await setDoc(shelf(owner),{books,revision:1});
  await assertFails(getDocFromServer(shelf(friend)));
  await assertFails(getDocFromServer(exportRef(friend)));
  await assertFails(setDoc(exportRef(owner),{books}));
  await setDoc(secondEdge,{owner:'friend',friend:'owner'});
  assert.equal((await getDocFromServer(exportRef(friend))).exists(),false);
  const publish=writeBatch(owner);
  publish.set(shelf(owner),{books,revision:2,shared:true});
  publish.set(exportRef(owner),{books});
  await publish.commit();
  assert.deepEqual((await getDocFromServer(exportRef(friend))).data(),{books});
  await assertFails(getDocFromServer(exportRef(anon)));
  await assertFails(getDocFromServer(exportRef(stranger)));
  await assertFails(getDocsFromServer(collection(friend,'wcReaderShelfShares')));
  await assertFails(setDoc(exportRef(friend),{books}));
  await assertFails(setDoc(exportRef(owner),{books,partner:'private'}));
  await assertFails(setDoc(exportRef(owner),{books:[{title:'Fake',author:'Other'}]}));
  await setDoc(shelf(owner),{books:[{title:'Private now',author:'Other'}],revision:3,shared:false});
  await assertFails(getDocFromServer(exportRef(friend)));
  await setDoc(shelf(owner),{books,revision:4,shared:true});
  await deleteDoc(secondEdge);
  await assertFails(getDocFromServer(exportRef(friend)));

  // Each shelf is an independent opt-in. A projection may contain bibliographic details only.
  await setDoc(secondEdge,{owner:'friend',friend:'owner'});
  const current=db=>doc(db,'users','owner','profilePreferences','currentReading');
  const visible=db=>doc(db,'wcReaderCurrentShares','owner');
  const covers=db=>doc(db,'users','owner','profilePreferences','historyCovers');
  const valid=[{title:'A',author:'Writer'},
   {title:'B',author:'Author'},books[0]];
  const publishBooks=async (privateRef,sharedRef,entries)=>{
   const batch=writeBatch(owner);
   batch.set(privateRef,{books:entries,revision:1,shared:true});
   batch.set(sharedRef,{books:entries});
   await batch.commit();
  };
  await setDoc(covers(owner),{sample:'private'});
  await assertFails(getDocFromServer(covers(friend)));
  await setDoc(current(owner),{books:valid,shared:false,revision:1});
  await assertFails(setDoc(visible(owner),{books:valid}));
  await assertFails(getDocFromServer(current(friend)));
  await assertFails(setDoc(current(friend),{books:valid}));
  await publishBooks(current(owner),visible(owner),valid);
  assert.deepEqual((await getDocFromServer(visible(friend))).data(),{books:valid});
  await assertFails(getDocFromServer(visible(anon)));
  await assertFails(getDocFromServer(visible(stranger)));
  await assertFails(setDoc(visible(friend),{books:valid}));
  await assertFails(getDocsFromServer(collection(friend,'wcReaderCurrentShares')));
  await assertFails(publishBooks(current(owner),visible(owner),[...valid,valid[0]]));
  for(const extra of [{coverRef:{kind:'id',id:42}},{group:'private'},{progress:0},{coverRef:{kind:'url',id:'https://outside.invalid'}},
   {coverRef:{kind:'id',id:-1}},{coverRef:{kind:'olid',id:'OL123W'}},
   {coverRef:{kind:'id',id:1,data:'bytes'}},{author:'',coverRef:{kind:'id',id:42}}]){
    await assertFails(publishBooks(current(owner),visible(owner),[{...books[0],...extra}]));
  }
  await publishBooks(shelf(owner),exportRef(owner),[...valid,...valid]);
  assert.equal((await getDocFromServer(exportRef(friend))).data().books.length,6);
  await assertFails(publishBooks(shelf(owner),exportRef(owner),[...valid,...valid,valid[0]]));
  await setDoc(current(owner),{books:valid,revision:2,shared:false});
  await assertFails(getDocFromServer(visible(friend)));
  await publishBooks(current(owner),visible(owner),valid);
  await deleteDoc(secondEdge);
  await assertFails(getDocFromServer(visible(friend)));
  console.log('Independent opt-ins, covers, limits, forged fields, revocation PASS');
  const base={completed:[],buddy:[],owned:[],forms:[],slots:[]};
  await assertFails(setDoc(achievement(owner),{...base,slots:['first-chapter']}));
  await assertFails(setDoc(achievement(owner),{...base,forms:['cat:99']}));
  const evidence={completed:Array.from({length:25},(_,i)=>'book'+i),
   buddy:Array.from({length:5},(_,i)=>'buddy'+i),owned:Array.from({length:5},(_,i)=>'item'+i),
   forms:['cat:0','cat:1','otter:0','wolf:0','leviathan:4'],slots:['first-chapter','bookwyrm','mythic-ascendant']};
  await setDoc(achievement(owner),evidence);
  await assertFails(setDoc(achievement(owner),{...evidence,slots:[...evidence.slots,'curator']}));
  await assertFails(setDoc(achievement(owner),{...evidence,completed:[],slots:[]}));
  await assertFails(deleteDoc(achievement(owner)));
  await assertFails(getDocFromServer(achievement(friend)));
  await assertFails(getDocFromServer(achievement(anon)));
  await assertFails(getDocsFromServer(collection(owner,'wcReaderMilestones')));
  await setDoc(achievement(owner),{...evidence,slots:['ascension','curator','bestiary-keeper']});
  const upgraded={...evidence,completed:Array.from({length:50},(_,i)=>'book'+i)};
  await setDoc(achievement(owner),upgraded);
  await assertFails(setDoc(achievement(owner),evidence));
  const persisted=(await getDocFromServer(achievement(owner))).data();
  assert.equal(persisted.completed.length,50);
  assert.deepEqual(persisted.slots,upgraded.slots);
  console.log('Profile rules: private by default, mutual shelf access only, revocation and stale projection denial, extra fields/list/nonowner writes denied, earned-only three slots, monotone evidence and private achievements.');
 }finally{await env.cleanup();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
