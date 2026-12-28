const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc,updateDoc,runTransaction,serverTimestamp} = require('firebase/firestore');

const delegation = process.argv.includes('--delegation');
const products = new Map([
  ['buddy-twin-flame-banner',150],['buddy-shared-chapter-crest',75],
  ['buddy-bonded-stars-aura',150],['buddy-high-five-emote',100]
]);
const [banner,crest,aura,emote] = products.keys();
const group = 'shared-chapter-fixture';
const pool = 'g~'+group;
const solo = 's~solo-reader';
const accepted = ['host','reader','third','fourth','fifth'];
const config = db => doc(db,'wcWardrobeSettings','cutover');
const wallet = (db,id) => doc(db,'wcWardrobeWallets',id);
const grant = (db,uid,product) => doc(db,'wcWardrobeGrants',uid+'~'+product);
const receipt = (db,id,product) => doc(db,'wcWardrobeReceipts',id+'~'+product);
const roster = db => doc(db,'wcGroups',group);
const invite = (db,uid) => doc(db,'wcBuddyInvites',group+'_'+uid);
const decor = db => doc(wallet(db,pool),'decor','current');
const groupIcon = db => doc(db,'wcWardrobeGroupIcons',group);
function buy(db,actor,id,product,recipients,price=products.get(product),omitted='') {
  return runTransaction(db,async tx=>{
    const purchase = receipt(db,id,product);
    if ((await tx.get(purchase)).exists()) return 'existing';
    const before = (await tx.get(wallet(db,id))).data();
    tx.set(purchase,{wallet:id,actor,product,price,recipients,newRecipient:actor,at:serverTimestamp()});
    tx.update(wallet(db,id),{spent:before.spent+price,revision:before.revision+1,product});
    tx.set(doc(db,'wcWardrobePurchaseLinks',actor),{wallet:id,product});
    for (const uid of recipients) if (uid!==omitted) tx.set(grant(db,uid,product),{uid,product});
    return 'purchased';
  });
}

