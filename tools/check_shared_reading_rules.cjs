const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {initializeTestEnvironment,assertSucceeds,assertFails} = require('@firebase/rules-unit-testing');
const {doc, collection, getDocFromServer, getDocsFromServer, setDoc, updateDoc, writeBatch, serverTimestamp, Timestamp} = require('firebase/firestore');

assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8787');
const rules=fs.readFileSync(process.argv[2],'utf8');
assert.equal(createHash('sha256').update(rules).digest('hex'),'2de10c925e656032ca9ea3a4ea48f8d9c35c5f41df6b5e29266716ad6f6bfac9');
const groupId='host_reading';
const group=db=>doc(db,'wcGroups',groupId);
const state=db=>doc(db,'wcGroups',groupId,'readingState','current');
const book=(db,id='one')=>doc(db,'wcGroups',groupId,'readingBooks',id);
const progress=(db,uid='reader')=>doc(db,'wcGroups',groupId,'readingProgress','one_'+uid);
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
    const host=as('host'),reader=as('reader'),admin=as('admin'),outsider=as('outsider'),legacy=as('legacy');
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
    await yes(setDoc(book(host),metadata('One')));
    await yes(setDoc(book(host,'two'),metadata('Two')));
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
    await yes(Promise.all([
      updateDoc(progress(reader),{value:50,peak:50000,revision:1}),
      updateDoc(progress(host,'host'),{mode:'percent',value:250,peak:25000,revision:1})
    ]));
    await no(updateDoc(progress(reader),{value:1,peak:1000,revision:2}));
    const progressRace=await Promise.allSettled([60,70].map(value=>
      updateDoc(progress(reader),{value,peak:value*1000,revision:2})));
    assert.equal(progressRace.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(progressRace.find(result=>result.status==='rejected').reason.code,'permission-denied');
    const completionRace=await Promise.allSettled([0,1].map(()=>
      updateDoc(progress(reader),{value:100,peak:100000,revision:3,completedAt:serverTimestamp()})));
    assert.equal(completionRace.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(completionRace.find(result=>result.status==='rejected').reason.code,'permission-denied');
    await no(updateDoc(progress(reader),{value:100,peak:100000,revision:4,completedAt:serverTimestamp()}));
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
    console.log('Shared reading rules passed:',stats,'plus concurrent spin, conflicting progress and completion, separate progress, restorable archive, immutable completion, revocation and retained history after rejoin.');
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
