const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment,assertFails} = require('@firebase/rules-unit-testing');
const firestore = require('firebase/firestore');
const {doc,getDoc,setDoc,writeBatch,Timestamp} = firestore;
const projectId = 'demo-wheel-child-wardrobe-accrual';
const host = 'lifecycle-host', reader = 'lifecycle-reader';
const group = host+'_pet-12345-fixture';
const id = 'g~'+group;
const original = 'creature-original';
const second = 'creature-f52d93bb-aaf6-456f-9633-231b5fa4bc12';
const groupRef = db => doc(db,'wcGroups',group);
const balance = (db,wallet=id) => doc(db,'wcWardrobeWallets',wallet);
const source = (db,creature=original,wallet=id) => doc(balance(db,wallet),'sources',creature);
const ledger = (db,creature=original) => doc(groupRef(db),'companionCare',creature);
const reward = db => doc(groupRef(db),'readingRewards',original);
const invitation = db => doc(db,'wcBuddyInvites',group+'_'+reader);
global.document = {dispatchEvent() {}};
Object.defineProperty(global.navigator,'onLine',{value:true,configurable:true});
const backing = new Map();
global.localStorage = {
  getItem: key => backing.get(key) || null,
  setItem: (key,value) => backing.set(key,value),
  removeItem: key => backing.delete(key)
};
global.window = {wc287SharedCare:require('../../scripts/shared-companion-care.js')};
require('../../scripts/wardrobe-wallet.js');
require('../../scripts/shared-reading.js');

