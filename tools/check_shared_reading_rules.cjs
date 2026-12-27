const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {initializeTestEnvironment,assertSucceeds,assertFails} = require('@firebase/rules-unit-testing');
const f = require('firebase/firestore');
const {doc, collection, getDocFromServer, getDocsFromServer, setDoc, updateDoc, writeBatch, serverTimestamp, Timestamp} = f;
const care = require('../scripts/shared-companion-care');
const {compileFunction} = require('node:vm');
const window = {wc287SharedCare:care};
compileFunction(fs.readFileSync(require.resolve('../scripts/shared-reading'),'utf8'),['window'])(window);

assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8787');
const rules=fs.readFileSync(process.argv[2],'utf8');
assert.equal(createHash('sha256').update(rules).digest('hex'),'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6');
const groupId='host_reading';
const group=db=>doc(db,'wcGroups',groupId);
const state=db=>doc(db,'wcGroups',groupId,'readingState','current');
const book=(db,id='one')=>doc(db,'wcGroups',groupId,'readingBooks',id);
const progress=(db,uid='reader')=>doc(db,'wcGroups',groupId,'readingProgress','one_'+uid);
const reward = db => doc(db,'wcGroups',groupId,'readingRewards','otter');
const marker = db => doc(db,'wcGroups',groupId,'readingEvolution','one');
const model = (db,uid,runTransaction=f.runTransaction) => window.WheelChildReading.connect({...f,db,runTransaction},groupId,uid);
const companion = (db,uid) => care.service({...f,db,user:()=>uid});
const empty={revision:0,current:'',winner:'',wheel:[]};
const metadata=title=>({title,author:'Author',pages:100,startedAt:null,archivedAt:null});
const stats={allow:0,deny:0};
const yes=async p=>{const result=await assertSucceeds(p);stats.allow++;return result;};
const no=async p=>{await assertFails(p);stats.deny++;};

