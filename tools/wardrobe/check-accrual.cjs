const assert = require('node:assert/strict');
const fs = require('node:fs');
const sharedCare = require('../../scripts/shared-companion-care.js');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const {Timestamp, doc, getDoc, setDoc, writeBatch, serverTimestamp, runTransaction} = require('firebase/firestore');

const group = 'wardrobe-group';
const shared = 'shared';
const solo = 's~solo-user';
const soloSource='fixture~cat';
const petCooldown = 4 * 3600 * 1000;
const wallet = (db,id) => doc(db,'wcWardrobeWallets',id);
const source = (db,id,creature) => doc(wallet(db,id),'sources',id===solo?'fixture~'+creature:creature);
const book = (db,id) => doc(wallet(db,solo),'books','fixture~b~'+id);
const care = (db,id) => doc(db,'wcGroups',group,'companionCare',id);
const receipt = (db,id,product) => doc(db,'wcWardrobeReceipts',id+'~'+product);
const grant = (db,uid,product) => doc(db,'wcWardrobeGrants',uid+'~'+product);
const starter = 'royal-archivist';
const roster = ['host','reader','third','fourth','fifth'];
const read = (db,id) => doc(db,'wcGroups',group,'readingRewards',id);

async function settle(db, id, creature, xp, walletUpdate, extras = {}) {
  const batch = writeBatch(db);
  batch.update(source(db,id,creature),{xp,...extras});
  if(walletUpdate) batch.update(wallet(db,id),{source:creature,...walletUpdate});
  await batch.commit();
}

