const assert=require('node:assert/strict');
const fs=require('node:fs');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,getDocFromServer,getDocsFromServer,setDoc,deleteDoc,updateDoc,writeBatch,Timestamp}=require('firebase/firestore');

async function main(){
 const env=await initializeTestEnvironment({projectId:'demo-wheel-child-wardrobe-accrual',firestore:{
  host:'127.0.0.1',port:8796,rules:fs.readFileSync(process.argv[2],'utf8')
 }});
 const [owner,visitor,partner,other,outsider]=['owner','visitor','partner','other','outsider']
  .map(uid=>env.authenticatedContext(uid).firestore());
 const anon=env.unauthenticatedContext().firestore();
 const admin=task=>env.withSecurityRulesDisabled(context=>task(context.firestore()));
 const edge=(db,a,b)=>doc(db,'wcFriendEdges',a+'_'+b);
 const item=(db,slot)=>doc(db,'wcReaderVisitorShares','owner','items',slot);
 const proof=(db,slot)=>doc(db,'users','owner','profileVisitorProofs',slot);
 const group=db=>doc(db,'wcGroups','fixture');
 const reveal=db=>doc(group(db),'evolutionReveals','owner','companions','creature-original');
 const completion=new Date(Date.now()-86400000);
 const date=Timestamp.fromMillis(completion.setUTCHours(0,0,0,0));
 const precise=Timestamp.fromMillis(date.toMillis()+5*3600000);
 const push=(slot,p,data)=>{
  const batch=writeBatch(owner);
  batch.set(proof(owner,slot),{...p,enabled:true});
  batch.set(item(owner,slot),data);
  return batch.commit();
 };
 const book={title:'A Verified Read',author:'A Reader',date};
 const source={group:'fixture',book:'title1'};
 try{
  await env.clearFirestore();
  await admin(async db=>{
   await setDoc(group(db),{hostId:'owner',memberIds:['owner','visitor','partner','other']});
   await setDoc(doc(db,'wcBuddyInvites','fixture_visitor'),{groupId:'fixture',toId:'visitor',status:'accepted'});
   await setDoc(doc(db,'wcBuddyInvites','fixture_partner'),{groupId:'fixture',toId:'partner',status:'accepted'});
   await setDoc(doc(db,'wcBuddyInvites','fixture_other'),{groupId:'fixture',toId:'other',status:'pending'});
   await setDoc(doc(group(db),'companionCare','_current'),{careId:'creature-original',species:'leviathan',stage:4});
   await setDoc(reveal(db),{stage:2});
   await setDoc(doc(group(db),'readingBooks','title1'),{title:book.title,author:book.author,pages:276});
   for(const uid of ['owner','partner'])await setDoc(doc(group(db),'readingProgress','title1_'+uid),
    {uid,book:'title1',revision:3,start:0,completedAt:precise});
   await setDoc(doc(db,'wcPublicProfiles','partner'),{username:'partner',readerDisplayName:'Verified Partner'});
   for(const [a,b] of [['owner','visitor'],['owner','other'],['owner','partner'],['owner','outsider']]){
    await setDoc(edge(db,a,b),{owner:a,friend:b});await setDoc(edge(db,b,a),{owner:b,friend:a});
   }
  });
  assert.equal((await getDocFromServer(item(visitor,'favorite'))).exists(),false);
  await assertFails(setDoc(item(owner,'favorite'),{species:'leviathan',stage:2}));
  const favorite={group:'fixture',creature:'creature-original',species:'leviathan',stage:2};
  await assertFails(push('favorite',favorite,{species:'leviathan',stage:4}));
  await assertFails(push('favorite',favorite,{species:'leviathan',stage:2,group:'fixture'}));
  await push('favorite',favorite,{species:'leviathan',stage:2});
  await assertFails(getDocFromServer(item(visitor,'favorite')));
  await admin(db=>setDoc(doc(group(db),'evolutionReveals','visitor','companions','creature-original'),{stage:2}));
  assert.deepEqual((await getDocFromServer(item(visitor,'favorite'))).data(),{species:'leviathan',stage:2});
  for(const db of [other,outsider,anon])await assertFails(getDocFromServer(item(db,'favorite')));
  await assertFails(getDocFromServer(proof(visitor,'favorite')));
  await assertFails(getDocsFromServer(collection(visitor,'wcReaderVisitorShares','owner','items')));
  await assertFails(setDoc(item(visitor,'favorite'),{species:'leviathan',stage:1}));

  await assertFails(push('book1',source,{...book,title:'Injected'}));
  await assertFails(push('book1',source,{...book,date:Timestamp.now()}));
  await assertFails(push('book1',source,{...book,date:precise}));
  const completionRef=db=>doc(group(db),'readingProgress','title1_owner');
  await admin(db=>updateDoc(completionRef(db),{dnf:true}));
  await assertFails(push('book1',source,book));
  await admin(db=>updateDoc(completionRef(db),{dnf:false,start:null}));
  await assertFails(push('showcase1',source,{badge:'bookbound'}));
  await admin(db=>updateDoc(completionRef(db),{start:0}));
  await push('book1',source,book);
  assert.deepEqual((await getDocFromServer(item(visitor,'book1'))).data(),book);
  await assertFails(push('showcase1',source,{badge:'bookwyrm'}));
  await assertFails(push('showcase1',{...favorite,stage:4},{badge:'mythic-ascendant'}));
  await push('showcase1',source,{badge:'bookbound'});
  await push('showcase2',favorite,{badge:'ascension'});
  assert.equal((await getDocFromServer(item(visitor,'showcase2'))).data().badge,'ascension');

  const products=['royal-archivist','river-court','frostbound-ranger','storm-herald','ember-monarch'];
  await assertFails(push('showcase3',{products},{badge:'curator'}));
  await admin(async db=>{
   for(const product of products)await setDoc(doc(db,'wcWardrobeGrants','owner~'+product),{uid:'owner',product});
  });
  await assertFails(push('showcase3',{products:[...products.slice(0,4),products[0]]},{badge:'curator'}));
  await push('showcase3',{products},{badge:'curator'});
  assert.deepEqual((await getDocFromServer(item(outsider,'showcase3'))).data(),{badge:'curator'});
  await assertFails(getDocFromServer(proof(outsider,'showcase3')));
  await admin(db=>deleteDoc(doc(db,'wcWardrobeGrants','owner~'+products[0])));
  await assertFails(getDocFromServer(item(outsider,'showcase3')));

  const verified={reader:'partner'};
  await assertFails(push('partner1',{...source,partner:'partner'},{...verified,name:'Pretend Partner'}));
  await push('partner1',{...source,partner:'partner'},verified);
  await assertFails(getDocFromServer(item(visitor,'partner1')));
  await admin(async db=>{
   await setDoc(edge(db,'visitor','partner'),{owner:'visitor',friend:'partner'});
   await setDoc(edge(db,'partner','visitor'),{owner:'partner',friend:'visitor'});
  });
  assert.deepEqual((await getDocFromServer(item(visitor,'partner1'))).data(),verified);
  await admin(async db=>{
   await setDoc(edge(db,'other','partner'),{owner:'other',friend:'partner'});
   await setDoc(edge(db,'partner','other'),{owner:'partner',friend:'other'});
  });
  await assertFails(getDocFromServer(item(other,'partner1')));
  await admin(db=>deleteDoc(edge(db,'partner','visitor')));
  await assertFails(getDocFromServer(item(visitor,'partner1')));
  await admin(db=>updateDoc(doc(group(db),'readingBooks','title1'),{removedAt:Timestamp.now()}));
  await assertFails(getDocFromServer(item(visitor,'book1')));
  await assertFails(getDocFromServer(item(visitor,'showcase1')));
  await updateDoc(proof(owner,'favorite'),{enabled:false});
  await assertFails(getDocFromServer(item(visitor,'favorite')));
  await updateDoc(proof(owner,'favorite'),{enabled:true});
  await deleteDoc(edge(visitor,'visitor','owner'));
  await assertFails(getDocFromServer(item(visitor,'favorite')));
  await setDoc(edge(visitor,'visitor','owner'),{owner:'visitor',friend:'owner'});
  await admin(db=>updateDoc(group(db),{memberIds:['owner','partner','other']}));
  await assertFails(getDocFromServer(item(visitor,'favorite')));
  console.log('Visitor projection rules passed: mutual plus current Buddy access, reveal ceiling, verified book/earned badge, partner mutuality, private proof, no list, source/privacy/friend/membership revocation.');
 }finally{await env.cleanup();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
