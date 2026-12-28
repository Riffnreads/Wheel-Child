const assert=require('node:assert/strict');
const fs=require('node:fs');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore');
const {doc,getDoc,setDoc,updateDoc,Timestamp}=sdk;
const plan=require('./plan-opening.cjs');
global.window={wc287SharedCare:require('../../scripts/shared-companion-care')};
global.document={dispatchEvent(){}};
global.localStorage={getItem:()=>null,setItem(){}};
require('../../scripts/wardrobe-wallet.js');

const uid='solo-reader', otherUid='solo-other';
const id='s~'+uid, creature='creature-original';
const wallet=(db,key=id)=>doc(db,'wcWardrobeWallets',key);
const source=(db,adventure)=>doc(wallet(db),'sources',adventure+'~'+creature);
const book=(db,adventure)=>doc(wallet(db),'books',adventure+'~b~same title');
const record=(db,adventure)=>doc(wallet(db),'soloAdventures',adventure);
const retired=(db,adventure)=>doc(wallet(db),'retiredBooks',adventure+'~b~same title');
const funds=async db=>{
 const {opening,earned,spent}=(await getDoc(wallet(db))).data();
 return opening+earned-spent;
};
const input=(adventure,opening,xp,marks)=>({adventure,activeCreature:creature,opening,
 creatures:[{id:creature,species:'otter',xp,care:{pet:0,play:0,feed:0}}],
 booksReviewed:true,books:[],retiredBooks:marks?[{title:'Same Title',marks}]:[]});

