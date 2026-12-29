'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
const {doc,setDoc,getDocFromServer}=sdk;
const audio=require('../scripts/audiobook-tracking');
global.window={WheelChildAudiobooks:audio};
require('../scripts/shared-reading');
const port=/^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
assert(port&&process.argv[2],'Use exact cumulative rules with a local emulator.');
const group='audio-wheel';
const root=(db,...parts)=>doc(db,'wcGroups',group,...parts);
const read=async ref=>(await getDocFromServer(ref)).data();
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
  host:'127.0.0.1',port:Number(port[1]),rules:fs.readFileSync(process.argv[2],'utf8')
 }});
 try{
  await env.clearFirestore();
  const seed=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));
  await seed(async db=>{
   await setDoc(root(db),{hostId:'host',memberIds:['host','guest','admin'],roles:{admin:'admin'},adminPermissions:{admin:{books:true}}});
   for(const uid of ['guest','admin'])await setDoc(doc(db,'wcBuddyInvites',group+'_'+uid),
    {fromId:'host',toId:uid,groupId:group,status:'accepted'});
   await setDoc(root(db,'readingBooks','existing-print'),{title:'Earlier Print',author:'Writer',pages:250,
    startedAt:sdk.Timestamp.now(),archivedAt:null,rewardEligible:true});
   await setDoc(root(db,'readingState','current'),{revision:1,wheel:[],winner:'',current:'existing-print'});
  });
  const db=uid=>env.authenticatedContext(uid).firestore(), h=db('host'),g=db('guest'),a=db('admin');
  const client=(db,uid)=>window.WheelChildReading.connect({...sdk,db},group,uid);
  const host=client(h,'host'),guest=client(g,'guest'),admin=client(a,'admin');
  const state=()=>read(root(h,'readingState','current'));
  await host.enterWheel(1,'Sound Novel','Writer');
  await host.enterWheel(2,'Other Novel','Writer');
  const random=Math.random; Math.random=()=>0;
  try{await host.spin(3);}finally{Math.random=random;}
  let current=await state(),winner=current.winner;
  assert.equal(current.revision,4);
  const id=await audio.standaloneId('Sound Novel','Writer');
  await assertFails(guest.audioCatalog().startWinner(id,'Sound Novel','Writer',winner,4,true));
  await host.audioCatalog().startWinner(id,'Sound Novel','Writer',winner,4,true);
  current=await state();
  assert.equal(current.current,'existing-print');
  assert.equal(current.winner,'');
  assert(!current.wheel.includes(winner));
  assert.equal((await read(root(h,'readingAudioBooks',id))).title,'Sound Novel');
  assert.equal(await read(root(h,'readingBooks',winner)),undefined);
  console.log('PASS authorized audio Wheel start consumes winner and preserves print current without fake pages');
  await host.audioCatalog().progress(id,0,{minutes:60,duration:480});
  await host.audioCatalog().archive({id,revision:1},true);
  const mine=()=>read(root(h,'readingAudio',id+'_host'));
  await host.audioCatalog().progress(id,1,{paused:true});
  assert.equal((await mine()).paused,true);
  assert.equal((await mine()).minutes,60);
  await assert.rejects(host.audioCatalog().progress(id,2,{minutes:61}));
  await host.audioCatalog().progress(id,2,{paused:false});
  assert.equal((await mine()).paused,false);
  assert.equal((await mine()).meter.paid,0);
  assert.equal((await read(root(h,'readingAudioBooks',id))).archived,true);
  await host.audioCatalog().archive({id,revision:2},false);
  console.log('PASS archived audio personal DNF and undo preserve position and award no XP');

  await host.enterWheel(current.revision,'Sound Novel','Writer');
  current=await state();
  // Force the known existing audiobook to win again.
  Math.random=()=>0.99;try{await host.spin(current.revision);}finally{Math.random=random;}
  current=await state();winner=current.winner;
  assert.equal((await read(root(h,'readingWheelEntries',winner))).title,'Sound Novel');
  await assertFails(admin.audioCatalog().startWinner(id,'Sound Novel','Writer',winner,current.revision,true));
  await admin.audioCatalog().startWinner(id,'Sound Novel','Writer',winner,current.revision,false);
  current=await state();
  assert.equal(current.winner,'');assert(current.wheel.includes(winner));
  console.log('PASS books-only admin opens existing audio winner, cannot remove Wheel entry; regular reader denied');
  // Add a new print title and verify its immutable reservation blocks a new
  // audio catalogue ID even if author/casing changes.
  const print=await host.saveBook(null,{title:'New Print',author:'Writer',pages:100,rewardEligible:true});
  const claim=await read(root(h,'readingCanonicalTitles','title-new print'));
  assert.equal(claim.book,print.id);
  await assert.rejects(host.audioCatalog().add(await audio.standaloneId('NEW PRINT','Different'),'NEW PRINT','Different'));
  await assertFails(setDoc(root(h,'readingBooks','duplicate-old-tab'),{title:'New Print',author:'Different',pages:100,startedAt:null,archivedAt:null}));
  await assertFails(setDoc(root(h,'readingCanonicalTitles','title-new print'),{book:'wrong'}));
  await assert.rejects(host.saveBook(null,{title:'Sound Novel',author:'New author',pages:100,rewardEligible:true}));
  await assertFails(setDoc(root(h,'readingCanonicalTitles','title-fake'),{book:print.id}));
  console.log('PASS print/audio title reservation, stale legacy creation and forged claims denied');
  // Existing print state changes remain possible, including ordinary Wheel
  // clearing without an audiobook and starting a new print winner.
  await host.enterWheel(current.revision,'Third Novel','Writer');
  current=await state();
  Math.random=()=>0.99;try{await host.spin(current.revision);}finally{Math.random=random;}
  current=await state();
  await host.clear(current.revision);
  current=await state();
  Math.random=()=>0.99;try{await host.spin(current.revision);}finally{Math.random=random;}
  current=await state();
  const entry=await read(root(h,'readingWheelEntries',current.winner));
  assert.equal(entry.title,'Third Novel');
  await host.start(current.revision,current.winner,{...entry,pages:200,rewardEligible:true,remove:true});
  current=await state();
  assert.equal((await read(root(h,'readingBooks',current.current))).title,'Third Novel');
  console.log('PASS original print Wheel start/clear remains allowed with canonical claim');
 }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
