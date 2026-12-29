'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {compileFunction}=require('node:vm');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
const {doc,collection,query,orderBy,limit,startAfter,getDocFromServer,getDocsFromServer,setDoc,
 updateDoc,writeBatch,runTransaction,arrayUnion,serverTimestamp,Timestamp}=sdk;
const dom={};
for(const path of ['buddy-news','shared-reading']){
  compileFunction(fs.readFileSync(require.resolve('../../scripts/'+path),'utf8'),['window'])(dom);
}
const group='buddy_fixture';
const path=['wcGroups',group];
const dbProject='demo-wheel-child-wardrobe-accrual';
const cfg=['wcBuddyNewsConfig','availability'];
const invite=uid=>['wcBuddyInvites',group+'_'+uid];
const post=id=>[...path,'buddyNews',id];
const point=uid=>[...path,'readingProgress','chapter_'+uid];
const wallet=['wcWardrobeWallets','g~'+group];
const receipt=['wcWardrobeReceipts','g~'+group+'~buddy-twin-flame-banner'];
const row=(db,id)=>getDocFromServer(doc(db,...post(id)));
const read=(db,p)=>getDocFromServer(doc(db,...p));
const ref=(db,p)=>doc(db,...p);
const seed=(db,p,value)=>setDoc(ref(db,p),value);
const old=Timestamp.fromMillis(Date.now()-4*3600000);
const recent=Timestamp.fromMillis(Date.now()-60000);
const price=150,product='buddy-twin-flame-banner';
const newsFor=(db,user)=>dom.WheelChildBuddyNews.connect({...sdk,db,uid:()=>user});

