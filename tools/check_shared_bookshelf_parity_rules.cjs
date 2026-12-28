const fs = require('node:fs');
const assert = require('node:assert/strict');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const firestore = require('firebase/firestore');
const {doc, setDoc, updateDoc, getDocFromServer, writeBatch, serverTimestamp, Timestamp} = firestore;
global.window = {wc287SharedCare:require('../scripts/shared-companion-care')};
require('../scripts/shared-reading');

const port = /^127\.0\.0\.1:(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(port && process.argv[2], 'Provide the complete rules and a loopback emulator');
const group = 'parity-club';
const target = (db,...parts) => doc(db,'wcGroups',group,...parts);
const data = async ref => (await getDocFromServer(ref)).data();
const api = db => ({...firestore,db});
const placed = {species:'cat',name:'Moon',stage:0,xp:60,level:1,happiness:100,careId:'cat',
  careXP:0,tokens:0,evolution:{progress:1,completed:1,eligible:1}};
const counts={allowed:0,denied:0,checked:0};
async function ok(p){
  try{const result=await p;counts.allowed++;return result;}
  catch(error){console.error('Allowed operation failed after',counts);throw error;}
}
async function denied(p){await assertFails(p);counts.denied++;}
function same(left,right){assert.deepEqual(left,right);counts.checked++;}
(async()=>{
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:Number(port[1]),rules:fs.readFileSync(process.argv[2],'utf8')}});
  try{
    await env.clearFirestore();
    const seed=perform=>env.withSecurityRulesDisabled(ctx=>perform(ctx.firestore()));
    await seed(async db=>{
      await setDoc(target(db),{name:'Books',hostId:'host',memberIds:['host','guest','admin','legacy'],
        roles:{admin:'admin',legacy:'admin'},adminPermissions:{admin:{books:true},legacy:{wheelList:true}}});
      for(const uid of ['guest','admin','legacy'])await setDoc(doc(db,'wcBuddyInvites',group+'_'+uid),
        {fromId:'host',toId:uid,groupId:group,status:'accepted'});
      await setDoc(target(db,'companionCare','_current'),placed);
      await setDoc(target(db,'companionCare','cat'),{earned:0,updated:Date.now(),happiness:864000000,xpAt:{},happyAt:{}});
    });
    const auth=uid=>env.authenticatedContext(uid).firestore();
    const host=auth('host'), guest=auth('guest'), admin=auth('admin'), legacy=auth('legacy');
    const service=(db,uid)=>window.WheelChildReading.connect(api(db),group,uid);
    const hs=service(host,'host'), gs=service(guest,'guest'), as=service(admin,'admin'), ls=service(legacy,'legacy');
    const state=()=>data(target(host,'readingState','current'));
    await ok(hs.initialize());
    await denied(gs.enterWheel(0,'Unauthorized',''));
    await denied(as.enterWheel(0,'Books-only admin cannot add',''));
    await ok(hs.enterWheel(0,'Blacktail','Scott Hawkings'));
    await ok(ls.enterWheel(1,'The Other Book','Author'));
    await denied(ls.saveBook(null,{title:'No catalogue permission',author:'',pages:100,rewardEligible:true}));
    await denied(ls.spin(2));
    let current=await state();
    same(current.current,'');
    same(await data(target(host,'readingBooks',current.wheel[0])),undefined);
    await denied(gs.spin(current.revision));
    await ok(hs.spin(current.revision));
    current=await state();
    const id=current.winner;
    const entry=await data(target(host,'readingWheelEntries',id));
    const book={...entry,id,pages:276,remove:false,rewardEligible:true};
    const starts=await Promise.allSettled([hs.start(current.revision,id,book),as.start(current.revision,id,book)]);
    same(starts.filter(value=>value.status==='fulfilled').length,1);
    same((await state()).current,id);
    await ok(hs.join(book,'pages',113));
    await ok(gs.join(book,'percent',185));
    same((await data(target(host,'readingProgress',id+'_host'))).peak,113000);
    same((await data(target(guest,'readingProgress',id+'_guest'))).peak,51060);
    same(await data(target(host,'readingRewards','cat')),undefined);
    const guestRef=target(guest,'readingProgress',id+'_guest');
    await denied(updateDoc(guestRef,{start:51061,revision:1}));
    await denied(updateDoc(guestRef,{startedAt:Timestamp.fromMillis(Date.now()-3600000),revision:1}));
    await assert.rejects(gs.save(book,0,'pages',80),/ahead of the reading-time limit/);
    counts.checked++;
    await ok(as.setParticipation(id,'guest',false));
    await assert.rejects(gs.save(book,0,'pages',51),error=>error.code==='permission-denied');
    counts.denied++;
    await denied(gs.setParticipation(id,'host',false));
    await ok(as.setParticipation(id,'guest',true));
    same((await data(guestRef)).start,51060);
    await seed(db=>setDoc(target(db,'readingProgress',id+'_legacy'),{uid:'legacy',book:id,mode:'pages',value:0,peak:0,
      startedAt:Timestamp.fromMillis(Date.now()-600000),completedAt:null,revision:0}));
    await ok(ls.join(book,'pages',276,true));
    same((await data(target(legacy,'readingProgress',id+'_legacy'))).peak,276000);
    same(await data(target(host,'readingEvolution',id)),undefined);
    await assert.rejects(ls.join(book,'pages',113,true));
    counts.checked++;
    await seed(db=>updateDoc(target(db,'readingProgress',id+'_host'),{startedAt:Timestamp.fromMillis(Date.now()-7200000)}));
    await ok(hs.save(book,0,'pages',155));
    same((await data(target(host,'readingRewards','cat'))).xp,25);
    await ok(hs.save(book,1,'pages',155));
    same((await data(target(host,'readingRewards','cat'))).xp,25);
    await denied(gs.remove((await state()).revision,id));
    await ok(as.remove((await state()).revision,id));
    current=await state();
    same([current.current,current.wheel.includes(id)],['',false]);
    assert((await data(target(host,'readingBooks',id))).removedAt);
    counts.checked++;
    same((await data(guestRef)).peak,51060);
    same((await data(target(host,'readingRewards','cat'))).xp,25);
    await denied(setDoc(target(admin,'readingBooks','replay'),{...entry,title:'  '+entry.title.toUpperCase()+' ',
      pages:276,rewardEligible:true,startedAt:null,archivedAt:null}));
    await ok(as.restore(id));
    await ok(as.start(current.revision,id));
    same((await data(target(host,'readingProgress',id+'_host'))).peak,155000);
    await seed(db=>updateDoc(target(db,'readingProgress',id+'_guest'),{startedAt:Timestamp.fromMillis(Date.now()-10800000)}));
    await ok(gs.save(book,0,'pages',276,true));
    same((await data(target(host,'readingRewards','cat'))).xp,275);
    same((await data(target(host,'readingRewards','cat'))).completed,1);
    await ok(hs.save(book,2,'pages',276,true));
    same((await data(target(host,'readingRewards','cat'))).xp,475);
    same((await data(target(host,'readingRewards','cat'))).completed,1);
    await assert.rejects(hs.save(book,3,'pages',276,true));
    counts.checked++;
    await ok(hs.archive((await state()).revision,id));
    await seed(async db=>{
      await setDoc(target(db,'readingBooks','legacy-linked'),{title:'Old linked title',author:'Author',pages:120,
        startedAt:null,archivedAt:null,rewardEligible:false});
      const prior=(await getDocFromServer(target(db,'readingState','current'))).data();
      await updateDoc(target(db,'readingState','current'),{wheel:[...prior.wheel,'legacy-linked'],winner:'legacy-linked'});
    });
    await ok(hs.start((await state()).revision,'legacy-linked',{title:'Old linked title',author:'Author',pages:120,remove:true}));
    same((await state()).current,'legacy-linked');
    same((await state()).wheel.includes('legacy-linked'),false);
    same((await data(target(host,'readingBooks','legacy-linked'))).rewardEligible,false);
    // Keep the legacy current book while two independently authorized readers race.
    await seed(async db=>{
      await updateDoc(target(db),{adminPermissions:{admin:{books:true,wheel:true},legacy:{wheelList:true}}});
      await setDoc(target(db,'readingWheelEntries','wheel-a'),{title:'The hunger of the Gods',author:'First Writer'});
      await setDoc(target(db,'readingWheelEntries','wheel-b'),{title:'Another title',author:'Second Writer'});
      await updateDoc(target(db,'readingState','current'),{wheel:['wheel-a','wheel-b'],winner:''});
    });
    const beforeSpin=await state();
    const spins=await Promise.allSettled([hs.spin(beforeSpin.revision),as.spin(beforeSpin.revision)]);
    same(spins.filter(result=>result.status==='fulfilled').length,1);
    const first=await state();
    same(first.revision,beforeSpin.revision+1);
    await denied(gs.spin(first.revision,true));
    same(await state(),first);
    await ok(as.spin(first.revision,true));
    const second=await state();
    same(second.winner,second.wheel.find(key=>key!==first.winner));
    same(second.current,beforeSpin.current);
    const selected=await data(target(host,'readingWheelEntries',second.winner));
    const badStart={...selected,pages:0,remove:false,replace:second.current,rewardEligible:true};
    await denied(hs.start(second.revision,second.winner,badStart));
    same(await state(),second);
    same((await data(target(host,'readingBooks',second.current))).archivedAt,null);
    await ok(as.start(second.revision,second.winner,{...badStart,pages:120}));
    const switched=await state();
    same(switched.current,second.winner);
    assert((await data(target(host,'readingBooks',second.current))).archivedAt);
    counts.checked++;

    const edits=await Promise.allSettled([
      hs.enterWheel(switched.revision,'Duplicate target','A','wheel-a'),
      ls.enterWheel(switched.revision,' duplicate TARGET ','B','wheel-b')
    ]);
    same(edits.filter(result=>result.status==='fulfilled').length,1);
    const edited=await state();
    const unchanged=edits[0].status==='fulfilled'?'wheel-b':'wheel-a';
    await assert.rejects(hs.enterWheel(edited.revision,'DuPlicate target','',unchanged),/already on the Wheel/);
    const forged=writeBatch(admin);
    forged.update(target(admin,'readingState','current'),{revision:edited.revision+1});
    forged.update(target(admin,'readingWheelEntries',unchanged),{title:'Duplicate target'});
    await denied(forged.commit());
    same(await state(),edited);
    await seed(async db=>{
      const wheel=Array.from({length:30},(_,i)=>'cap-'+i);
      await updateDoc(target(db,'readingState','current'),{wheel,winner:''});
    });
    const capped=await state();
    await assert.rejects(hs.enterWheel(capped.revision,'31st title',''),/holds up to 30/);
    await denied(updateDoc(target(host,'readingState','current'),{
      wheel:[...capped.wheel,'cap-31'],revision:capped.revision+1
    }));
    same(await state(),capped);
    // Multi-active reads keep the pending Wheel and legacy current pointer independent.
    const known = await state();
    await seed(async db=>{
      await updateDoc(target(db),{adminPermissions:{admin:{books:true},legacy:{wheelList:true}}});
      await updateDoc(target(db,'readingState','current'),{wheel:['queued-result'],winner:'queued-result'});
      await setDoc(target(db,'readingWheelEntries','queued-result'),{title:'Queued result',author:''});
    });
    const original = await data(target(host,'readingBooks',known.current));
    const queued = await state();
    const next = await ok(as.saveBook(null,{title:'One more active read',author:'A',pages:110,rewardEligible:true}));
    await denied(gs.start(queued.revision,next.id));
    await denied(as.start(queued.revision,next.id,null,next,queued.winner));
    await ok(as.start(queued.revision,next.id,null,next));
    const multi = await state();
    same([multi.current,multi.winner],[next.id,queued.winner]);
    same(await data(target(host,'readingBooks',known.current)),original);
    await ok(gs.join({...original,id:known.current},'pages',3));
    await ok(gs.join(next,'pages',4));
    const activeIds=[known.current,next.id];
    await seed(db=>Promise.all(activeIds.map(id=>updateDoc(target(db,'readingProgress',id+'_guest'),
      {startedAt:Timestamp.fromMillis(Date.now()-10800000)}))));
    const previousRewards=await data(target(host,'readingRewards','cat'));
    await ok(Promise.all([gs.save({...original,id:known.current},0,'pages',original.pages,true),
      gs.save(next,0,'pages',next.pages,true)]));
    const currentRewards=await data(target(host,'readingRewards','cat'));
    same(currentRewards.completed,previousRewards.completed+2);
    for(const id of activeIds)assert(await data(target(host,'readingEvolution',id)));
    const beforeDelete = await data(target(host,'readingProgress',known.current+'_guest'));
    await denied(gs.archive(multi.revision,known.current));
    await ok(as.archive(multi.revision,known.current));
    same(await state(),multi);
    await ok(as.remove(multi.revision,known.current));
    const removed = await data(target(host,'readingBooks',known.current));
    await denied(gs.deleteRecord(known.current,removed.removedAt));
    await ok(as.deleteRecord(known.current,removed.removedAt));
    assert((await data(target(host,'readingBooks',known.current))).deletedAt);
    await assert.rejects(as.restore(known.current));
    await denied(updateDoc(target(admin,'readingBooks',known.current),{removedAt:null}));
    await denied(setDoc(target(admin,'readingBooks','recreated-original'),{...original,
      title:' '+original.title.toUpperCase()+' ',startedAt:null,archivedAt:null}));
    same(await data(target(host,'readingProgress',known.current+'_guest')),beforeDelete);
    same(await state(),multi);

    const deleted={...await data(target(host,'readingBooks',known.current)),id:known.current};
    const completedReward=await data(target(host,'readingRewards','cat'));
    const evolution=await data(target(host,'readingEvolution',deleted.id));
    const details={title:deleted.title.toUpperCase(),author:deleted.author,pages:deleted.pages};
    await denied(gs.reAdd(deleted,details));
    await denied(ls.reAdd(deleted,details));
    await assert.rejects(as.reAdd(deleted,{...details,author:'Another author'}));
    await assert.rejects(as.reAdd(deleted,{...details,pages:details.pages+1}));
    await denied(updateDoc(target(admin,'readingBooks',deleted.id),{removedAt:null,deletedAt:null,pages:details.pages+1}));
    const reAdds=await Promise.all([hs.reAdd(deleted,details),as.reAdd(deleted,details)]);
    same(reAdds.filter(Boolean).length,1);
    same(await hs.reAdd(deleted,details),false);
    same(await state(),multi);
    same(await data(target(host,'readingProgress',deleted.id+'_guest')),beforeDelete);
    same(await data(target(host,'readingRewards','cat')),completedReward);
    same(await data(target(host,'readingEvolution',deleted.id)),evolution);

    await ok(as.remove(multi.revision,deleted.id));
    const removedAgain=await data(target(host,'readingBooks',deleted.id));
    await ok(as.deleteRecord(deleted.id,removedAgain.removedAt));
    await assert.rejects(as.reAdd(deleted,details));
    await denied(as.enterWheel(multi.revision,details.title,details.author));
    await denied(ls.enterWheel(multi.revision,details.title,details.author));
    await assert.rejects(hs.enterWheel(multi.revision,details.title,'Another author'));
    await ok(hs.enterWheel(multi.revision,details.title,details.author));
    let winner=await state();
    same(winner.wheel.includes(deleted.id),true);
    same(Boolean((await data(target(host,'readingBooks',deleted.id))).deletedAt),true);
    await ok(hs.spin(winner.revision,true));
    winner=await state();
    same(winner.winner,deleted.id);
    const wheelStart={...await data(target(host,'readingBooks',deleted.id)),remove:false};
    await denied(gs.start(winner.revision,deleted.id,wheelStart));
    await denied(as.start(winner.revision,deleted.id,{...wheelStart,remove:true}));
    same(await state(),winner);
    await ok(as.start(winner.revision,deleted.id,wheelStart));
    same((await state()).current,deleted.id);
    same((await data(target(host,'readingBooks',deleted.id))).deletedAt,null);
    same(await data(target(host,'readingProgress',deleted.id+'_guest')),beforeDelete);
    same(await data(target(host,'readingRewards','cat')),completedReward);
    same(await data(target(host,'readingEvolution',deleted.id)),evolution);
    await assert.rejects(gs.save({...deleted,id:deleted.id},beforeDelete.revision,'pages',deleted.pages,true));
    same(await data(target(host,'readingRewards','cat')),completedReward);

    const untitledAuthor=await ok(as.saveBook(null,{title:'A Book Without an Author',author:'',pages:117,rewardEligible:true}));
    await ok(as.start((await state()).revision,untitledAuthor.id));
    await ok(gs.join(untitledAuthor,'pages',12));
    await ok(gs.setDnf(untitledAuthor.id,0,true));
    const authorlessProgress=await data(target(host,'readingProgress',untitledAuthor.id+'_guest'));
    const authorlessRef=target(host,'readingBooks',untitledAuthor.id);
    await ok(as.remove((await state()).revision,untitledAuthor.id));
    await ok(as.deleteRecord(untitledAuthor.id,(await data(authorlessRef)).removedAt));
    const exactSaved=await data(authorlessRef);
    const savedAuthorless={id:untitledAuthor.id,...exactSaved};
    await denied(gs.reAdd(savedAuthorless,untitledAuthor));
    await denied(ls.reAdd(savedAuthorless,untitledAuthor));
    await assert.rejects(as.reAdd(savedAuthorless,{...untitledAuthor,author:'Unverified Author'}));
    await assert.rejects(as.reAdd(savedAuthorless,{...untitledAuthor,pages:118}));
    await ok(as.reAdd(savedAuthorless,untitledAuthor));
    same(await data(authorlessRef),{...exactSaved,removedAt:null,deletedAt:null});
    await ok(as.remove((await state()).revision,untitledAuthor.id));
    await ok(as.deleteRecord(untitledAuthor.id,(await data(authorlessRef)).removedAt));
    const currentDeleted={id:untitledAuthor.id,...await data(authorlessRef)};
    const queueRev=(await state()).revision;
    await assert.rejects(hs.enterWheel(queueRev,untitledAuthor.title,''));
    await assert.rejects(hs.enterWheel(queueRev,untitledAuthor.title,'',null,savedAuthorless));
    await denied(ls.enterWheel(queueRev,untitledAuthor.title,'',null,currentDeleted));
    await denied(as.enterWheel(queueRev,untitledAuthor.title,'',null,currentDeleted));
    await ok(hs.enterWheel(queueRev,'a book without an author','',null,currentDeleted));
    const authorlessState=await state();
    same(authorlessState.wheel.includes(untitledAuthor.id),true);
    await seed(db=>updateDoc(target(db,'readingState','current'),{winner:untitledAuthor.id}));
    await denied(gs.start(authorlessState.revision,untitledAuthor.id,currentDeleted));
    await ok(as.start(authorlessState.revision,untitledAuthor.id,currentDeleted));
    const recovered=await data(authorlessRef);
    same(recovered.startedAt,currentDeleted.startedAt);
    same([recovered.title,recovered.author,recovered.pages,recovered.removedAt,recovered.deletedAt],
      [untitledAuthor.title,'',117,null,null]);
    same(await data(target(host,'readingProgress',untitledAuthor.id+'_guest')),authorlessProgress);
    same(await data(target(host,'readingRewards','cat')),completedReward);

    await seed(db=>updateDoc(target(db),{memberIds:['host','admin','legacy']}));
    await denied(getDocFromServer(guestRef));
    await denied(gs.setParticipation(id,'guest',true));
    console.log('Shared Bookshelf rules',JSON.stringify(counts));
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