async function main() {
  const env = await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  const user = uid => env.authenticatedContext(uid).firestore();
  const [host,reader,late,soloReader] = ['host','reader','late','solo-reader'].map(user);
  const admin = run => env.withSecurityRulesDisabled(ctx=>run(ctx.firestore()));
  try {
    await env.clearFirestore();
    await admin(async db=>{
      const balance={opening:delegation ? 575 : 475,spent:0,earned:0,revision:0,source:'',product:'',stage:'open'};
      await setDoc(wallet(db,pool),{...balance,group,uid:''});
      await setDoc(wallet(db,solo),{...balance,group:'',uid:'solo-reader'});
      await setDoc(roster(db),{name:'Shared Chapter',hostId:'host',memberIds:accepted,
        roles:{reader:'admin'},adminPermissions:{reader:{wheel:true,books:true}}});
      for (const uid of [...accepted.slice(1),'late']) {
        await setDoc(invite(db,uid),{groupId:group,toId:uid,status:uid==='late'?'pending':'accepted'});
      }
      await setDoc(config(db),{enabled:true,enroll:true,purchases:false});
    });
    await assertFails(buy(host,'host',pool,banner,accepted));
    await admin(db=>updateDoc(config(db),{purchases:true}));
    for (const product of products.keys()) await assertFails(buy(soloReader,'solo-reader',solo,product,['solo-reader']));
    await assertFails(buy(reader,'reader',pool,banner,accepted));
    await assertFails(buy(late,'late',pool,banner,accepted));
    await assertFails(buy(host,'host',pool,banner,accepted,149));
    await assertFails(buy(host,'host',pool,banner,[...accepted.slice(0,4),'late']));
    await assertFails(buy(host,'host',pool,banner,accepted.slice(0,4)));
    await assertFails(buy(host,'host',pool,banner,accepted,150,'fifth'));
    if (delegation) {
      await assertFails(updateDoc(roster(reader),{adminPermissions:{reader:{cosmetics:true}}}));
      await assertFails(updateDoc(roster(host),{
        roles:{reader:'member'},adminPermissions:{reader:{cosmetics:true,books:true}}
      }));
      await updateDoc(roster(host),{roles:{reader:'member'},adminPermissions:{reader:{cosmetics:true}}});
      await assertFails(buy(reader,'reader',pool,banner,accepted,149));
      await assertFails(buy(reader,'reader',pool,banner,accepted.slice(1)));
      await assertFails(setDoc(groupIcon(user('third')),{product:''}));
    }
    const raced = await Promise.allSettled([
      buy(host,'host',pool,banner,accepted),
      delegation ? buy(reader,'reader',pool,banner,accepted) : buy(host,'host',pool,banner,accepted)
    ]);
    assert.equal(raced.filter(result=>result.status==='fulfilled'&&result.value==='purchased').length,1);
    assert.equal(await buy(host,'host',pool,banner,accepted),'existing');
    if (delegation) assert.equal(await buy(reader,'reader',pool,crest,accepted),'purchased');
    else assert.equal(await buy(host,'host',pool,crest,accepted),'purchased');
    for (const product of [aura,emote]) assert.equal(await buy(host,'host',pool,product,accepted),'purchased');
    assert.equal((await getDoc(wallet(host,pool))).data().spent,475);
    assert.equal((await getDoc(wallet(soloReader,solo))).data().spent,0);
    for (const product of products.keys()) {
      for (const uid of accepted) assert.equal((await getDoc(grant(user(uid),uid,product))).data().product,product);
      assert.equal((await getDoc(grant(late,'late',product))).exists(),false);
    }
    await setDoc(decor(host),{aura,banner});
    await setDoc(groupIcon(host),{product:crest});
    assert.deepEqual((await getDoc(decor(reader))).data(),{aura,banner});
    assert.equal((await getDoc(groupIcon(reader))).data().product,crest);
    if (delegation) {
      await setDoc(groupIcon(reader),{product:crest});
      await setDoc(decor(reader),{banner});
      const creature = 'creature-original';
      const appearance = db => doc(wallet(db,pool),'appearance',creature);
      await admin(async db=>{
        await setDoc(doc(wallet(db,pool),'sources',creature),{species:'cat'});
        await setDoc(doc(roster(db),'companionCare','_current'),{careId:creature,species:'cat'});
      });
      await setDoc(appearance(reader),{costume:'',species:'cat'});
      await assertFails(setDoc(appearance(user('third')),{costume:'',species:'cat'}));
      await updateDoc(roster(host),{adminPermissions:{}});
      await assertFails(setDoc(appearance(reader),{costume:'',species:'cat'}));
      await assertFails(setDoc(decor(reader),{banner}));
      await assertFails(setDoc(groupIcon(reader),{product:crest}));
      await assertFails(buy(reader,'reader',pool,'cat-emblem',accepted,75));
      await setDoc(decor(host),{aura,banner});
    } else {
      await assertFails(setDoc(groupIcon(reader),{product:crest}));
      await assertFails(setDoc(decor(reader),{aura}));
    }
    await admin(async db=>{
      await updateDoc(invite(db,'late'),{status:'accepted'});
      await updateDoc(roster(db),{memberIds:['host','third','fourth','fifth','late'],roles:{},adminPermissions:{}});
    });
    assert.equal((await getDoc(groupIcon(late))).data().product,crest);
    assert.deepEqual((await getDoc(decor(late))).data(),{aura,banner});
    assert.equal((await getDoc(grant(late,'late',crest))).exists(),false);
    assert.equal((await getDoc(grant(reader,'reader',crest))).data().product,crest);
    await assertFails(setDoc(groupIcon(reader),{product:crest}));
    await assertFails(getDoc(decor(reader)));
    // The new purchase restriction is scoped to acquisition. A permanently
    // granted crest can still be equipped as the reader's personal icon.
    await setDoc(doc(reader,'wcWardrobeProfileIcons','reader'),{product:crest});
    console.log('Shared Chapter: exactly 475 from the Buddy pool, one debit under contention, five grants per product. Default admin, pending, ordinary, removed and malformed requests denied. Late join sees gear without ownership; departed member retains personal equipment eligibility.');
    if (delegation) console.log('Opt-in member and host purchase contention passed. Explicit shared costume, banner and group icon equip passed. Self-grant, unrelated member flag and post-revocation equip denied.');
  } finally { await env.cleanup(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
