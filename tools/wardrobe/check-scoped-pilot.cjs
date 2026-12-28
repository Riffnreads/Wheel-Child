const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');
const {doc, getDoc, setDoc, runTransaction, writeBatch, Timestamp} = sdk;
const plan = require('./plan-opening.cjs');
global.window = {wc287SharedCare:require('../../scripts/shared-companion-care.js')};
global.document = {dispatchEvent() {}};
global.localStorage = {getItem:()=>null,setItem(){}};
require(process.argv[4] || '../../scripts/wardrobe-wallet.js');

const uid = 'outside-pilot';
const walletId = 's~'+uid;
const creature = 'creature-original';
const originalGroup = uid+'_pet-10000-existing';
const newGroup = uid+'_pet-20000-legacy';
const pilot = 'pilot-host';
const establish = {uid,group:'',opening:0,earned:0,spent:0,revision:0,source:'',product:'',stage:'open',provenance:'new'};
const wallet = (db,id=walletId)=>doc(db,'wcWardrobeWallets',id);
const save = db=>doc(db,'users',uid,'adventures','main');
const group = (db,id)=>doc(db,'wcGroups',id);
const flags = {enabled:true,enroll:true,purchases:false};
const original = {'wheel-child-companions-v01':'[{"id":"old-book-room"}]',
  'wheel-child-prototype-v01':'{"tokens":87,"books":3,"xp":95}'};

