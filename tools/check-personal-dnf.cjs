const fs = require('node:fs');
const assert = require('node:assert/strict');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const firestore = require('firebase/firestore');
const {doc, setDoc, updateDoc, getDocFromServer, serverTimestamp, Timestamp, deleteField} = firestore;
global.window = {wc287SharedCare:require('../scripts/shared-companion-care')};
require('../scripts/shared-reading');

const port = /^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(port && process.argv[2], 'Provide the complete rules and a loopback emulator');
const group = 'dnf-club';
const target = (db,...parts) => doc(db,'wcGroups',group,...parts);
const data = async ref => (await getDocFromServer(ref)).data();
const placed = {species:'cat',name:'Moon',stage:0,xp:60,level:1,happiness:100,careId:'cat',
  careXP:0,tokens:0,evolution:{progress:1,completed:1,eligible:1}};

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:Number(port[1]),rules:fs.readFileSync(process.argv[2],'utf8')}});
  const auth=uid=>env.authenticatedContext(uid).firestore();
  const service=(db,uid)=>window.WheelChildReading.connect({...firestore,db},group,uid);
  const seed=perform=>env.withSecurityRulesDisabled(ctx=>perform(ctx.firestore()));
  try{
    await env.clearFirestore();
    await seed(async db=>{
      await setDoc(target(db),{name:'Books',hostId:'host',memberIds:['host','guest','admin','legacy'],
        roles:{admin:'admin',legacy:'admin'},adminPermissions:{admin:{books:true},legacy:{wheelList:true}}});
      for(const uid of ['guest','admin','legacy'])await setDoc(doc(db,'wcBuddyInvites',group+'_'+uid),
        {fromId:'host',toId:uid,groupId:group,status:'accepted'});
      await setDoc(target(db,'companionCare','_current'),placed);
      await setDoc(target(db,'companionCare','cat'),{earned:0,updated:Date.now(),happiness:864000000,xpAt:{},happyAt:{}});
    });
    const host=auth('host'), guest=auth('guest'), admin=auth('admin'), legacy=auth('legacy'), outsider=auth('outsider');
    const hs=service(host,'host'), gs=service(guest,'guest'), as=service(admin,'admin'), second=service(auth('guest'),'guest');
    const state=()=>data(target(host,'readingState','current'));
    await hs.initialize();
    const book=await hs.saveBook(null,{title:'Shelf Title',author:'Test Writer',pages:180,rewardEligible:true});
    const other=await hs.saveBook(null,{title:'Second Book',author:'Test Writer',pages:120,rewardEligible:true});
    const id=book.id;
    await hs.start(0,id);
    await as.start(1,other.id);
    for(const client of [hs,gs,as])await client.join(book,'pages',10);
    await gs.join(other,'pages',20);
    const progress=(db,uid='guest',bookId=id)=>target(db,'readingProgress',bookId+'_'+uid);
    const reward=()=>data(target(host,'readingRewards','cat'));
    const marker=(bookId=id)=>data(target(host,'readingEvolution',bookId));
    const guestRef=progress(guest);
    await seed(async db=>{
      const timestamp={startedAt:Timestamp.fromMillis(Date.now()-12000000)};
      for(const uid of ['host','guest','admin'])await updateDoc(progress(db,uid),timestamp);
      await updateDoc(progress(db,'guest',other.id),timestamp);
    });
    await gs.save(book,0,'pages',45);
    const earned=await reward(), start=await data(guestRef), current=await state();
    assert.equal(current.current,other.id);
    assert.equal(earned.xp,25);
    const mark={dnf:true,revision:2};
    for(const db of [host,admin,legacy,outsider])await assertFails(updateDoc(progress(db),mark));
    await assertFails(getDocFromServer(progress(outsider)));
    await assertFails(updateDoc(guestRef,{...mark,value:0,peak:0}));
    await assertFails(updateDoc(guestRef,{...mark,completedAt:serverTimestamp()}));
    await assertFails(updateDoc(guestRef,{...mark,revision:7}));
    await assertFails(updateDoc(guestRef,{...mark,dnf:'yes'}));
    await assertFails(setDoc(progress(legacy,'legacy'),{...start,uid:'legacy',startedAt:serverTimestamp(),revision:0,dnf:true}));
    await as.setParticipation(id,'guest',false);
    await assertFails(updateDoc(guestRef,mark));
    await as.setParticipation(id,'guest',true);
    const race=async(a,b)=>{
      const outcomes=await Promise.allSettled([a,b]);
      assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);
    };
    await race(gs.setDnf(id,1,true),second.setDnf(id,1,true));
    assert.deepEqual(await data(guestRef),{...start,...mark});
    assert.deepEqual(await state(),current);
    assert.deepEqual(await reward(),earned);
    assert.equal(await marker(),undefined);
    for(const db of [host,admin,legacy,outsider])await assertFails(setDoc(progress(db),{...start,revision:3}));
    await assertFails(hs.setParticipation(id,'guest',true));
    await assertFails(as.setParticipation(id,'guest',false));
    await assertFails(gs.setParticipation(id,'guest',true));
    await assertFails(setDoc(guestRef,{...start,revision:3,value:46,peak:46000}));
    await assertFails(updateDoc(guestRef,{revision:3,value:46,peak:46000}));
    await assertFails(updateDoc(guestRef,{revision:3,completedAt:serverTimestamp(),value:180,peak:180000}));
    await assert.rejects(gs.save(book,1,'pages',180,true));
    await Promise.all([hs.save(book,0,'pages',180,true),gs.save(other,0,'pages',120,true)]);
    assert.equal((await marker()).uid,'host');
    assert.equal((await marker(other.id)).uid,'guest');
    assert.equal((await reward()).completed,2);
    assert.deepEqual(await data(guestRef),{...start,...mark});
    await assertFails(updateDoc(progress(host,'host'),{revision:2,dnf:true}));
    await hs.archive(current.revision,id);
    await assertFails(updateDoc(guestRef,{dnf:deleteField(),revision:3}));
    await hs.start((await state()).revision,id);
    const beforeResume=await reward();
    await race(gs.setDnf(id,2,false),second.setDnf(id,2,false));
    assert.deepEqual(await data(guestRef),{...start,revision:3});
    await gs.save(book,3,'pages',45);
    assert.deepEqual(await reward(),beforeResume);
    await gs.save(book,4,'pages',90);
    assert.equal((await reward()).xp,beforeResume.xp+25);
    await race(gs.setDnf(id,5,true),second.save(book,5,'pages',180,true));
    const result=await data(guestRef);
    assert.equal(result.revision,6);
    assert.equal(Boolean(result.dnf),!result.completedAt);
    assert.equal((await reward()).completed,2);
    assert.equal((await marker()).uid,'host');
    assert.equal((await state()).current,id);
    console.log('PASS personal DNF, delegated role denials, non-pointer read, races, concurrent book completions and evolution dedup.');
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
