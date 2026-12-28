const assert = require('node:assert/strict');
const fs = require('node:fs');
const {randomUUID} = require('node:crypto');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const {doc, collection, getDocs, getDoc, setDoc, updateDoc, writeBatch, runTransaction,
  Timestamp, serverTimestamp, deleteDoc} = require('firebase/firestore');

const group = 'emote-fixture';
const walletName = 'g~' + group;
const creature = 'current-cat';
const groupRef = db => doc(db,'wcGroups',group);
const pointer = db => doc(groupRef(db),'companionCare','_current');
const eventRef = db => doc(db,'wcWardrobeSceneEmotes',group);
const walletRef = db => doc(db,'wcWardrobeWallets',walletName);
const grant = (db,uid,product) => doc(db,'wcWardrobeGrants',uid+'~'+product);
const receipt = (db,product) => doc(db,'wcWardrobeReceipts',walletName+'~'+product);

async function main() {
  const env = await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  const as = uid => env.authenticatedContext(uid).firestore();
  const admin = action => env.withSecurityRulesDisabled(context => action(context.firestore()));
  const [host,reader,pending,outsider] = ['host','reader','pending','outsider'].map(as);
  try {
    await env.clearFirestore();
    await admin(async db => {
      const batch = writeBatch(db);
      batch.set(groupRef(db),{name:'Emotes Club',hostId:'host',memberIds:['host','reader','pending']});
      for (const [uid,status] of [['reader','accepted'],['pending','pending']]) {
        batch.set(doc(db,'wcBuddyInvites',group+'_'+uid),{groupId:group,toId:uid,status});
      }
      batch.set(pointer(db),{careId:creature,species:'cat',xp:20,happiness:90,stage:0});
      batch.set(walletRef(db),{group,uid:'',opening:650,earned:0,spent:0,revision:0,source:'',product:'',stage:'open'});
      batch.set(doc(db,'wcWardrobeSettings','cutover'),{purchases:true});
      batch.set(grant(db,'pending','love'),{uid:'pending',product:'love'});
      batch.set(grant(db,'outsider','love'),{uid:'outsider',product:'love'});
      await batch.commit();
    });
    const purchase = (product,price) => runTransaction(host, async tx => {
      const prior = (await tx.get(walletRef(host))).data();
      const roster = ['host','reader'];
      tx.set(receipt(host,product),{wallet:walletName,actor:'host',product,price,recipients:roster,
        newRecipient:'host',at:serverTimestamp()});
      tx.update(walletRef(host),{spent:prior.spent+price,revision:prior.revision+1,product});
      tx.set(doc(host,'wcWardrobePurchaseLinks','host'),{wallet:walletName,product});
      for (const uid of roster) tx.set(grant(host,uid,product),{uid,product});
    });
    const event = (actor,product,overrides = {}) => ({id:randomUUID(),actor,product,
      creature,at:serverTimestamp(),pressed:Date.now(),cooldowns:{[actor]:serverTimestamp()},...overrides});
    await assertFails(getDoc(eventRef(pending)));
    await assertFails(getDoc(eventRef(outsider)));
    await assertFails(getDoc(eventRef(env.unauthenticatedContext().firestore())));
    await assertFails(setDoc(eventRef(pending),event('pending','love')));
    await assertFails(setDoc(eventRef(outsider),event('outsider','love')));
    await assertFails(purchase('love',100)); // pending reader cannot be omitted from a purchase roster
    await admin(db => updateDoc(groupRef(db),{memberIds:['host','reader']}));
    await assertFails(purchase('love',150));
    await assertFails(purchase('make-a-wish',100));
    await purchase('love',100);
    await purchase('make-a-wish',150);
    await assertFails(purchase('love',100));
    assert.equal((await getDoc(walletRef(host))).data().spent,250);
    for (const product of ['love','make-a-wish']) assert.ok((await getDoc(grant(reader,'reader',product))).exists());

    await assertFails(setDoc(eventRef(reader),event('reader','laugh')));
    await assertFails(setDoc(eventRef(reader),event('reader','royal-archivist')));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{creature:'other-cat'})));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{actor:'host'})));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{pressed:Date.now()-4500})));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{pressed:Date.now()+4500})));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{at:Timestamp.now()})));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{extra:'history'})));
    await assertFails(setDoc(eventRef(reader),event('reader','love',{cooldowns:{reader:serverTimestamp(),host:serverTimestamp()}})));
    const first = event('reader','love');
    await setDoc(eventRef(reader),first);
    const kept = (await getDoc(eventRef(host))).data();
    assert.equal(kept.id,first.id);
    await assertFails(setDoc(eventRef(reader),event('reader','love',{id:first.id})));
    await assertFails(setDoc(eventRef(reader),event('reader','love')));
    await assertFails(getDocs(collection(host,'wcWardrobeSceneEmotes')));
    await assertFails(deleteDoc(eventRef(host)));
    await assertFails(setDoc(eventRef(host),event('host','make-a-wish')));
    const send = () => runTransaction(host, async tx => {
      const last = (await tx.get(eventRef(host))).data();
      tx.set(eventRef(host),event('host','make-a-wish',{cooldowns:{...last.cooldowns,host:serverTimestamp()}}));
    });
    const concurrent = await Promise.allSettled([send(),send()]);
    assert.equal(concurrent.filter(result => result.status === 'fulfilled').length,1);
    assert.equal((await getDoc(eventRef(reader))).data().actor,'host');
    const balance = (await getDoc(walletRef(host))).data();
    assert.deepEqual([balance.spent,balance.earned,balance.revision],[250,0,2]);
    assert.deepEqual((await getDoc(pointer(host))).data(),{careId:creature,species:'cat',xp:20,happiness:90,stage:0});
    await updateDoc(groupRef(host),{memberIds:['host']});
    await assertFails(getDoc(eventRef(reader)));
    await assertFails(setDoc(eventRef(reader),event('reader','love')));
    assert.ok((await getDoc(grant(reader,'reader','love'))).exists());
    console.log('Emotes: fixed 100/150 prices, two debits totaling 250, two permanent grants per accepted reader, no replay or gameplay writes. Unowned, spoofed, stale, wrong-companion, outsider, pending and revoked attempts denied. One concurrent trigger won; peers have independent cooldowns.');
  } finally { await env.cleanup(); }
}
main().catch(error => { console.error(error); process.exitCode=1; });