async function main(){
 const env=await initializeTestEnvironment({projectId:dbProject,firestore:{
   host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')}});
 try{
  await env.clearFirestore();
  const user=uid=>env.authenticatedContext(uid).firestore();
  const [host,guest,guestTab,outsider,removed]=['host','guest','guest','outsider','old-reader'].map(user);
  const anon=env.unauthenticatedContext().firestore();
  const admin=work=>env.withSecurityRulesDisabled(ctx=>work(ctx.firestore()));
  await admin(async db=>{
    await seed(db,path,{hostId:'host',name:'Fixture group',memberIds:['host','old-reader']});
    await seed(db,invite('old-reader'),{groupId:group,toId:'old-reader',fromId:'host',status:'accepted',createdAt:old});
    await seed(db,invite('guest'),{groupId:group,toId:'guest',fromId:'host',status:'pending',createdAt:recent});
    for(const [owner,friend] of [['host','guest'],['guest','host']])
      await seed(db,['wcFriendEdges',owner+'_'+friend],{owner,friend});
    await seed(db,[...path,'companionCare','_current'],{careId:'otter',stage:1,species:'otter',name:'Fixture',happiness:100,xp:0,careXP:0,level:1,tokens:0});
    await seed(db,[...path,'companionCare','otter'],{earned:0});
    await seed(db,['wcWardrobeReceipts','g~'+group+'~dragonfire'],{
      wallet:'g~'+group,product:'dragonfire',actor:'host',at:old
    });
    await seed(db,[...path,'readingBooks','chapter'],{title:'Fixture Title',author:'Fixture Author',pages:100,startedAt:old,archivedAt:null,rewardEligible:true});
    await seed(db,[...path,'readingState','current'],{current:'chapter',wheel:[],winner:'',revision:1});
    await seed(db,point('guest'),{uid:'guest',book:'chapter',mode:'pages',value:0,peak:0,start:0,startedAt:old,completedAt:null,revision:0});
    await seed(db,wallet,{opening:500,spent:0,earned:0,revision:0,source:'',product:'',stage:'open',group,uid:''});
    await seed(db,['wcWardrobeSettings','cutover'],{enabled:true,enroll:true,purchases:true});
  });
  await assertFails(row(host,'join-guest'));
  await assertFails(seed(host,cfg,{enabled:true,startsAt:recent}));
  await admin(db=>seed(db,cfg,{enabled:true,startsAt:recent}));
  await assertFails(row(guest,'join-guest'));
  await assertFails(row(outsider,'join-guest'));
  await assertFails(row(anon,'join-guest'));
  await assertFails(seed(guest,post('join-guest'),{actor:'guest',kind:'joined',at:serverTimestamp()}));
  // The upstream host can publish a stage without a server-validated unlock.
  // Its success is precisely why no News event may use it as an award proof.
  await updateDoc(ref(host,[...path,'companionCare','_current']),{stage:4});
  await assertFails(seed(host,post('evolve'),{actor:'host',kind:'evolution',at:serverTimestamp(),stage:4}));
  await assertFails(seed(host,post('cosmetic-dragonfire'),{actor:'host',kind:'cosmetic',product:'dragonfire',at:old}));
  const accept=(db)=>runTransaction(db,async tx=>{
    const pending=(await tx.get(ref(db,invite('guest')))).data();
    if(pending.status!=='pending')return false;
    tx.update(ref(db,path),{memberIds:arrayUnion('guest')});
    tx.update(ref(db,invite('guest')),{status:'accepted'});
    newsFor(db,'guest').join(tx,group,'guest');
    return true;
  });
  const joins=await Promise.allSettled([accept(guest),accept(guestTab)]);
  assert.equal(joins.filter(result=>result.status==='fulfilled'&&result.value).length,1);
  assert.equal((await row(host,'join-guest')).data().actor,'guest');
  assert.equal((await row(guest,'join-guest')).exists(),true);
  await assertFails(seed(guest,post('join-guest'),{actor:'guest',kind:'joined',at:serverTimestamp()}));

  const forge={kind:'reading',actor:'guest',book:'chapter',at:serverTimestamp(),revision:1,from:0,to:2,finished:false};
  await assertFails(seed(guest,post('read-chapter_guest_1'),forge));
  const mismatched=writeBatch(guest);
  mismatched.update(ref(guest,point('guest')),{value:49,peak:49000,revision:1});
  mismatched.set(ref(guest,post('read-chapter_guest_1')),forge);
  await assertFails(mismatched.commit());

  const save=db=>dom.WheelChildReading.connect({...sdk,db},group,'guest');
  dom.wcBuddyNewsStore=newsFor(guest,'guest');
  assert.equal(await dom.wcBuddyNewsStore.available('guest'),true);
  const raced=await Promise.allSettled([save(guest).save({id:'chapter',pages:100},0,'pages',50),
    save(guestTab).save({id:'chapter',pages:100},0,'pages',50)]);
  assert.equal(raced.filter(result=>result.status==='fulfilled').length,1);
  const milestone=(await row(host,'read-chapter_guest_1')).data();
  assert.deepEqual([milestone.from,milestone.to,milestone.finished],[0,2,false]);
  const rewards=[...path,'readingRewards','otter'];
  assert.equal((await read(host,rewards)).data().xp,50);
  await save(guest).save({id:'chapter',pages:100},1,'pages',100,true);
  const finish=(await row(host,'read-chapter_guest_2')).data();
  assert.deepEqual([finish.from,finish.to,finish.finished],[2,4,true]);
  assert.equal((await read(host,rewards)).data().xp,175);
  assert.equal((await read(host,[...path,'readingEvolution','chapter'])).data().uid,'guest');
  await assertFails(seed(host,post('cosmetic-'+product),{kind:'cosmetic',actor:'host',product,at:serverTimestamp()}));

  await runTransaction(host,async tx=>{
    const pool=(await tx.get(ref(host,wallet))).data();
    const groupData=(await tx.get(ref(host,path))).data();
    tx.set(ref(host,receipt),{wallet:'g~'+group,product,price,actor:'host',newRecipient:'host',
      recipients:groupData.memberIds,at:serverTimestamp()});
    tx.update(ref(host,wallet),{spent:pool.spent+price,revision:pool.revision+1,product});
    tx.set(ref(host,['wcWardrobePurchaseLinks','host']),{wallet:'g~'+group,product});
    for(const member of groupData.memberIds)
      tx.set(ref(host,['wcWardrobeGrants',member+'~'+product]),{uid:member,product});
  });
  await newsFor(host,'host').cosmetic(group,'host',product);
  await newsFor(host,'host').cosmetic(group,'host',product);
  const cosmetic=(await row(guest,'cosmetic-'+product)).data();
  assert.equal(cosmetic.kind,'cosmetic');
  assert.equal(cosmetic.at.isEqual((await read(host,receipt)).data().at),true);
  assert.equal((await read(host,wallet)).data().spent,150);
  const feed=collection(host,...path,'buddyNews');
  await assertFails(getDocsFromServer(feed));
  await assertFails(getDocsFromServer(query(feed,limit(17))));
  const first=await getDocsFromServer(query(feed,orderBy('at','desc'),limit(2)));
  const second=await getDocsFromServer(query(feed,orderBy('at','desc'),startAfter(first.docs.at(-1)),limit(2)));
  assert.deepEqual([...first.docs,...second.docs].map(item=>item.data().kind),['cosmetic','reading','reading','joined']);
  await assertFails(getDocsFromServer(query(collection(outsider,...path,'buddyNews'),limit(2))));
  assert.equal(milestone.xp,50);
  assert.equal(finish.xp,125);
  assert.equal(milestone.title,'Fixture Title');
  await assertFails(updateDoc(ref(host,post('read-chapter_guest_1')),{xp:75}));
  await assertFails(seed(guest,['wcGroups','unrelated','buddyNews','join-guest'],{kind:'joined',actor:'guest',at:serverTimestamp()}));
  const other={id:'second',pages:100,title:'Second Volume'};
  const otherPath=[...path,'readingBooks','second'];
  const progress=uid=>[...path,'readingProgress','second_'+uid];
  const service=save(guest);
  const enabled=dom.wcBuddyNewsStore;
  await admin(async db=>{
    await seed(db,otherPath,{title:other.title,author:'Author',pages:100,startedAt:old,archivedAt:null,rewardEligible:true});
    for(const id of ['guest','host'])await seed(db,progress(id),{uid:id,book:'second',mode:'percent',value:250,peak:25000,start:25000,revision:0,completedAt:null,startedAt:old});
  });
  const check=await enabled.points(group,'guest',other,['host','guest']);
  assert.ok(check.every(s=>s.includes('Started at or above 25%')));
  const evidence=dom.WheelChildBuddyNews.evidence;
  assert.match(evidence(other,'second','guest',{book:'second',uid:'guest',peak:30000}),/unverified/);
  assert.match(evidence({...other,rewardEligible:true},'second','guest',{book:'second',uid:'guest',peak:25500,start:0}),/Crossed 25%/);
  await service.setDnf('second',0,true);
  await assert.rejects(service.save(other,1,'percent',500));
  await service.setDnf('second',1,false);
  assert.equal((await row(host,'read-second_guest_1')).exists(),false);
  await service.save(other,2,'percent',300);
  assert.equal((await row(host,'read-second_guest_3')).exists(),false);
  for(const change of [{xp:25},{title:'Forged'},{actor:'host'}]){
    const attempt=writeBatch(guest);
    attempt.update(ref(guest,progress('guest')),{peak:50000,value:500,revision:4});
    attempt.set(ref(guest,post('read-second_guest_4')),{...forge,book:'second',revision:4,from:1,to:2,title:other.title,xp:500,...change});
    await assertFails(attempt.commit());
  }
  await service.save(other,3,'percent',500);
  const secondRow=(await row(host,'read-second_guest_4')).data();
  assert.deepEqual([secondRow.from,secondRow.to,secondRow.xp],[1,2,25]);
  await admin(db=>updateDoc(ref(db,otherPath),{removedAt:old,deletedAt:old}));
  await assert.rejects(service.save(other,4,'percent',750));
  await assert.rejects(enabled.points(group,'guest',other,['guest']));
  await admin(db=>updateDoc(ref(db,otherPath),{removedAt:null,deletedAt:null}));
  await service.save(other,4,'percent',400);
  await service.save(other,5,'percent',500);
  assert.equal((await read(host,rewards)).data().xp,200);
  await admin(db=>updateDoc(ref(db,cfg),{enabled:false}));
  await service.save(other,6,'percent',750);
  assert.equal((await read(host,rewards)).data().xp,225);
  await admin(db=>updateDoc(ref(db,cfg),{enabled:true}));
  assert.equal((await row(host,'read-second_guest_7')).exists(),false);
  console.log('PASS: multi-active, mixed units, started at 25%, missing legacy start, DNF, re-add retention, correction, stale gate retry, exact XP.');
  // Two readers update one fresh book at once. Each client has its own gated store.
  const pair={id:'pair',pages:200,title:'Concurrent Volume'};
  const hostClient={wcBuddyNewsStore:newsFor(host,'host')};
  compileFunction(fs.readFileSync(require.resolve('../../scripts/shared-reading'),'utf8'),['window'])(hostClient);
  const lead=hostClient.WheelChildReading.connect({...sdk,db:host},group,'host');
  assert.equal(await hostClient.wcBuddyNewsStore.available('host'),true);
  await admin(async db=>{
    await seed(db,[...path,'readingBooks','pair'],{title:pair.title,author:'Writer',pages:200,startedAt:old,archivedAt:null,rewardEligible:true});
    for(const uid of ['guest','host'])await seed(db,[...path,'readingProgress','pair_'+uid],{uid,book:'pair',mode:'pages',value:0,peak:0,start:0,revision:0,completedAt:null,startedAt:old});
  });
  await Promise.all([lead.save(pair,0,'pages',51),service.save(pair,0,'percent',300)]);
  for(const uid of ['host','guest']){
    const item=(await row(host,'read-pair_'+uid+'_1')).data();
    assert.deepEqual([item.actor,item.title,item.from,item.to,item.xp],[uid,pair.title,0,1,25]);
  }
  assert.equal((await read(host,rewards)).data().xp,275);
  const late={id:'late',pages:100,title:'Late'};
  await admin(db=>seed(db,[...path,'readingBooks','late'],{title:'Late',author:'Author',pages:100,startedAt:old,archivedAt:null,rewardEligible:true}));
  await service.join(late,'pages',85);
  assert.equal((await row(host,'read-late_guest_0')).exists(),false);
  await service.save(late,0,'pages',100,true);
  const lateEvent=(await row(host,'read-late_guest_1')).data();
  assert.deepEqual([lateEvent.from,lateEvent.to,lateEvent.finished,lateEvent.xp],[3,4,true,0]);
  assert.equal((await read(host,rewards)).data().xp,275);
  console.log('PASS: two simultaneous readers at 25.5% and 30%, +25 each; 85% baseline no backfill, subsequent finish zero XP.');
  const before=(await read(host,path)).data();
  await updateDoc(ref(host,path),{memberIds:before.memberIds.filter(uid=>uid!=='old-reader')});
  await assertFails(row(removed,'join-guest'));
  await assertFails(getDocsFromServer(query(collection(removed,...path,'buddyNews'),limit(2))));
  await admin(db=>updateDoc(ref(db,cfg),{enabled:false}));
  await assertFails(row(host,'join-guest'));
  console.log('PASS: default-off, host/current-reader access, pending/anonymous/outsider/removed denial, forged event denial, concurrent join/save dedupe, earned milestones/completion and single XP sum, shared cosmetic receipt and single debit, limited cursors, and no evolution event.');
 }finally{await env.cleanup();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