async function main() {
  const env = await initializeTestEnvironment({projectId,firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  const h = env.authenticatedContext(host).firestore();
  const r = env.authenticatedContext(reader).firestore();
  const admin = task => env.withSecurityRulesDisabled(ctx=>task(ctx.firestore()));
  await admin(async db=>{
    await setDoc(doc(db,'wcWardrobeSettings','cutover'),{enabled:true,enroll:true});
    await setDoc(balance(db,'s~'+host),{uid:host,group:'',opening:0,earned:0,spent:0,
      revision:0,source:'',product:'',stage:'closed',provenance:'grandfathered'});
    await Promise.all([[host,reader],[reader,host]].map(([owner,friend])=>
      setDoc(doc(db,'wcFriendEdges',owner+'_'+friend),{owner,friend})));
  });
  let scope = {id,uid:host,group,creature:original,host:true};
  const store = window.WheelChildWallet.connect({...firestore,db:h,currentScope:()=>scope});
  await store.configure(host);
  try {
    await firestore.runTransaction(h,async tx=>{
      const enroll=await store.prepareGroupEnrollment(tx,group,host);
      tx.set(groupRef(h),{name:'New club',hostId:host,memberIds:[host]});
      enroll();
    });
    assert.deepEqual(await store.load(scope),{balance:0,open:false,owned:new Set()});
    await assertFails(setDoc(balance(h),{opening:30},{merge:true}));
    await assertFails(getDoc(balance(r)));
    await assertFails(setDoc(source(h,second),{species:'cat',xp:0,xpAt:0,careAt:0,readAt:0}));

    const actions = window.wc287SharedCare.service({...firestore,db:h,user:()=>host});
    const snapshot = (creature,species='cat') => ({species,name:'Fixture',stage:0,xp:0,level:1,
      happiness:100,careId:creature,careXP:0,tokens:0});
    const prepare = (creature,species) => actions.publish(group,host,snapshot(creature,species),
      {id:creature,species},()=>true,store.prepareSharedSource);
    assert.equal(await prepare(original,'cat'),true);
    const pet = await actions.mutate(group,original,'pet');
    assert.equal(pet.xp,5);
    assert.equal((await getDoc(ledger(h))).data().earned,5);
    await assertFails(setDoc(ledger(h,'_current'),{species:'dragon'},{merge:true}));
    await assertFails(setDoc(source(h),{xp:0,xpAt:0,careAt:0,readAt:0,species:'cat'}));

    const reading = window.WheelChildReading.connect({...firestore,db:h},group,host);
    await reading.initialize();
    const book = await reading.saveBook(null,{title:'New club first book',author:'Fixture',pages:100,rewardEligible:true});
    await reading.start(0,book.id);
    await reading.join(book,'pages',0);
    await assert.rejects(reading.save(book,0,'pages',100,true),/reading-time limit/);
    await admin(db=>setDoc(doc(groupRef(db),'readingProgress',book.id+'_'+host),
      {startedAt:Timestamp.fromMillis(Date.now()-2*3600000)},{merge:true}));
    await reading.save(book,0,'pages',100,true);
    assert.equal((await getDoc(reward(h))).data().xp,175);
    await store.settle(scope,original);
    assert.equal((await getDoc(source(h))).data().xp,180);
    assert.equal(await store.load(scope).then(result=>result.balance),10);
    console.log('New one-reader Buddy group: zero opening; server-paced completion 175 XP and Pet 5 XP, wallet 10.');

    await setDoc(invitation(h),{groupId:group,groupName:'New club',fromId:host,toId:reader,
      status:'pending',createdAt:firestore.serverTimestamp()});
    await assertFails(getDoc(ledger(r)));
    const acceptance = writeBatch(r);
    acceptance.update(groupRef(r),{memberIds:[host,reader]});
    acceptance.update(invitation(r),{status:'accepted'});
    await acceptance.commit();
    assert.equal((await getDoc(reward(r))).data().xp,175);
    const joinedCare = window.wc287SharedCare.service({...firestore,db:r,user:()=>reader});
    const pair = await Promise.all([actions.mutate(group,original,'play'),joinedCare.mutate(group,original,'play')]);
    assert.equal(pair.reduce((n,event)=>n+event.xp,0),10);
    await store.settle(scope,original);
    await store.settle(scope,original);
    assert.equal((await getDoc(source(h))).data().xp,190);
    assert.equal(await store.load(scope).then(result=>result.balance),10);
    assert.equal(await prepare(second,'wolf'),true);
    scope = {...scope,creature:second};
    assert.equal((await getDoc(source(h,second))).data().xp,0);
    await actions.mutate(group,second,'feed');
    await store.settle(scope,second);
    assert.equal((await getDoc(source(h,second))).data().xp,15);
    assert.equal(await prepare(original,'cat'),true);
    scope = {...scope,creature:original};
    assert.equal((await getDoc(source(h))).data().xp,190);
    assert.equal((await getDoc(ledger(h))).data().earned,15);
    assert.equal((await getDoc(reward(h))).data().completed,1);
    assert.equal(await store.load(scope).then(result=>result.balance),10);
    await setDoc(doc(h,'users',host,'adventures','main'),{snapshot:{'wheel-child-prototype-v01':'{"tokens":9999999,"books":400}'}});
    await setDoc(ledger(h,'_current'),{tokens:9999999},{merge:true});
    await store.settle(scope,original);
    assert.equal(await store.load(scope).then(result=>result.balance),10);
    console.log('Old-tab private save and presentation checkpoint accepted, while their mutable balances had no effect on protected funds.');
    console.log('Real invite acceptance and concurrent Play retained the first ledger and one evolution credit. Switching to a new Wolf and back retained both source checkpoints and the 10-token wallet.');

    const soloId = 's~'+host;
    const soloSource = (db,creature,adventure='wallet-solo-new-solo')=>source(db,adventure+'~'+creature,soloId);
    const soloRecord = (db,adventure)=>doc(balance(db,soloId),'soloAdventures',adventure);
    await admin(db=>setDoc(doc(db,'users',host,'adventures','main'),{snapshot:{'wheel-child-companions-v01':'[]'}}));
    scope = {id:soloId,uid:host,group:'',adventure:'wallet-solo-new-solo',creature:original,species:'cat',host:true,newAdventure:true};
    await store.enroll(scope,true);
    assert.equal((await store.soloCare(scope,'pet')).xp,5);
    scope = {...scope,creature:second,species:'wolf',newCreature:true};
    await store.enroll(scope,true);
    assert.equal((await store.soloCare(scope,'feed')).xp,15);
    scope = {...scope,creature:original,species:'cat',newCreature:false};
    await assertFails(setDoc(soloSource(h,original),{xp:10,action:'pet',care:{pet:firestore.serverTimestamp(),play:0,feed:0}},{merge:true}));
    await assert.rejects(store.soloCare(scope,'pet'),/another tab/);
    await store.enroll(scope,true);
    assert.equal((await store.soloCare(scope,'pet')).xp,0);
    assert.equal((await getDoc(soloSource(h,original))).data().xp,5);
    assert.equal((await getDoc(soloSource(h,second))).data().xp,15);
    console.log('Solo registered both stable IDs. An inactive-source write was denied and reselecting the original kept its cooldown.');

    const soloRead = doc(balance(h,soloId),'books','wallet-solo-new-solo~b~offline continuation');
    await store.soloBook(scope,{type:'start',title:'Offline continuation',pages:100,position:0});
    await admin(db=>setDoc(doc(balance(db,soloId),'books','wallet-solo-new-solo~b~offline continuation'),
      {started:Timestamp.fromMillis(Date.now()-2*3600000)},{merge:true}));
    const checkpoint = await store.soloBook(scope,{type:'resume',title:'Offline continuation'});
    assert(store.deferSolo(scope,{type:'progress',title:'Offline continuation',pages:100,position:50000},checkpoint.started));
    Object.defineProperty(global.navigator,'onLine',{value:false,configurable:true});
    await store.flushSolo(scope);
    assert.equal((await getDoc(soloRead)).data().position,0);
    Object.defineProperty(global.navigator,'onLine',{value:true,configurable:true});
    assert.equal(await store.flushSolo(scope),0);
    assert.equal(await store.flushSolo(scope),0);
    assert.equal((await getDoc(soloRead)).data().position,50000);
    assert.equal((await getDoc(soloSource(h,original))).data().xp,55);
    assert(store.deferSolo(scope,{type:'progress',title:'Offline continuation',pages:100,position:50000},checkpoint.started));
    assert.equal(await store.flushSolo(scope),0);
    assert.equal((await getDoc(soloSource(h,original))).data().xp,55);
    assert(store.deferSolo(scope,{type:'progress',title:'Offline continuation',pages:100,position:75000},checkpoint.started));
    await admin(db=>setDoc(doc(balance(db,soloId),'books','wallet-solo-new-solo~b~offline continuation'),
      {started:Timestamp.now()},{merge:true}));
    assert.equal(await store.flushSolo(scope),1);
    assert.equal((await getDoc(soloRead)).data().position,50000);
    assert.equal((await getDoc(soloSource(h,original))).data().xp,55);
    assert(store.deferSolo(scope,{type:'start',title:'Offline-only baseline',pages:100,position:0},0));
    assert(store.deferSolo(scope,{type:'progress',title:'Offline-only baseline',pages:100,position:50000},0));
    assert.equal(await store.flushSolo(scope),1);
    assert.equal((await getDoc(doc(balance(h,soloId),'books','wallet-solo-new-solo~b~offline-only baseline'))).data().start,50000);
    assert.equal((await getDoc(soloSource(h,original))).data().xp,55);
    const intent='51180012-f4e7-4fe0-b2f2-8eb0c6478d0e';
    const interrupted={title:'Lost start response',type:'start',pages:100,position:0,attempt:intent,restart:true};
    await store.soloBook(scope,interrupted);
    assert(store.deferSolo(scope,interrupted,0));
    assert(store.deferSolo(scope,{title:interrupted.title,type:'progress',pages:100,position:25000},0));
    const interruptedBook=doc(balance(h,soloId),'books','wallet-solo-new-solo~b~lost start response');
    await admin(db=>setDoc(doc(balance(db,soloId),'books','wallet-solo-new-solo~b~lost start response'),
      {started:Timestamp.fromMillis(Date.now()-3600000)},{merge:true}));
    const startedBefore=(await getDoc(interruptedBook)).data().started.toMillis();
    assert.equal(await store.flushSolo(scope),1); // The earlier different-book-session conflict stays saved.
    assert.equal((await getDoc(interruptedBook)).data().started.toMillis(),startedBefore);
    assert.equal((await getDoc(interruptedBook)).data().marks,1);
    assert.equal(await store.flushSolo(scope),1);
    assert.equal((await getDoc(soloSource(h,original))).data().xp,80);
    console.log('Reconnect credited the existing paced read once. An offline-started read enrolled at its 50% baseline and awarded zero retroactive XP. A lost start response reused the same intent and paid the later milestone once.');

    const leviathan = soloId;
    scope = {...scope,id:leviathan,adventure:'wallet-solo-leviathan-fixture',species:'leviathan'};
    await store.enroll(scope,true);
    assert.equal((await store.soloCare(scope,'pet')).xp,5);
    const creature = soloSource(h,original,'wallet-solo-leviathan-fixture');
    const unlock = doc(h,'wcWardrobeUnlocks',host);
    await assertFails(setDoc(unlock,{wallet:leviathan,creature:'wallet-solo-leviathan-fixture~'+original}));
    await assertFails(setDoc(creature,{eligible:10},{merge:true}));
    await store.soloBook(scope,{type:'start',title:'Leviathan final qualifying book',pages:100,position:0});
    await admin(async db=>{
      await setDoc(soloSource(db,original,'wallet-solo-leviathan-fixture'),{eligible:9},{merge:true});
      await setDoc(doc(balance(db,leviathan),'books','wallet-solo-leviathan-fixture~b~leviathan final qualifying book'),
        {started:Timestamp.fromMillis(Date.now()-2*3600000)},{merge:true});
    });
    await store.soloBook(scope,{type:'finish',title:'Leviathan final qualifying book',pages:100,position:100000});
    assert.equal((await getDoc(creature)).data().eligible,10);
    assert.deepEqual((await getDoc(unlock)).data(),{wallet:leviathan,creature:'wallet-solo-leviathan-fixture~'+original});
    await assertFails(getDoc(doc(r,'wcWardrobeUnlocks',host)));
    const behemoth='creature-a71cf083-f2e6-4dab-a916-61128f593816';
    scope = {...scope,creature:behemoth,species:'behemoth',newCreature:true};
    await store.enroll(scope,true);
    assert.equal((await getDoc(soloSource(h,behemoth,'wallet-solo-leviathan-fixture'))).data().species,'behemoth');
    console.log('The protected tenth Leviathan completion at qualifying happiness awarded a permanent Behemoth unlock. Direct source mutation and premature or cross-account unlock were denied.');

    const capacity = db=>doc(db,'wcWardrobeCapacity',host);
    await admin(async db=>{
      const slots=(await getDoc(capacity(db))).data().slots;
      for(let i=2;i<10;i++){
        const defined='s~'+host+'~fixture-'+i;
        slots['s'+i]=defined;
        await setDoc(soloRecord(db,'fixture-'+i),{stage:'active',slot:'s'+i});
      }
      await setDoc(capacity(db),{slots},{merge:true});
    });
    scope = {...scope,id:soloId,adventure:'wallet-solo-after-cap',creature:original,species:'cat',newCreature:false};
    await assert.rejects(store.enroll(scope,true),/10 active Solo adventures/);
    await assertFails(setDoc(capacity(h),{slots:{}},{merge:true}));
    await store.retireSolo(host,'wallet-solo-new-solo');
    await store.enroll(scope,true);
    assert.equal((await getDoc(soloRecord(h,'wallet-solo-after-cap'))).data().slot,'s0');
    assert.equal((await getDoc(soloRecord(h,'wallet-solo-new-solo'))).data().stage,'retired');
    assert.equal((await getDoc(soloSource(h,original))).data().xp,80);
    console.log('Capacity limit denied an eleventh Solo. Retirement freed its slot while preserving the original wallet and source.');
    await admin(async db=>{
      const slots=(await getDoc(capacity(db))).data().slots;
      const batch=writeBatch(db);
      for(let i=1;i<20;i++){
        const ghost=host+'_pet-2000000-'+i;
        const candidate='g~'+ghost;
        slots['b'+i]=candidate;
        batch.set(doc(db,'wcGroups',ghost),{hostId:host,memberIds:[host],name:'Fixture group '+i});
        batch.set(balance(db,candidate),{group:ghost,stage:'open',slot:'b'+i});
      }
      batch.set(capacity(db),{slots},{merge:true});
      await batch.commit();
    });
    const replacement=host+'_pet-345678-replacement';
    const createGroup=(id=replacement)=>firestore.runTransaction(h,async tx=>{
      const create=await store.prepareGroupEnrollment(tx,id,host);
      tx.set(doc(h,'wcGroups',id),{name:'Replacement',hostId:host,memberIds:[host]});
      create();
    });
    await assert.rejects(createGroup(),/20 active Buddy Reads/);
    await admin(async db=>{
      await setDoc(doc(groupRef(db),'hostDepartures',host),{departedAt:firestore.serverTimestamp()});
      await setDoc(doc(db,'wcGroups',host+'_pet-2000000-1'),{closedAt:firestore.serverTimestamp(),memberIds:[]},{merge:true});
    });
    const whileHosting=host+'_pet-345679-closedslot';
    await createGroup(whileHosting);
    assert.equal((await getDoc(balance(h,'g~'+whileHosting))).data().slot,'b1');
    assert.equal((await getDoc(capacity(h))).data().slots.b0,id);
    console.log('A stale host-departure receipt did not free a group the creator still hosts. A closed group freed its own slot.');
    const transfer=writeBatch(h);
    transfer.update(groupRef(h),{hostId:reader,memberIds:[reader],ownershipTransferredAt:firestore.serverTimestamp()});
    transfer.set(doc(groupRef(h),'hostDepartures',host),{departedAt:firestore.serverTimestamp()});
    await transfer.commit();
    await createGroup();
    assert.equal((await getDoc(balance(h,'g~'+replacement))).data().slot,'b0');
    assert.equal((await getDoc(balance(r))).data().earned,10);
    console.log('The Buddy cap denied a twenty-first group. Transfer freed the original host’s slot and the successor retained the 10-token wallet.');


  } finally { await env.cleanup(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