async function main(){
  const baseline = process.argv[3]==='baseline';
  const env = await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  await env.clearFirestore();
  const reader = env.authenticatedContext(uid).firestore();
  const pilotDb = env.authenticatedContext(pilot).firestore();
  const operator = callback=>env.withSecurityRulesDisabled(context=>callback(context.firestore()));
  let scope={uid,id:walletId,adventure:'old-book-room',group:'',creature,species:'cat',host:true};
  const store=window.WheelChildWallet.connect({...sdk,db:reader,currentScope:()=>scope});
  try{
    await operator(async db=>{
      await setDoc(doc(db,'wcWardrobeSettings','cutover'),flags);
      await setDoc(save(db),{snapshot:original});
      for(const owner of [uid,pilot]){
        const id=owner===uid?originalGroup:pilot+'_pet-10000-unreviewed';
        await setDoc(group(db,id),{name:'Established Buddy',hostId:owner,memberIds:[owner]});
        await setDoc(doc(group(db,id),'companionCare','_current'),{tokens:34,careId:creature});
      }
      await setDoc(wallet(db,'s~'+pilot),{...establish,uid:pilot,stage:'closed',provenance:'grandfathered'});
    });
    await store.configure(uid);
    assert.deepEqual(await store.soloCare(scope,'pet'),{legacy:true});
    assert.deepEqual(await store.soloBook(scope,{type:'start',title:'Repeat me',pages:90,position:0}),{legacy:true});
    assert.deepEqual((await getDoc(save(reader))).data().snapshot,original);

    // A signed-in client can legitimately overwrite its editable save. The empty
    // registry in that write is never reliable proof of a new account.
    await setDoc(save(reader),{snapshot:{...original,'wheel-child-companions-v01':'[]'}});
    if(baseline){
      await store.ensureSoloAccount(uid);
      assert.equal((await getDoc(wallet(reader))).data().opening,0);
      assert.equal((await getDoc(save(reader))).data().snapshot['wheel-child-prototype-v01'],original['wheel-child-prototype-v01']);
      console.log('Reproduced on exact core: an established UID with a mutable empty registry enrolled a zero Solo wallet while 87 historical tokens still existed in the save.');
      return;
    }
    assert.equal(store.enrollmentEnabled(uid),false);
    assert.equal(store.protectedSolo(scope),false);
    await assertFails(setDoc(wallet(reader),establish));
    await setDoc(save(reader),{snapshot:original});
    assert.equal((await getDoc(wallet(reader))).exists(),false);
    assert.equal((await store.load(scope)).balance,null);

    const create = (db,id,owner,client)=>runTransaction(db,async tx=>{
      const enroll=await client.prepareGroupEnrollment(tx,id,owner);
      tx.set(group(db,id),{name:'New Buddy',hostId:owner,memberIds:[owner]});
      enroll?.();
    });
    await create(reader,newGroup,uid,store);
    assert.equal((await getDoc(wallet(reader,'g~'+newGroup))).exists(),false);
    const outsideAttempt=uid+'_pet-30000-direct';
    const direct=writeBatch(reader);
    direct.set(group(reader,outsideAttempt),{name:'Direct',hostId:uid,memberIds:[uid]});
    direct.set(doc(reader,'wcWardrobeCapacity',uid),{slots:{b0:'g~'+outsideAttempt},wallet:'g~'+outsideAttempt,slot:'b0'});
    direct.set(wallet(reader,'g~'+outsideAttempt),{...establish,uid:'',adventure:'',group:outsideAttempt,
      initialCreature:creature,createdBy:uid,slot:'b0'});
    await assertFails(direct.commit());
    assert.equal((await getDoc(group(reader,outsideAttempt))).exists(),false);
    assert.equal((await getDoc(doc(reader,'wcWardrobeCapacity',uid))).exists(),false);
    const pilotScope={...scope,uid:pilot,id:'s~'+pilot,adventure:'wallet-solo-new-pilot-room',newAdventure:true};
    let activePilotScope=pilotScope;
    const pilotStore=window.WheelChildWallet.connect({...sdk,db:pilotDb,currentScope:()=>activePilotScope});
    await pilotStore.configure(pilot);
    assert(pilotStore.enrollmentEnabled(pilot));
    activePilotScope={...pilotScope,adventure:'pet-10001-unreviewed'};
    await assertFails(pilotStore.enroll(activePilotScope,true));
    assert.equal((await getDoc(doc(wallet(pilotDb,'s~'+pilot),'soloAdventures','pet-10001-unreviewed'))).exists(),false);
    activePilotScope=pilotScope;
    await pilotStore.enroll(pilotScope,true);
    assert.equal((await pilotStore.soloCare(pilotScope,'pet')).xp,5);
    const pilotGroup=pilot+'_pet-40000-new';
    await create(pilotDb,pilotGroup,pilot,pilotStore);
    assert.equal((await getDoc(wallet(pilotDb,'g~'+pilotGroup))).data().opening,0);
    for(const [db,id] of [[reader,originalGroup],[pilotDb,pilot+'_pet-10000-unreviewed']]){
      assert.equal((await getDoc(wallet(db,'g~'+id))).exists(),false);
      assert.equal((await getDoc(doc(group(db,id),'companionCare','_current'))).data().tokens,34);
    }
    assert.equal((await getDoc(save(reader))).data().snapshot['wheel-child-prototype-v01'],original['wheel-child-prototype-v01']);

    // A later independently authorized create-only opening carries the balance
    // and retired marks. It cannot be replayed, even by the operator.
    const observed='2026-12-27T03:01:02.123456789Z';
    const [opening]=plan([{approved:true,uid,opening:87,observed:[{path:'users/'+uid+'/adventures/main',updateTime:observed}],
      adventures:[{adventure:scope.adventure,opening:87,activeCreature:creature,creatures:[{id:creature,species:'cat',xp:95,
      care:{pet:0,play:0,feed:0}}],booksReviewed:true,books:[],retiredBooks:[{title:'Repeat me',marks:2}]}]}]);
    assert(opening.creates.every(item=>item.currentDocument.exists===false));
    const commit = () => fetch('http://127.0.0.1:8796/v1/projects/demo-wheel-child-wardrobe-accrual/databases/(default)/documents:commit',{
      method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({
        writes:opening.creates.map(item=>({update:{
          name:'projects/demo-wheel-child-wardrobe-accrual/databases/(default)/documents/'+item.path,
          fields:Object.fromEntries(Object.entries(item.data).map(([key,value])=>[key,encode(value)]))
        },currentDocument:item.currentDocument}))
      })
    });
    assert.equal((await commit()).status,200);
    assert.notEqual((await commit()).status,200);
    assert.equal((await store.load(scope)).balance,87);
    assert.equal((await store.soloCare(scope,'pet')).xp,5);
    assert.equal((await store.soloCare(scope,'pet')).xp,0);
    assert.equal((await store.load(scope)).balance,97);
    const book=await store.soloBook(scope,{type:'start',title:'Repeat me',pages:90,position:0});
    assert.equal(book.marks,2);
    const path=doc(wallet(reader),'books',scope.adventure+'~b~repeat me').path;
    await operator(db=>setDoc(doc(db,path),{started:Timestamp.fromMillis(Date.now()-7200000)},{merge:true}));
    assert.equal((await store.soloBook(scope,{type:'progress',title:'Repeat me',pages:90,position:45000})).xp,0);
    assert.equal((await store.load(scope)).balance,97);
    assert.equal((await getDoc(save(reader))).data().snapshot['wheel-child-prototype-v01'],original['wheel-child-prototype-v01']);
    assert.equal((await getDoc(wallet(reader,'g~'+originalGroup))).exists(),false);
    console.log('Scoped pilot: outsider save 87 preserved; zero Solo and Buddy wallet creates denied; legacy group creation and other balances preserved; pilot zero Solo/Buddy scopes accepted; later create-only opening preserved 87 and two retired marks, replay denied, eligible Pet credited once (87 → 97).');
  }finally{await env.cleanup();}
}
function encode(value){
  if(typeof value==='number')return {integerValue:String(value)};
  if(typeof value==='string')return {stringValue:value};
  if(typeof value==='boolean')return {booleanValue:value};
  return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}};
}
main().catch(error=>{console.error(error);process.exitCode=1;});
