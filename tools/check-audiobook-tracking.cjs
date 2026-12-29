const assert = require('node:assert/strict');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const vm = require('node:vm');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');
const {doc, getDocFromServer, getDocs, collection, query, where, setDoc, updateDoc, deleteDoc, Timestamp} = sdk;
const audio = require('../scripts/audiobook-tracking');
global.window = {WheelChildAudiobooks:audio, wc287SharedCare:require('../scripts/shared-companion-care')};
require('../scripts/shared-reading');

const address = /^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(address && process.argv[2] && process.argv[3], 'Provide candidate rules, live 316 rules, and a loopback emulator.');
const [group,first,second]=['audio-club','print-and-audio','another-book'];
const root=db=>['wcGroups',group];
const ref=(db,...path)=>doc(db,...root(db),...path);
const source=(db,book,uid)=>ref(db,'readingAudio',book+'_'+uid);
const read=async ref=>(await getDocFromServer(ref)).data();
const open=path=>initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
  host:'127.0.0.1',port:Number(address[1]),rules:fs.readFileSync(path,'utf8')
}});
const record={book:first,uid:'listener',mode:'percent',value:208,peak:20800,revision:4,
  startedAt:Timestamp.fromMillis(Date.now()-3600000),completedAt:null};

(async()=>{
  assert.equal(audio.percent(audio.next(null,{format:'audio',minutes:150})),null);
  assert.equal(audio.percent(audio.next(null,{format:'audio',minutes:150,duration:600})),25);
  for(const values of [{minutes:601,duration:600},{minutes:-1},{duration:0},{minutes:1.5},{duration:60001}])
    assert.throws(()=>audio.next(null,{format:'audio',...values}));
  const main=await open(process.argv[2]);
  let legacy;
  try {
    await main.clearFirestore();
    const seed=write=>main.withSecurityRulesDisabled(ctx=>write(ctx.firestore()));
    await seed(async db=>{
      await setDoc(doc(db,'wcGroups',group),{hostId:'host',memberIds:['host','listener','pending']});
      for(const uid of ['listener','pending'])
        await setDoc(doc(db,'wcBuddyInvites',group+'_'+uid),
          {fromId:'host',toId:uid,groupId:group,status:uid==='listener'?'accepted':'pending'});
      for(const id of [first,second])await setDoc(ref(db,'readingBooks',id),
        {title:id,pages:100,startedAt:record.startedAt,archivedAt:null});
      await setDoc(ref(db,'readingProgress',first+'_listener'),record);
    });
    const auth=uid=>main.authenticatedContext(uid).firestore();
    const listener=auth('listener'), host=auth('host'), stranger=auth('stranger'), pending=auth('pending');
    const service=window.WheelChildReading.connect({...sdk,db:listener},group,'listener');
    await service.saveAudio(first,0,{format:'audio',minutes:150,duration:720});
    const audioRef=source(listener,first,'listener');
    const old=await read(audioRef);
    assert.equal(audio.percent(old),100*150/720);
    for(const db of [stranger,pending])await assertFails(getDocFromServer(source(db,first,'listener')));
    await assertFails(updateDoc(source(host,first,'listener'),{revision:2,minutes:20}));
    await assertFails(updateDoc(audioRef,{revision:2,milestones:[25],duration:600}));
    await assertFails(updateDoc(audioRef,{revision:9,duration:600}));
    await assertFails(updateDoc(audioRef,{revision:2,duration:100}));
    await assertFails(deleteDoc(audioRef));
    await assertFails(updateDoc(ref(listener,'readingProgress',first+'_listener'),{mode:'audio',revision:5}));
    const race=await Promise.allSettled([
      service.saveAudio(first,1,{duration:600}),
      service.saveAudio(first,1,{duration:600})
    ]);
    assert.equal(race.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(audio.percent(await read(audioRef)),25);
    await service.saveAudio(first,2,{paused:true});
    await assertFails(updateDoc(audioRef,{revision:4,minutes:160}));
    await service.saveAudio(first,3,{paused:false});
    await service.saveAudio(second,0,{format:'audio',minutes:22});
    assert.equal(audio.percent(await read(source(host,second,'listener'))),null);
    assert.deepEqual(await read(ref(host,'readingProgress',first+'_listener')),record);
    for(const name of ['readingRewards','readingEvolution','readingActivity']) {
      await seed(async db=>assert.equal((await getDocs(collection(db,...root(db),name))).size,0));
    }
    const queryFor=db=>query(collection(db,...root(db),'readingAudio'),where('book','==',first));
    assert.equal((await getDocs(queryFor(host))).size,1);
    await seed(db=>updateDoc(doc(db,'wcBuddyInvites',group+'_listener'),{status:'removed'}));
    await assertFails(getDocs(queryFor(listener)));
    await assertFails(updateDoc(audioRef,{revision:5,duration:620}));
    await seed(db=>updateDoc(doc(db,'wcBuddyInvites',group+'_listener'),{status:'accepted'}));
    const previous={window:{}};
    vm.runInNewContext(execFileSync('git',['show',
      '0d767905d4c5c8c0fb4e867f20713282e03a9ef8:scripts/shared-reading.js'],{encoding:'utf8'}),previous);
    const original=await read(ref(host,'readingProgress',first+'_listener'));
    assert.equal(previous.window.WheelChildReading.percent({pages:100},original),20.8);
    legacy=await open(process.argv[3]);
    const legacyReader=legacy.authenticatedContext('listener').firestore();
    await assertFails(getDocs(queryFor(legacyReader)));
    await assertFails(updateDoc(source(legacyReader,first,'listener'),{revision:5,duration:620}));
    assert.deepEqual(await read(ref(legacyReader,'readingProgress',first+'_listener')),record);
    console.log('PASS audiobook shape, own writes, accepted membership, stale/concurrent edits, DNF, book isolation, unchanged 316 progress and no reward/evolution/activity records, and 316 rules fail closed for audio.');
  } finally {
    await legacy?.cleanup();
    await main.cleanup();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