async function main() {
  const env = await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  const as = uid => env.authenticatedContext(uid).firestore();
  const host = as('host'), reader = as('reader'), owner = as('solo-user'), pending = as('pending');
  const before = Date.now();
  const oneHour = 3600000;
  try {
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore(), batch = writeBatch(db);
      batch.set(doc(db,'wcGroups',group),{hostId:'host',memberIds:['host','reader','pending']});
      for (const [uid,status] of [['reader','accepted'],['pending','pending']]) {
        batch.set(doc(db,'wcBuddyInvites',group+'_'+uid),{groupId:group,toId:uid,status});
      }
      for(const uid of roster.slice(2)) batch.set(doc(db,'wcBuddyInvites',group+'_'+uid),
        {groupId:group,toId:uid,status:'accepted'});
      batch.set(wallet(db,shared),{group,uid:'',opening:315,earned:0,spent:0,revision:0,source:'',product:'',stage:'open'});
      batch.set(wallet(db,solo),{group:'',uid:'solo-user',opening:410,earned:0,spent:0,revision:0,source:'',product:'',stage:'closed'});
      for (const [name,anchor,careXP,readingXP] of [['wolf',95,15,110],['otter',210,40,100]]) {
        batch.set(source(db,shared,name),{xp:anchor,xpAt:anchor,careAt:10,readAt:100});
        const ledger = sharedCare.seed({happiness:100},'host',before);
        batch.set(care(db,name),{...ledger,earned:careXP});
        batch.set(read(db,name),{xp:readingXP});
      }
      batch.set(care(db,'_current'),{careId:'wolf',tokens:500000,careXP:0,
        species:'wolf',name:'Wolf',stage:0,xp:0,level:1,happiness:100});
      batch.set(doc(wallet(db,solo),'soloAdventures','fixture'),{stage:'active',creature:'cat'});
      batch.set(source(db,solo,'cat'),{xp:95,care:{pet:before-petCooldown-5000,play:0,feed:0},action:'',book:''});
      batch.set(book(db,'after the hour'),{title:'After the Hour',pages:90,start:0,position:0,peak:0,
        done:false,started:Timestamp.fromMillis(before-oneHour-5000),revision:0,creature:'',marks:0});
      batch.set(book(db,'from eighty'),{title:'From Eighty',pages:90,start:72000,position:72000,peak:72000,
        done:false,started:Timestamp.fromMillis(before),revision:0,creature:'',marks:0});
      await batch.commit();
    });
    await assertFails(setDoc(source(host,shared,'fabricated'),{xp:1000,xpAt:0,careAt:0,readAt:0}));
    await assertFails(settle(host,shared,'wolf',111,{earned:10,revision:1}));
    await assertFails(settle(host,shared,'wolf',110,null));
    await assertFails(settle(pending,shared,'wolf',110,{earned:10,revision:1}));
    await settle(reader,shared,'wolf',110,{earned:10,revision:1});
    await settle(host,shared,'otter',240,{earned:25,revision:2});
    await assertFails(settle(host,shared,'wolf',110,{earned:35,revision:3}));
    assert.equal((await getDoc(wallet(host,shared))).data().earned,25);
    assert.equal((await getDoc(wallet(host,shared))).data().opening,315);
    console.log('Shared: 95→110 and 210→240 verified independently, combined +25; wrong delta, unlinked rollup, pending and replay denied.');

    const careService = (db,uid)=>sharedCare.service({db,user:()=>uid,doc,runTransaction});
    const acted = await careService(host,'host').mutate(group,'wolf','play');
    assert.equal(acted.xp,10);
    await settle(host,shared,'wolf',120,null);
    await setDoc(care(host,'_current'),{careId:'otter',tokens:700000,careXP:0,
      species:'otter',name:'Otter',stage:0,xp:0,level:1,happiness:100});
    await assertFails(settle(host,shared,'otter',700000,{earned:999999,revision:3}));
    const nextAct = await careService(reader,'reader').mutate(group,'otter','feed');
    assert.equal(nextAct.xp,15);
    await settle(host,shared,'otter',255,null);
    assert.equal((await getDoc(wallet(host,shared))).data().earned,25);
    console.log('Normal production care action accepted for both selected companions in turn. Mutable host pointer did not add spendable tokens.');

    // A timestamp transform normally resolves to a timestamp rather than an integer.
    // Stamp the transaction with request.time, which rules compare as a timestamp.
    const soloCare = writeBatch(owner);
    soloCare.update(source(owner,solo,'cat'),{xp:100,action:'pet','care.pet':serverTimestamp()});
    soloCare.update(wallet(owner,solo),{source:soloSource,earned:10,revision:1});
    await soloCare.commit();
    const early = writeBatch(owner);
    early.update(source(owner,solo,'cat'),{xp:105,action:'pet','care.pet':serverTimestamp()});
    await assertFails(early.commit());
    await assertFails(settle(owner,solo,'cat',101,null,{action:'give XP'}));
    console.log('Solo: eligible Pet rolls over +10 tokens. Immediate replay and unsupported XP command denied.');

    await setDoc(book(owner,'new book'),{title:'New Book',pages:90,start:0,position:0,peak:0,
      done:false,started:serverTimestamp(),revision:0,creature:'',marks:0});
    await assertFails(setDoc(book(owner,'new book'),{position:90000,peak:90000,done:true,revision:1,creature:soloSource},{merge:true}));
    await assertFails(setDoc(book(owner,'new book'),{pages:1,position:1000,peak:1000,revision:1,creature:soloSource},{merge:true}));
    const progress = async (position,peak,revision,done=false,xp=null,aggregate=null) => {
      const batch = writeBatch(owner);
      batch.update(book(owner,'after the hour'),{position,peak,revision,done,creature:soloSource,marks:Math.floor(peak/22500)});
      if(xp!==null) batch.update(source(owner,solo,'cat'),{xp,action:'read',book:'fixture~b~after the hour'});
      if(aggregate) batch.update(wallet(owner,solo),{source:soloSource,...aggregate});
      await batch.commit();
    };
    await assertFails(progress(45000,45000,1));
    await progress(45000,45000,1,false,150);
    await assertFails(progress(0,0,2));
    await progress(0,45000,2);
    await progress(45000,45000,3);
    await progress(90000,90000,4,true,225,{earned:25,revision:2});
    await assertFails(progress(90000,90000,5,true,250));
    await assertFails(setDoc(book(owner,'after the hour'),{pages:90,start:0,position:0,peak:0,done:false,
      started:serverTimestamp(),revision:5,creature:'',marks:0},{merge:true}));
    await setDoc(book(owner,'after the hour'),{pages:90,start:0,position:0,peak:0,done:false,
      started:serverTimestamp(),revision:5,creature:'',marks:4},{merge:true});
    await assertFails(progress(90000,90000,6,true,250));
    await setDoc(book(owner,'from eighty'),{position:90000,peak:90000,done:true,revision:1,creature:soloSource},{merge:true});
    assert.equal((await getDoc(wallet(owner,solo))).data().earned,25);
    assert.equal((await getDoc(source(owner,solo,'cat'))).data().xp,225);
    console.log('Solo reading: paced 50% +50 XP, correction/re-advance +0, finish +75 XP, +15 tokens at second rollover; early finish, page-count edit, replay and unpaired reward denied. Above-75% tracking +0.');
    let accruedXp = 225;
    for(const [action,amount] of [['play',10],['feed',15]]) {
      const care = writeBatch(owner);
      care.update(source(owner,solo,'cat'),{xp:accruedXp+amount,action,['care.'+action]:serverTimestamp()});
      await care.commit();
      accruedXp += amount;
      const duplicate = writeBatch(owner);
      duplicate.update(source(owner,solo,'cat'),{xp:accruedXp+amount,action,['care.'+action]:serverTimestamp()});
      await assertFails(duplicate.commit());
    }
    assert.equal((await getDoc(source(owner,solo,'cat'))).data().xp,250);
    await setDoc(book(owner,'started halfway'),{title:'Started Halfway',pages:90,start:45000,position:45000,
      peak:45000,done:false,started:serverTimestamp(),revision:0,creature:'',marks:2});
    assert.equal((await getDoc(source(owner,solo,'cat'))).data().xp,250);
    console.log('Solo Play +10 and Feed +15, immediate cooldown replays denied. Starting halfway records two marks and awards zero XP.');
    const groupRef = doc(host,'wcGroups',group);
    const purchase = (db,id,actor,product,recipients,price=300,skip='',newRecipient=actor) => runTransaction(db,async tx=>{
      if((await tx.get(receipt(db,id,product))).exists()) return 'existing';
      const prior = (await tx.get(wallet(db,id))).data();
      tx.set(receipt(db,id,product),{wallet:id,actor,product,price,recipients,newRecipient,at:serverTimestamp()});
      tx.update(wallet(db,id),{spent:prior.spent+price,revision:prior.revision+1,product});
      tx.set(doc(db,'wcWardrobePurchaseLinks',actor),{wallet:id,product});
      for (const uid of recipients) if(uid!==skip) tx.set(grant(db,uid,product),{uid,product});
      return 'purchased';
    });
    await assertFails(purchase(owner,solo,'solo-user',starter,['solo-user']));
    await assertFails(purchase(host,shared,'host',starter,['host','reader','pending']));
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'wcGroups',group),{memberIds:roster},{merge:true}));
    await assertFails(purchase(host,shared,'host',starter,roster));
    assert.equal((await getDoc(wallet(host,shared))).data().spent,0);
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'wcWardrobeSettings','cutover'),
      {enabled:true,enroll:true,purchases:false}));
    await assertFails(purchase(host,shared,'host',starter,roster));
    assert.equal((await getDoc(wallet(host,shared))).data().spent,0);
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'wcWardrobeSettings','cutover'),
      {purchases:true},{merge:true}));
    console.log('Open wallets cannot buy before the owner explicitly enables purchases. Missing and false flags both deny.');
    await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'wcGroups',group),
      {roles:{reader:'admin'},adminPermissions:{reader:{wheel:true,books:true}}},{merge:true}));
    await assertFails(purchase(reader,shared,'reader',starter,roster));
    await assertFails(purchase(host,shared,'host',starter,roster,299));
    await assertFails(purchase(host,shared,'host',starter,roster,300,'fifth'));
    // Mixed ownership must allow the original grant to remain intact while other current readers unlock.
    await env.withSecurityRulesDisabled(ctx=>setDoc(grant(ctx.firestore(),'reader',starter),
      {uid:'reader',product:starter}));
    const raced = await Promise.allSettled([
      purchase(host,shared,'host',starter,roster),purchase(host,shared,'host',starter,roster)
    ]);
    assert.equal(raced.filter(result=>result.status==='fulfilled' && result.value==='purchased').length,1,JSON.stringify(raced));
    assert.equal(await purchase(host,shared,'host',starter,roster),'existing');
    assert.equal((await getDoc(wallet(host,shared))).data().spent,300);
    assert.equal((await getDoc(wallet(host,shared))).data().opening,315);
    for(const uid of roster) assert.equal((await getDoc(grant(as(uid),uid,starter))).data().uid,uid);
    assert.deepEqual((await getDoc(grant(reader,'reader',starter))).data(),{uid:'reader',product:starter});
    await assertFails(setDoc(grant(reader,'reader',starter),{wallet:'other'},{merge:true}));
    await assertFails(setDoc(grant(host,'host','cloud-quill'),{uid:'host',product:'cloud-quill'}));
    await assertFails(setDoc(doc(host,'wcWardrobePurchaseLinks','host'),{wallet:shared,product:starter}));
    await assertFails(purchase(host,shared,'host','river-court',roster));
    const otherGroup=group+'-other', other='g~'+otherGroup;
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      await setDoc(doc(db,'wcGroups',otherGroup),{hostId:'host',memberIds:['host','late']});
      await setDoc(doc(db,'wcBuddyInvites',otherGroup+'_late'),{groupId:otherGroup,toId:'late',status:'accepted'});
      await setDoc(wallet(db,other),{group:otherGroup,uid:'',opening:600,earned:0,spent:0,revision:0,source:'',product:'',stage:'open'});
    });
    await assertFails(purchase(host,other,'host',starter,['host','late']));
    await assertFails(purchase(host,other,'host',starter,['host','late'],300,'','late'));
    assert.equal((await getDoc(wallet(host,other))).data().spent,0);
    assert.equal((await getDoc(grant(as('late'),'late',starter))).exists(),false);
    console.log('Admin spending and a second-wallet duplicate using an unowned member as a substitute buyer were denied.');
    await setDoc(groupRef,{memberIds:roster.filter(uid=>uid!=='reader'),roles:{},adminPermissions:{}},{merge:true});
    assert.equal((await getDoc(grant(reader,'reader',starter))).data().uid,'reader');
    await assertFails(getDoc(wallet(reader,shared)));
    console.log('Spend: closed Solo, pending or omitted roster, wrong price, insufficient funds and grant rewrite denied. Five grants and one 300-token spend under race; retry stable and departed grant retained.');
    await env.withSecurityRulesDisabled(ctx=>setDoc(wallet(ctx.firestore(),solo),{stage:'open'},{merge:true}));
    await assertFails(purchase(owner,solo,'solo-user','moonlit-orangerie',['solo-user'],75));
    await purchase(owner,solo,'solo-user','moonlit-orangerie',['solo-user'],200);
    await purchase(owner,solo,'solo-user','cat-emblem',['solo-user'],75);
    assert.equal(await purchase(owner,solo,'solo-user','cat-emblem',['solo-user'],75),'existing');
    const look = doc(wallet(owner,solo),'appearance',soloSource);
    await assertFails(setDoc(look,{species:'wolf',costume:'',backdrop:'moonlit-orangerie'}));
    await setDoc(look,{species:'cat',costume:'',backdrop:'moonlit-orangerie'});
    await setDoc(look,{species:'cat',costume:'',backdrop:''});
    await assertFails(setDoc(doc(owner,'wcWardrobeProfileIcons','solo-user'),{product:'wolf-emblem'}));
    await setDoc(doc(owner,'wcWardrobeProfileIcons','solo-user'),{product:'cat-emblem'});
    await assertFails(setDoc(doc(reader,'wcWardrobeProfileIcons','solo-user'),{product:''}));
    await assertFails(setDoc(doc(host,'wcWardrobeGroupIcons',group),{product:'cat-emblem'}));
    assert.equal((await getDoc(wallet(owner,solo))).data().spent,275);
    assert.equal((await getDoc(grant(owner,'solo-user','moonlit-orangerie'))).data().product,'moonlit-orangerie');
    console.log('Catalog rules: backdrop costs 200, icon costs 75, wrong price/species denied, reverting retains ownership, personal icon isolated.');
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      const batch=writeBatch(db);
      batch.set(care(db,'cat'),sharedCare.seed({happiness:20},'host',Date.now()));
      batch.set(care(db,'_current'),{careId:'cat',species:'cat'});
      batch.set(source(db,shared,'cat'),{xp:0,xpAt:0,careAt:0,readAt:0});
      batch.set(doc(db,'wcGroups',group),{memberIds:['host','third','fourth','fifth','late']},{merge:true});
      batch.set(doc(db,'wcBuddyInvites',group+'_late'),{groupId:group,toId:'late',status:'accepted'});
      await batch.commit();
    });
    const sharedLook = db=>doc(wallet(db,shared),'appearance',soloSource);
    await setDoc(sharedLook(host),{costume:starter,backdrop:'',species:'cat'});
    const late = as('late');
    assert.equal((await getDoc(sharedLook(late))).data().costume,starter);
    assert.equal((await getDoc(grant(late,'late',starter))).exists(),false);
    await assertFails(setDoc(sharedLook(late),{costume:'',backdrop:'',species:'cat'}));
    await assertFails(getDoc(sharedLook(reader)));
    console.log('Late accepted reader sees the shared outfit with no retroactive ownership. Late-reader equip and revoked access denied.');


  } finally { await env.cleanup(); }
}

main().catch(error => {console.error(error);process.exitCode=1;});
