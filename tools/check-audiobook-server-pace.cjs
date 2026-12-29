// Loopback-only rules proof. These rules are never uploaded or merged into the app rules.
const assert=require('node:assert/strict');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDocFromServer,Timestamp,serverTimestamp}=require('firebase/firestore');

const port=/^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
assert(port,'Supply an official loopback Firestore emulator.');
const rules=`
rules_version = '2';
service cloud.firestore {
 match /databases/{database}/documents {
  match /proof/{uid} {
   function own() { return request.auth != null && request.auth.uid == uid; }
   function shape(data) {
    return data.keys().hasOnly(['clock','duration','start','position','peak','revision','finished'])
     && data.keys().hasAll(['clock','duration','start','position','peak','revision','finished'])
     && data.clock is timestamp && data.duration is int && data.duration > 0 && data.duration <= 3600000
     && data.start is int && data.start >= 0 && data.start <= data.duration
     && data.position is int && data.position >= 0 && data.position <= data.duration
     && data.peak is int && data.revision is int && data.finished is bool;
   }
   function advance(before,after) {
    let elapsed=(request.time-before.clock).seconds();
    return shape(after) && !before.finished
     && after.diff(before).affectedKeys().hasOnly(['position','peak','revision','finished'])
     && after.revision == before.revision+1
     && after.peak == (before.peak > after.position ? before.peak : after.position)
     && after.position-before.start <= 3*elapsed
     && (!after.finished || (after.position == before.duration && elapsed >= 60));
   }
   allow get: if own();
   allow create: if own() && shape(request.resource.data)
    && request.resource.data.clock == request.time && request.resource.data.revision == 1
    && request.resource.data.position == request.resource.data.start
    && request.resource.data.peak == request.resource.data.start && !request.resource.data.finished;
   allow update: if own() && advance(resource.data,request.resource.data);
  }
 }
}`;
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:Number(port[1]),rules
  }});
  try{
    await env.clearFirestore();
    const owner=env.authenticatedContext('owner').firestore();
    const outsider=env.authenticatedContext('outsider').firestore();
    const target=doc(owner,'proof','owner');
    const baseline={duration:3600,start:0,position:0,peak:0,revision:1,finished:false};
    await assertFails(setDoc(target,{...baseline,clock:Timestamp.fromMillis(Date.now()-1800000)}));
    await setDoc(target,{...baseline,clock:serverTimestamp()});
    await assertFails(updateDoc(target,{position:900,peak:900,revision:2}));
    await assertFails(updateDoc(target,{position:3600,peak:3600,revision:2,finished:true}));
    await assertFails(updateDoc(target,{duration:120,revision:2}));
    await assertFails(updateDoc(target,{clock:serverTimestamp(),revision:2}));
    await assertFails(updateDoc(doc(outsider,'proof','owner'),{position:0,revision:2}));
    const seed=async elapsed=>env.withSecurityRulesDisabled(ctx=>
      updateDoc(doc(ctx.firestore(),'proof','owner'),{clock:Timestamp.fromMillis(Date.now()-elapsed*1000)}));
    await seed(305);
    await assertFails(updateDoc(target,{position:1000,peak:1000,revision:2}));
    await updateDoc(target,{position:900,peak:900,revision:2});
    await updateDoc(target,{position:400,peak:900,revision:3});
    await assertFails(updateDoc(target,{position:450,peak:450,revision:4}));
    await seed(1210);
    await updateDoc(target,{position:3600,peak:3600,revision:4,finished:true});
    await assertFails(updateDoc(target,{revision:5,finished:false}));
    assert.equal((await getDocFromServer(target)).data().finished,true);
    console.log('PASS official Firestore proof: server-authored baseline, 3× request.time pace, immutable basis/clock, reset and replay denial, and minimum completion time.');
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
