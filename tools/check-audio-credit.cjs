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
    const pointer={xp:85,level:1,careId:'cat',stage:0,tokens:0,careXP:0,species:'cat',name:'Ink',happiness:100};
    await seed(c=>setDoc(root(c,'companionCare','_current'),pointer));
    const client=(db,uid)=>window.WheelChildReading.connect({...sdk,db},group,uid);
    const h=client(host,'host'),g=client(guest,'guest');
    const hs=h.audioCatalog(),gs=g.audioCatalog();
    const side=(db,id,book=title)=>root(db,'readingAudio',book+'_'+id);
    const reward=root(host,'readingRewards','cat');
    const backdate=(id,book=title,seconds=18000)=>seed(c=>updateDoc(side(c,id,book),{'meter.clock':sdk.Timestamp.fromMillis(Date.now()-seconds*1000)}));
    if(process.env.CHECK_AUDIO_NEWS==='1'){
      require('../scripts/buddy-news');
      const gate=doc(host,'wcBuddyNewsConfig','availability');
      await seed(c=>setDoc(doc(c,gate.path),{enabled:true,startsAt:sdk.Timestamp.fromMillis(Date.now()-86400000)}));
      const feed=window.WheelChildBuddyNews.connect({...sdk,db:guest,uid:()=>'guest'});
      assert(await feed.available('guest'));
      window.wcBuddyNewsStore=feed;
    }
    await hs.add(title,'The Stage','');
    await assert.rejects(hs.add('listen-'+'b'.repeat(64),'THE STAGE','Revised'));
    await assertFails(setDoc(root(host,'readingBooks','alias'),{title:'The Stage',author:'',pages:300,startedAt:null,archivedAt:null}));
    const notice=uid=>root(uid,'loungeNotices',title);
    const payload={text:'Fixture',author:'host',revision:1,updated:sdk.serverTimestamp()};
    await setDoc(notice(host),payload);
    assert.equal((await read(notice(guest))).text,'Fixture');
    await assertFails(getDocFromServer(notice(pending)));
    await gs.progress(title,0,{minutes:150,duration:720});
    const initial=await read(side(guest,'guest'));
    assert.equal(initial.meter.marks,0);
    await gs.progress(title,1,{duration:600});
    const corrected=await read(side(guest,'guest'));
    assert(corrected.meter.clock.isEqual(initial.meter.clock));
    assert.equal(corrected.meter.marks,1);
    assert.equal(corrected.meter.paid,0);
    assert.equal(await read(reward),undefined);
    await assertFails(gs.progress(title,2,{minutes:300}));
    await assertFails(updateDoc(side(guest,'guest'),{'meter.paid':100,revision:3}));
    await assertFails(updateDoc(root(host,'readingAudioBooks',title),{reference:1440}));
    await backdate('guest');
    await gs.progress(title,2,{minutes:300});
    assert.equal((await read(reward)).xp,25);
    await gs.progress(title,3,{paused:true});
    await assert.rejects(gs.progress(title,4,{minutes:600}));
    await gs.progress(title,4,{paused:false});
    await gs.progress(title,5,{minutes:600});
    assert.equal((await read(reward)).xp,75);
    assert.equal((await read(reward)).completed,0);
    await hs.progress(title,0,{minutes:0,duration:540});
    await backdate('host');
    await hs.progress(title,1,{minutes:540});
    const finish={finish:true};
    await Promise.all([gs.progress(title,6,finish),hs.progress(title,2,finish)]);
    const totals=await read(reward);
    console.log('concurrent',totals);
    assert.equal(totals.xp,575);
    assert.equal(totals.completed,1);
    assert.equal(totals.units,2);
    await assert.rejects(gs.progress(title,7,finish));
    await assertFails(updateDoc(reward,{serial:totals.serial+1,xp:totals.xp+200}));
    await assertFails(getDocFromServer(side(stranger,'host')));
    await assertFails(getDocFromServer(side(pending,'host')));
    await hs.archive({id:title,revision:1},true);
    await assertFails(setDoc(notice(host),{...payload,revision:2}));
    await hs.archive({id:title,revision:2},false);
    await setDoc(notice(host),{...payload,revision:2});
    console.log('PASS title lock, authorized Lounge, archive write denial and restore.');
    await assert.rejects(hs.add(title,'The Stage',''));
    assert.equal((await read(reward)).xp,575);
    console.log('PASS atomic audio-only Buddy ledger, pace, correction, concurrent completion, marker, membership and replay.');
    const mixed='mixed';
    const book={title:'Mixed',author:'Example',pages:200,startedAt:sdk.Timestamp.now(),archivedAt:null,rewardEligible:true};
    const pr=root(guest,'readingProgress',mixed+'_guest');
    await seed(async c=>{
      await setDoc(root(c,'readingBooks',mixed),book);
      await setDoc(root(c,'readingProgress',mixed+'_guest'),{uid:'guest',book:mixed,mode:'pages',value:50,
        peak:50000,start:0,startedAt:sdk.Timestamp.fromMillis(Date.now()-15000000),completedAt:null,revision:1});
    });
    await g.saveAudio(mixed,0,{format:'audio',minutes:100,duration:400});
    await assertFails(updateDoc(pr,{revision:2,value:51,peak:51000}));
    await backdate('guest',mixed);
    await g.saveAudio(mixed,1,{minutes:200});
    assert.equal((await read(reward)).xp,600);
    await g.saveAudio(mixed,2,{format:'print'});
    const listening=await read(side(guest,'guest',mixed));
    await g.save({...book,id:mixed},1,'pages',100,false,listening);
    assert.equal((await read(reward)).xp,600);
    await g.save({...book,id:mixed},2,'pages',150,false,listening);
    assert.equal((await read(reward)).xp,625);
    await g.saveAudio(mixed,3,{format:'audio',minutes:300});
    await g.saveAudio(mixed,4,{minutes:400});
    assert.equal((await read(reward)).xp,650);
    await g.saveAudio(mixed,5,{finish:true});
    assert.equal((await read(reward)).xp,800);
    assert.equal((await read(reward)).completed,2);
    await assertFails(updateDoc(pr,{revision:4,value:200,peak:200000,completedAt:sdk.serverTimestamp()}));
    if(process.env.CHECK_AUDIO_NEWS==='1'){
      const rows=(await getDocs(sdk.query(collection(guest,'wcGroups',group,'buddyNews'),sdk.limit(12)))).docs;
      const amounts=rows.map(doc=>doc.data().xp).sort((a,b)=>a-b);
      console.log('receipt amounts',amounts);
      assert.deepEqual(amounts,[25,25,25,25,50,150,200]);
      const listening=rows.filter(r=>r.data().kind==='listening');
      assert.equal(listening.length,6);
      assert.equal(rows.filter(r=>r.data().finished).length,2);
      assert.equal(rows.find(r=>r.data().kind==='reading').data().from,2);
      assert(!rows.some(r=>r.data().from===0));
      const example=listening[0];
      await assertFails(updateDoc(example.ref,{xp:999}));
      await assertFails(setDoc(root(guest,'buddyNews','invented'),{...example.data(),at:sdk.serverTimestamp()}));
      await assertFails(getDocFromServer(doc(pending,example.ref.path)));
      console.log('PASS 7 atomic events, 500 verified XP, no correction event, print and listening floors, spoof/replay denied');
    }
    console.log('PASS shared mixed floor and page tier, stale print writes rejected, 800 XP and 2 unique completions.');
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
