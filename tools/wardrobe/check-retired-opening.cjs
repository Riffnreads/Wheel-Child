const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment,assertFails} = require('@firebase/rules-unit-testing');
const firestore = require('firebase/firestore');
const {doc,getDoc,setDoc,updateDoc,deleteDoc,serverTimestamp,Timestamp} = firestore;
const plan = require('./plan-opening.cjs');
const projectId = 'demo-wheel-child-wardrobe-accrual';
const uid = 'retired-reader';
const scope = {uid,id:'s~retired-reader',adventure:'study',group:'',creature:'otter',host:true};
const title = 'Old / Read';
const titleKey = 'study~b~old %2f read';
const wallet = db => doc(db,'wcWardrobeWallets',scope.id);
const book = db => doc(wallet(db),'books',titleKey);
const retired = db => doc(wallet(db),'retiredBooks',titleKey);
const source = db => doc(wallet(db),'sources',scope.adventure+'~'+scope.creature);
global.window = {wc287SharedCare:require('../../scripts/shared-companion-care.js')};
global.document = {dispatchEvent() {}};
global.localStorage = {getItem:()=>null,setItem() {}};
require('../../scripts/wardrobe-wallet.js');

async function main() {
  const env = await initializeTestEnvironment({projectId,firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  const owner = env.authenticatedContext(uid).firestore();
  const stranger = env.authenticatedContext('other-reader').firestore();
  const admin = callback => env.withSecurityRulesDisabled(ctx=>callback(ctx.firestore()));
  try {
    const observed = [{path:'users/'+uid+'/adventures/main',updateTime:'2026-12-28T03:01:02.123456789Z'}];
    const input = {uid,approved:true,opening:20,observed,adventures:[{
      adventure:scope.adventure,activeCreature:scope.creature,opening:20,booksReviewed:true,books:[],
      retiredBooks:[{title,marks:2}],creatures:[{id:scope.creature,xp:95,care:{pet:0,play:0,feed:0}}]
    }]};
    const [opening] = plan([input]);
    assert.equal(opening.opening,20);
    assert.deepEqual(opening.creates[3].data,{marks:2});
    assert(opening.creates.every(write=>write.currentDocument.exists===false));
    assert.equal(opening.conditions[0].currentDocument.updateTime,observed[0].updateTime);
    assert.throws(()=>plan([{...input,adventures:[{...input.adventures[0],retiredBooks:[{title,marks:2},{title:' old  /   read ',marks:3}]}]}]));
    await admin(async db=>{
      for (const write of opening.creates) await setDoc(doc(db,write.path),write.data);
      await setDoc(doc(db,'wcWardrobeSettings','cutover'),{enabled:true,enroll:false,purchases:false});
    });
    const initial = {title,pages:90,start:0,position:0,peak:0,started:serverTimestamp(),
      done:false,revision:0,creature:'',marks:0};
    await assertFails(getDoc(retired(stranger)));
    await assertFails(setDoc(retired(owner),{marks:1}));
    await assertFails(deleteDoc(retired(owner)));
    await assertFails(setDoc(book(owner),initial));
    await assertFails(setDoc(book(owner),{...initial,marks:3}));
    const app = window.WheelChildWallet.connect({...firestore,db:owner,currentScope:()=>scope});
    await app.configure(uid);
    const intent = {type:'start',title:' OLD  /   READ ',pages:90,position:0,restart:true,
      attempt:'9ea48fd6-d1b8-4420-abe4-cf637644cfc6'};
    const start = await app.soloBook(scope,intent);
    assert.equal(start.marks,2);
    assert.equal((await app.soloBook(scope,intent)).started,start.started);
    assert.equal((await getDoc(book(owner))).data().revision,0);
    assert.equal((await getDoc(source(owner))).data().xp,95);
    await assertFails(app.soloBook(scope,{type:'progress',title,pages:90,position:45000,expectedStart:start.started}));
    // Move only the test fixture clock; keep production's pace and hour requirements in force.
    await admin(db=>updateDoc(book(db),{started:Timestamp.fromMillis(Date.now()-3660000)}));
    const expectedStart = (await app.soloBook(scope,{type:'resume',title})).started;
    const progress = (type,position) => app.soloBook(scope,{type,title,pages:90,position,expectedStart});
    assert.deepEqual(await progress('progress',45000),{xp:0,done:false});
    assert.deepEqual(await progress('progress',67500),{xp:25,done:false});
    assert.equal((await progress('progress',67500)).xp,0);
    assert.deepEqual(await progress('finish',90000),{xp:50,done:true});
    assert.deepEqual(await progress('finish',90000),{xp:0,done:true});
    assert.equal((await getDoc(source(owner))).data().xp,170);
    const balance=(await getDoc(wallet(owner))).data();
    assert.deepEqual([balance.opening,balance.earned,balance.spent],[20,10,0]);
    assert.deepEqual((await getDoc(retired(owner))).data(),{marks:2});
    const restart=await app.soloBook(scope,{...intent,attempt:'3a41a439-c29a-4e7d-8d3b-73122623eb22'});
    assert.equal(restart.marks,4);
    assert.equal((await getDoc(source(owner))).data().xp,170);
    console.log('Retired Solo: exact 20 opening, marks-only private two-mark source, fresh start earns 0, pace denial, 50% earns 0, 75% +25, finish +50, duplicate +0, reopen/restart preserve marks. Direct lower/higher initial marks and retired mutation denied.');
  } finally {await env.cleanup();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
