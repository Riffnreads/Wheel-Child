const fs = require('node:fs');
const assert = require('node:assert/strict');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
const {doc,getDocFromServer,setDoc,updateDoc,getDocs,collection,deleteDoc}=sdk;
const audio=require('../scripts/audiobook-tracking');
global.window={WheelChildAudiobooks:audio};
require('../scripts/shared-reading');

const port=/^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
assert(port&&process.argv[2],'Use a complete rules file and a loopback emulator.');
const group='audio-catalog';
const title='listen-'+'a'.repeat(64);
const root=(db,...parts)=>doc(db,'wcGroups',group,...parts);
const account=(db,uid,adventure,id)=>doc(db,'wcSoloAudio',uid,'adventures',adventure,'books',id);
const read=async ref=>(await getDocFromServer(ref)).data();

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:Number(port[1]),rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  try {
    await env.clearFirestore();
    const seed=write=>env.withSecurityRulesDisabled(ctx=>write(ctx.firestore()));
    await seed(async db=>{
      await setDoc(root(db),{hostId:'host',memberIds:['host','guest','admin','pending'],
        roles:{admin:'admin'},adminPermissions:{admin:{books:true}}});
      for(const uid of ['guest','admin','pending'])await setDoc(doc(db,'wcBuddyInvites',group+'_'+uid),
        {fromId:'host',toId:uid,groupId:group,status:uid==='pending'?'pending':'accepted'});
    });
    const db=uid=>env.authenticatedContext(uid).firestore();
    const host=db('host'), guest=db('guest'), admin=db('admin'), stranger=db('stranger'), pending=db('pending');
    const service=(client,uid)=>window.WheelChildReading.connect({...sdk,db:client},group,uid).audioCatalog();
    const h=service(host,'host'),g=service(guest,'guest'),a=service(admin,'admin');
    await assertFails(g.add(title,'The New Audiobook',''));
    const race=await Promise.allSettled([h.add(title,'The New Audiobook',''),a.add(title,'The New Audiobook','')]);
    assert.equal(race.filter(result=>result.status==='fulfilled').length,1);
    const bookRef=root(host,'readingAudioBooks',title);
    const book={id:title,...await read(bookRef)};
    assert.deepEqual(Object.keys(book).sort(),['archived','author','id','revision','title']);
    await assertFails(getDocFromServer(root(pending,'readingAudioBooks',title)));
    await assertFails(getDocFromServer(root(stranger,'readingAudioBooks',title)));
    await g.progress(title,0,{minutes:150});
    await g.progress(title,1,{duration:600});
    const position=root(host,'readingAudio',title+'_guest');
    const original=await read(position);
    assert.equal(audio.percent(original),25);
    await assertFails(updateDoc(position,{minutes:0,revision:3}));
    await assertFails(updateDoc(bookRef,{pages:250,revision:2}));
    await h.archive(book,true);
    await assert.rejects(g.progress(title,2,{minutes:151}));
    await h.archive({id:title,...await read(bookRef)},false);
    assert.deepEqual(await read(position),original);
    await seed(db=>updateDoc(doc(db,'wcBuddyInvites',group+'_guest'),{status:'removed'}));
    await assertFails(getDocFromServer(root(guest,'readingAudioBooks',title)));
    await assertFails(g.progress(title,2,{minutes:151}));
    for(const collectionId of ['readingBooks','readingProgress','readingEvolution','readingRewards']){
      await seed(async db=>assert.equal((await getDocs(collection(db,'wcGroups',group,collectionId))).size,0));
    }
    const owner=db('solo'), second=db('solo'), other=db('other');
    const storage=(client,adventure)=>audio.soloStorage({...sdk,db:client},'solo',adventure,()=>true);
    const firstStore=storage(owner,'one'), secondStore=storage(second,'one');
    const bookId='existing-record-id';
    const own=account(owner,'solo','one',bookId);
    await firstStore.save(bookId,0,{format:'audio',minutes:150,duration:720});
    await secondStore.save(bookId,1,{duration:600});
    await firstStore.save(bookId,2,{minutes:100});
    let saved=await read(account(second,'solo','one',bookId));
    assert.equal(saved.peakMinutes,150);
    assert.equal(saved.credited,0);
    await assertFails(updateDoc(own,{peakMinutes:100,revision:4}));
    await assertFails(updateDoc(own,{credited:25,revision:4}));
    await assertFails(getDocFromServer(account(other,'solo','one',bookId)));
    await assertFails(deleteDoc(own));
    await assert.rejects(secondStore.save(bookId,1,{minutes:155}));
    assert.equal(await read(account(owner,'solo','two',bookId)),undefined);
    await firstStore.save(bookId,3,{format:'print',paused:false});
    saved=await read(own);
    assert.equal(saved.peakMinutes,150);
    assert.equal(saved.minutes,100);
    const catalog=audio.soloCatalog(firstStore);
    await catalog.add(title,'Solo Length-Free','');
    const entry=account(owner,'solo','one',title);
    await catalog.progress(title,1,{minutes:50});
    await catalog.archive({id:title,...await read(entry)},true);
    await assertFails(updateDoc(entry,{revision:4,minutes:51,peakMinutes:51}));
    await catalog.archive({id:title,...await read(entry)},false);
    assert.equal((await read(entry)).minutes,50);
    console.log('PASS canonical Solo multi-device save, private scope, monotone peak and zero credit; Buddy manager race, no pages, declined pending/revoked, restore preserves progress, no legacy or reward writes.');
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
