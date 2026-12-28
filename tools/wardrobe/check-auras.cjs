const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment, assertFails} = require('@firebase/rules-unit-testing');
const {doc, getDoc, setDoc, updateDoc, runTransaction, serverTimestamp} = require('firebase/firestore');

async function main() {
  const env = await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
    host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
  }});
  const [host,reader,guest,late] = ['host','reader','guest','late'].map(uid => env.authenticatedContext(uid).firestore());
  const group = 'auras-fixture', sharedId = 'g~'+group, soloId = 's~guest~fixture';
  const wallet = (db,id) => doc(db,'wcWardrobeWallets',id);
  const decor = (db,id) => doc(wallet(db,id),'decor','current');
  const grant = (db,uid,product) => doc(db,'wcWardrobeGrants',uid+'~'+product);
  const roster = db => doc(db,'wcGroups',group);
  const invite = (db,uid) => doc(db,'wcBuddyInvites',group+'_'+uid);
  const config = db => doc(db,'wcWardrobeSettings','cutover');
  const aura = 'arcane-violet', soloAura = 'frost';
  const admin = run => env.withSecurityRulesDisabled(ctx => run(ctx.firestore()));
  async function buy(db,id,uid,product,price,recipients) {
    return runTransaction(db,async tx=>{
      const before = (await tx.get(wallet(db,id))).data();
      tx.set(doc(db,'wcWardrobeReceipts',id+'~'+product),{wallet:id,actor:uid,product,price,
        recipients,newRecipient:uid,at:serverTimestamp()});
      tx.update(wallet(db,id),{spent:before.spent+price,revision:before.revision+1,product});
      tx.set(doc(db,'wcWardrobePurchaseLinks',uid),{wallet:id,product});
      for (const member of recipients) tx.set(grant(db,member,product),{uid:member,product});
    });
  }
  try {
    await env.clearFirestore();
    await admin(async db=>{
      const balance = {opening:400,spent:0,earned:0,revision:0,source:'',product:'',stage:'open'};
      await setDoc(wallet(db,sharedId),{...balance,uid:'',group});
      await setDoc(wallet(db,soloId),{...balance,uid:'guest',group:''});
      await setDoc(roster(db),{name:'Auras Club',hostId:'host',memberIds:['host','reader'],roles:{reader:'admin'}});
      await setDoc(invite(db,'reader'),{groupId:group,toId:'reader',status:'accepted'});
      await setDoc(invite(db,'late'),{groupId:group,toId:'late',status:'pending'});
      await setDoc(config(db),{purchases:false});
    });
    await assertFails(buy(host,sharedId,'host',aura,150,['host','reader']));
    await assertFails(setDoc(decor(host,sharedId),{aura}));
    await assertFails(setDoc(decor(host,sharedId),{aura:'love'}));
    await assertFails(setDoc(decor(reader,sharedId),{aura:''}));
    await assertFails(getDoc(decor(late,sharedId)));
    await admin(db=>setDoc(config(db),{purchases:true}));
    await assertFails(buy(host,sharedId,'host',aura,100,['host','reader']));
    await assertFails(buy(host,sharedId,'host',aura,150,['host','reader','late']));
    const competing = await Promise.allSettled([
      buy(host,sharedId,'host',aura,150,['host','reader']),buy(host,sharedId,'host',aura,150,['host','reader'])
    ]);
    assert.equal(competing.filter(value=>value.status==='fulfilled').length,1);
    for (const [db,uid] of [[host,'host'],[reader,'reader']]) assert.ok((await getDoc(grant(db,uid,aura))).exists());
    assert.equal((await getDoc(wallet(host,sharedId))).data().spent,150);
    await setDoc(decor(host,sharedId),{aura});
    assert.deepEqual((await getDoc(decor(reader,sharedId))).data(),{aura});
    await assertFails(setDoc(decor(reader,sharedId),{aura}));
    await buy(guest,soloId,'guest',soloAura,150,['guest']);
    await setDoc(decor(guest,soloId),{aura:soloAura});
    await assertFails(getDoc(decor(host,soloId)));
    await assertFails(setDoc(decor(host,soloId),{aura:''}));
    await setDoc(decor(guest,soloId),{aura:''});
    assert.ok((await getDoc(grant(guest,'guest',soloAura))).exists());
    await admin(async db=>{
      await updateDoc(invite(db,'late'),{status:'accepted'});
      await updateDoc(roster(db),{memberIds:['host','late'],roles:{}});
    });
    assert.equal((await getDoc(decor(late,sharedId))).data().aura,aura);
    assert.equal((await getDoc(grant(late,'late',aura))).exists(),false);
    assert.ok((await getDoc(grant(reader,'reader',aura))).exists());
    await assertFails(getDoc(decor(reader,sharedId)));
    await setDoc(decor(host,sharedId),{aura:''});
    assert.equal((await getDoc(wallet(host,sharedId))).data().spent,150);
    assert.equal((await getDoc(wallet(guest,soloId))).data().spent,150);
    console.log('Aura rules: closed purchases, wrong price, unowned/unrecognized aura, delegated admin, pending/removed and cross-wallet edits denied. Paired accepted members received one 150-token grant each; simultaneous repeat lost. Solo bought separately. Free resets, permanent departed ownership and late-member equipped visibility passed.');
  } finally { await env.cleanup(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