async function main(){
 const test=await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
   host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
 }});
 const a=test.authenticatedContext(uid).firestore();
 const b=test.authenticatedContext(uid).firestore();
 const other=test.authenticatedContext(otherUid).firestore();
 const freshUid='solo-new', fresh=test.authenticatedContext(freshUid).firestore();
 const admin=cb=>test.withSecurityRulesDisabled(ctx=>cb(ctx.firestore()));
 const scope=adventure=>({uid,id,adventure,group:'',host:true,creature,species:'otter'});
 let scopeA=scope('dawn'), scopeB=scope('dusk');
 const deviceA=window.WheelChildWallet.connect({...sdk,db:a,currentScope:()=>scopeA});
 const deviceB=window.WheelChildWallet.connect({...sdk,db:b,currentScope:()=>scopeB});
 try{
  const [opening]=plan([{approved:true,uid,opening:300,observed:[
   {path:'users/'+uid+'/adventures/main',updateTime:'2026-12-27T03:01:02.123456789Z'}
  ],adventures:[input('dawn',20,95,2),input('dusk',280,220,0)]}]);
  assert.equal(opening.scope,id);
  assert.equal(opening.creates.filter(record=>record.path.endsWith(creature)).length,2);
  assert(opening.creates.every(write=>write.currentDocument.exists===false));
  await admin(async db=>{
   for(const item of opening.creates)await setDoc(doc(db,item.path),item.data);
   await updateDoc(wallet(db),{stage:'open'});
   await setDoc(wallet(db,'g~buddy-solo-test'),{uid:'',group:'buddy-solo-test',opening:8,earned:0,spent:0});
   await setDoc(doc(db,'wcGroups','buddy-solo-test'),{hostId:uid,memberIds:[uid]});
   await setDoc(doc(db,'wcWardrobeSettings','cutover'),{enabled:true,enroll:true,purchases:true});
   await setDoc(doc(db,'users',freshUid,'adventures','main'),{snapshot:{'wheel-child-companions-v01':'[]'}});
   await setDoc(wallet(db,'s~'+freshUid),{uid:freshUid,group:'',opening:0,earned:0,spent:0,revision:0,
     source:'',product:'',stage:'closed',provenance:'grandfathered'});
   await setDoc(doc(db,'users',otherUid,'adventures','main'),{snapshot:{'wheel-child-companions-v01':'[{}]'}});
  });
  await deviceA.configure(uid);await deviceB.configure(uid);
  assert.equal(await funds(a),300);
  await assertFails(getDoc(wallet(other)));
  await assertFails(setDoc(wallet(a,'s~'+uid+'~dawn'),opening.creates[0].data));
  const otherDevice=window.WheelChildWallet.connect({...sdk,db:other,currentScope:()=>null});
  await otherDevice.configure(otherUid);
  assert.equal(otherDevice.enrollmentEnabled(otherUid),false);
  assert.equal((await getDoc(wallet(other,'s~'+otherUid))).exists(),false);
  await assertFails(setDoc(wallet(other,'s~'+otherUid),{uid:otherUid,group:'',opening:0,earned:0,spent:0,
    revision:0,source:'',product:'',stage:'open',provenance:'new'}));
  assert.equal((await getDoc(wallet(fresh,'s~'+freshUid))).data().opening,0);

  console.log("start care");
  const care=await Promise.all([deviceA.soloCare(scopeA,'pet'),deviceB.soloCare(scopeB,'pet')]);
  assert.deepEqual(care.map(item=>item.xp),[5,5]);
  assert.equal(await funds(a),325);
  assert.equal(await funds(b),325);
  assert.equal((await getDoc(source(a,'dawn'))).data().xp,100);
  assert.equal((await getDoc(source(b,'dusk'))).data().xp,225);
  console.log("start books");
  const attempt={type:'start',title:'Same Title',pages:90,position:0,restart:true,
   attempt:'cd9ca8b2-be27-4c8c-8907-e5ddfb61023f'};
  const [one,two]=await Promise.all([deviceA.soloBook(scopeA,attempt),deviceB.soloBook(scopeB,attempt)]);
  assert.equal(one.marks,2);assert.equal(two.marks,0);
  await assertFails(setDoc(retired(a,'dawn'),{marks:0}));
  await admin(async db=>{
   const started=Timestamp.fromMillis(Date.now()-3700000);
   await updateDoc(book(db,'dawn'),{started});
   await updateDoc(book(db,'dusk'),{started});
  });
  const progress={type:'progress',title:'Same Title',pages:90,position:45000};
  assert.equal((await deviceA.soloBook(scopeA,progress)).xp,0);
  assert.equal((await deviceB.soloBook(scopeB,progress)).xp,50);
  assert.deepEqual((await getDoc(book(a,'dawn'))).data().marks,2);
  assert.deepEqual((await getDoc(book(b,'dusk'))).data().marks,2);
  console.log("start purchases");
  const beforeBuy=await funds(a);
  const purchases=await Promise.all([deviceA.buy(scopeA,'river-court',300),deviceB.buy(scopeB,'river-court',300)]);
  assert(purchases.every(item=>item.owned));
  assert.equal(await funds(a),beforeBuy-300);
  const pooled=(await getDoc(wallet(a,'g~buddy-solo-test'))).data();
  assert.deepEqual([pooled.opening,pooled.earned,pooled.spent],[8,0,0]);
  console.log("retire dawn");
  await deviceA.retireSolo(uid,'dawn');
  assert.equal((await getDoc(record(a,'dawn'))).data().stage,'retired');
  await assert.rejects(deviceA.soloCare(scopeA,'feed'));
  assert.equal(await funds(b),beforeBuy-300);
  console.log("enroll new adventures");
  let freshScope={uid:freshUid,id:'s~'+freshUid,adventure:'wallet-solo-new-one',group:'',host:true,creature,species:'cat',newAdventure:true};
  const newDevice=window.WheelChildWallet.connect({...sdk,db:fresh,currentScope:()=>freshScope});
  await newDevice.configure(freshUid);
  await newDevice.enroll(freshScope,true);
  assert.equal((await getDoc(doc(wallet(fresh,'s~'+freshUid),'soloAdventures','wallet-solo-new-one'))).data().stage,'active');
  assert.equal((await newDevice.soloCare(freshScope,'pet')).xp,5);
  freshScope={...freshScope,adventure:'wallet-solo-new-two'};
  await newDevice.enroll(freshScope,true);
  assert.equal((await newDevice.soloCare(freshScope,'pet')).xp,5);
  console.log('Account-wide Solo: two devices earned and shared 325 tokens, identical creature/book IDs stayed separate, retired milestones did not replay, concurrent purchase spent once, Buddy and other account unaffected.');
 }finally{await test.cleanup();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