(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{host:'127.0.0.1',port:8787,rules}});
  try{
    await env.clearFirestore();
    const as=uid=>env.authenticatedContext(uid).firestore();
    const host=as('host'),reader=as('reader'),readerOther=as('reader'),admin=as('admin'),outsider=as('outsider'),legacy=as('legacy');
    await env.withSecurityRulesDisabled(async client=>{
      const db=client.firestore();
      await setDoc(group(db),{hostId:'host',name:'Reading',memberIds:['host','reader','admin','legacy'],roles:{admin:'admin'},adminPermissions:{admin:{wheel:true,wheelList:false,books:false}}});
      for(const uid of ['reader','admin'])await setDoc(doc(db,'wcBuddyInvites',groupId+'_'+uid),{groupId,toId:uid,fromId:'host',status:'accepted'});
    });
    await no(setDoc(state(reader),empty));
    await yes(setDoc(state(host),empty));
    await no(getDocFromServer(state(outsider)));
    await no(getDocFromServer(state(legacy)));
    await yes(getDocFromServer(state(reader)));
    await no(setDoc(book(reader),metadata('Unauthorized')));
    await no(setDoc(book(admin),metadata('No books permission')));
    await no(setDoc(book(host),{...metadata('Invalid'),pages:0}));
    await no(setDoc(book(host),{...metadata('Unexpected field'),xp:300}));
    await yes(setDoc(book(host),{...metadata('One'),rewardEligible:true}));
    await yes(setDoc(book(host,'two'),metadata('Two')));
    await no(updateDoc(book(host,'two'),{rewardEligible:true}));
    await no(setDoc(book(host,'invalid'),{...metadata('Uncertain'),rewardEligible:'true'}));
    await no(updateDoc(state(admin),{wheel:['one'],revision:1}));
    await no(updateDoc(state(host),{wheel:['missing'],revision:1}));
    await no(updateDoc(state(host),{wheel:['one','two'],revision:1}));
    await yes(updateDoc(state(host),{wheel:['one'],revision:1}));
    await yes(updateDoc(state(host),{wheel:['one','two'],revision:2}));
    await no(updateDoc(state(host),{wheel:['one','two','two'],revision:3}));
    await no(updateDoc(state(host),{wheel:Array.from({length:31},(_,index)=>'book-'+index),revision:3}));
    await no(updateDoc(state(reader),{winner:'one',revision:3}));
    await no(updateDoc(state(admin),{winner:'missing',revision:3}));
    const results=await Promise.allSettled([
      updateDoc(state(host),{winner:'one',revision:3}),
      updateDoc(state(admin),{winner:'two',revision:3})
    ]);
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
    const selected=(await getDocFromServer(state(host))).data().winner;
    if(selected==='two'){
      await yes(updateDoc(state(admin),{winner:'',revision:4}));
      await yes(updateDoc(state(admin),{winner:'one',revision:5}));
    }
    const selectedState=(await getDocFromServer(state(host))).data();
    const start=db=>{
      const batch=writeBatch(db);
      batch.update(book(db),{startedAt:serverTimestamp(),archivedAt:null});
      batch.update(state(db),{current:'one',winner:'',revision:selectedState.revision+1});
      return batch.commit();
    };
    await no(start(admin));
    await no(updateDoc(state(host),{current:'one',winner:'',revision:selectedState.revision+1}));
    await yes(start(host));
    await no(updateDoc(book(host),{pages:1}));
    const at = Date.now();
    const initial={species:'otter',name:'Tide',stage:1,xp:97,level:1,tokens:7,
      careId:'otter',careXP:0,happiness:60,evolution:{progress:2,completed:3,eligible:3}};
    await yes(companion(host,'host').publish(groupId,'host',initial,{id:'otter',happiness:60,happinessUpdated:at},()=>true));
    const bookInfo={id:'one',pages:100};
    const {species,name,careId,happiness,...initialBaseline}=initial;
    const baseline={...initialBaseline,xp:98};
    const fresh={uid:'reader',book:'one',mode:'pages',value:0,peak:0,startedAt:serverTimestamp(),completedAt:null,revision:0};
    await no(setDoc(progress(outsider),fresh));
    await no(setDoc(progress(reader),{...fresh,value:100,peak:100000,completedAt:serverTimestamp()}));
    await yes(setDoc(progress(reader),fresh));
    await no(updateDoc(progress(reader),{value:100,peak:100000,revision:1,completedAt:serverTimestamp()}));
    await no(updateDoc(progress(host),{value:1,peak:1000,revision:1}));
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      const startedAt=Timestamp.fromMillis(Date.now()-3*3600000);
      await updateDoc(progress(db),{startedAt});
      await setDoc(progress(db,'host'),{...fresh,startedAt,uid:'host'});
    });
    await no(updateDoc(progress(reader),{value:25,peak:100000,revision:1}));
    await no(updateDoc(progress(reader),{value:50,peak:50000,revision:1}));
    await no(setDoc(reward(reader),{xp:500,completed:0,units:0,book:'one',serial:1}));
    await no(setDoc(marker(reader),{uid:'reader',creature:'otter'}));
    const fake=writeBatch(reader);
    fake.update(progress(reader),{value:50,peak:50000,revision:1});
    fake.set(reward(reader),{baseline:initialBaseline,xp:500,completed:0,units:0,book:'one',serial:1});
    await no(fake.commit());
    const falseBaseline=writeBatch(reader);
    falseBaseline.update(progress(reader),{value:50,peak:50000,revision:1});
    falseBaseline.set(reward(reader),{baseline:{...initialBaseline,tokens:700},xp:50,completed:0,units:0,book:'one',serial:1});
    await no(falseBaseline.commit());
    let movedCheckpoint=false;
    const raceWithCheckpoint=(db, callback)=>f.runTransaction(db,tx=>callback({
      get:async ref=>{
        const snapshot=await tx.get(ref);
        if (!movedCheckpoint && ref.path===reward(db).path) {
          movedCheckpoint=true;
          await companion(host,'host').publish(groupId,'host',{...initial,xp:98},
            {id:'otter',happiness:60,happinessUpdated:at},()=>true);
        }
        return snapshot;
      },
      set:(...args)=>tx.set(...args),update:(...args)=>tx.update(...args)
    }));
    await yes(model(reader,'reader',raceWithCheckpoint).save(bookInfo,0,'pages',50));
    assert(movedCheckpoint);
    assert.deepEqual((await getDocFromServer(reward(host))).data(),{baseline,xp:50,units:0,completed:0,book:'one',serial:1});
    const [,pet] = await yes(Promise.all([
      model(host,'host').save(bookInfo,0,'percent',250),
      companion(admin,'admin').mutate(groupId,'otter','pet')
    ]));
    assert.equal(pet.xp,5);
    assert.deepEqual((await getDocFromServer(reward(host))).data(),{baseline,xp:75,units:0,completed:0,book:'one',serial:2});
    await no(updateDoc(progress(reader),{value:1,peak:1000,revision:2}));
    const progressRace=await Promise.allSettled([
      model(reader,'reader').save(bookInfo,1,'pages',60),
      model(readerOther,'reader').save(bookInfo,1,'pages',70)
    ]);
    assert.equal(progressRace.filter(result=>result.status==='fulfilled').length,1);
    assert.match(progressRace.find(result=>result.status==='rejected').reason.message,/changed on another device|PERMISSION_DENIED/);
    await yes(model(reader,'reader').save(bookInfo,2,'percent',100));
    await yes(model(reader,'reader').save(bookInfo,3,'pages',50));
    assert.equal((await getDocFromServer(reward(reader))).data().xp,75);
    const completionRace=await Promise.allSettled([
      model(reader,'reader').save(bookInfo,4,'pages',100,true),
      model(readerOther,'reader').save(bookInfo,4,'pages',100,true),
      model(host,'host').save(bookInfo,1,'percent',1000,true)
    ]);
    assert.equal(completionRace.filter(result=>result.status==='fulfilled').length,2,JSON.stringify(completionRace.map(item=>item.reason?.message)));
    assert.match(completionRace.find(result=>result.status==='rejected').reason.message,/changed on another device|PERMISSION_DENIED/);
    await no(updateDoc(progress(reader),{value:100,peak:100000,revision:6,completedAt:serverTimestamp()}));
    const gold={baseline,xp:350,units:1,completed:1,book:'one',serial:4};
    assert.deepEqual((await getDocFromServer(reward(host))).data(),gold);
    const first=(await getDocFromServer(marker(reader))).data();
    assert(['host','reader'].includes(first.uid));
    assert.equal(first.creature,'otter');
    await no(setDoc(marker(host),{uid:'host',creature:'otter'}));
    const ledger=(await getDocFromServer(doc(reader,'wcGroups',groupId,'companionCare','otter'))).data();
    const projection=window.WheelChildReading.rewards({...initial,xp:98},ledger,gold,false);
    assert.equal(projection.xp,78);
    assert.equal(projection.tokens,57);
    assert.equal(projection.level,4);
    assert.equal(projection.evolution.progress,2.5);
    assert.equal(projection.evolution.completed,4);
    const stale={...initial,xp:0,tokens:0,stage:0,evolution:{progress:1,completed:1,eligible:1}};
    await yes(companion(host,'host').publish(groupId,'host',stale,{id:'otter',happiness:60,happinessUpdated:at},()=>true));
    const stalePointer=(await getDocFromServer(doc(reader,'wcGroups',groupId,'companionCare','_current'))).data();
    assert.equal(stalePointer.xp,0);
    const recovered=window.WheelChildReading.rewards(stalePointer,ledger,gold,false);
    assert.equal(recovered.xp,78);
    assert.equal(recovered.tokens,57);
    assert.equal(recovered.stage,1);
    assert.equal(recovered.evolution.progress,2.5);
    const checkpoint={...initial,careXP:5,xp:3,level:2,tokens:17};
    await yes(companion(host,'host').publish(groupId,'host',checkpoint,{id:'otter',happiness:60,happinessUpdated:at},()=>true));
    const updatedPointer=(await getDocFromServer(doc(reader,'wcGroups',groupId,'companionCare','_current'))).data();
    const afterCheckpoint=window.WheelChildReading.rewards(updatedPointer,ledger,gold,false);
    assert.equal(afterCheckpoint.xp,78);
    assert.equal(afterCheckpoint.tokens,57);
    assert.equal(afterCheckpoint.evolution.progress,2.5);
    assert.equal(await companion(host,'host').publish(groupId,'host',stale,{id:'otter',happiness:60,happinessUpdated:at},()=>true),false);
    assert.equal((await getDocsFromServer(collection(reader,'wcGroups',groupId,'readingProgress'))).size,2);
    const current=(await getDocFromServer(state(host))).data();
    const archive=writeBatch(host);
    archive.update(book(host),{archivedAt:serverTimestamp()});
    archive.update(state(host),{current:'',revision:current.revision+1});
    await yes(archive.commit());
    await no(updateDoc(progress(host,'host'),{value:1000,peak:100000,revision:2}));
    const restore=writeBatch(host);
    restore.update(book(host),{archivedAt:null});
    restore.update(state(host),{current:'one',revision:current.revision+2});
    await yes(restore.commit());
    assert.equal((await getDocFromServer(progress(reader))).data().peak,100000);
    await yes(updateDoc(group(host),{'adminPermissions.admin.wheel':false}));
    await no(updateDoc(state(admin),{winner:'one',revision:current.revision+3}));
    await yes(updateDoc(group(host),{memberIds:['host','admin','legacy']}));
    await no(getDocFromServer(state(reader)));
    await no(getDocFromServer(progress(reader)));
    await no(getDocFromServer(reward(reader)));
    await no(getDocFromServer(marker(reader)));
    await no(getDocFromServer(reward(outsider)));
    await no(getDocFromServer(reward(legacy)));
    await no(getDocsFromServer(collection(reader,'wcGroups',groupId,'readingBooks')));
    await no(updateDoc(progress(reader),{value:1,revision:3}));
    await yes(setDoc(doc(host,'wcFriendEdges','host_reader'),{owner:'host',friend:'reader'}));
    await yes(setDoc(doc(reader,'wcFriendEdges','reader_host'),{owner:'reader',friend:'host'}));
    const invitation=db=>doc(db,'wcBuddyInvites',groupId+'_reader');
    await yes(setDoc(invitation(host),{groupId,groupName:'Reading',fromId:'host',toId:'reader',status:'pending',createdAt:serverTimestamp()}));
    const rejoin=writeBatch(reader);
    rejoin.update(group(reader),{memberIds:['host','admin','legacy','reader']});
    rejoin.update(invitation(reader),{status:'accepted'});
    await yes(rejoin.commit());
    const previous=(await getDocFromServer(progress(reader))).data();
    assert.equal(previous.peak,100000);
    assert(previous.completedAt instanceof Timestamp);
    assert.deepEqual((await getDocFromServer(reward(reader))).data(),gold);
    // An old catalogue document has unknown reward history. Its progress can
    // still be completed and archived, but it cannot acquire a reward marker.
    const finalState=(await getDocFromServer(state(host))).data();
    const oldBook=writeBatch(host);
    oldBook.update(book(host),{archivedAt:serverTimestamp()});
    oldBook.update(state(host),{current:'',revision:finalState.revision+1});
    await yes(oldBook.commit());
    const openOld=writeBatch(host);
    openOld.update(book(host,'two'),{startedAt:serverTimestamp()});
    openOld.update(state(host),{current:'two',revision:finalState.revision+2});
    await yes(openOld.commit());
    await yes(model(reader,'reader').join('two','pages'));
    await env.withSecurityRulesDisabled(async context=>{
      await updateDoc(doc(context.firestore(),'wcGroups',groupId,'readingProgress','two_reader'),
        {startedAt:Timestamp.fromMillis(Date.now()-3*3600000)});
    });
    await yes(model(reader,'reader').save({id:'two',pages:100},0,'pages',100,true));
    assert.deepEqual((await getDocFromServer(reward(reader))).data(),gold);
    assert.equal((await getDocFromServer(doc(reader,'wcGroups',groupId,'readingEvolution','two'))).exists(),false);
    console.log('Shared reading rules passed:',stats,'plus concurrent spin, conflicting progress and completion, separate progress, restorable archive, immutable completion, revocation and retained history after rejoin.');
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
