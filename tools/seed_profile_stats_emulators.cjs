const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeTestEnvironment} = require('@firebase/rules-unit-testing');
const {doc, getDoc, setDoc, serverTimestamp} = require('firebase/firestore');

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8787');
(async () => {
  const [rules, idsJSON] = process.argv.slice(2);
  const {host, reader} = JSON.parse(idsJSON);
  const env = await initializeTestEnvironment({
    projectId: 'demo-wheel-child-287',
    firestore: {host:'127.0.0.1', port:8787, rules:fs.readFileSync(rules,'utf8')}
  });
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      const snapshotRef = doc(db, 'users', reader, 'adventures', 'main');
      const snapshot = (await getDoc(snapshotRef)).data().snapshot;
      const creature = id => ({id,name:id,species:'cat',happiness:97,happinessUpdated:Date.now()});
      const state = {...creature('one'),activeCreatureId:'one',creatures:[creature('one'),creature('two'),creature('one')],
        history:[{title:'Saved history',wc179Id:'owned-history',date:'2024-01-01',earned:true}]};
      const own = {id:'home',name:'My Cat',group:'My Hosted Book Club',mode:'buddy',species:'cat',
        data:{'wheel-child-prototype-v01':JSON.stringify(state)}};
      const placeholder = (id, sharedGroupId) => ({...own,id,group:'Old local placeholder',sharedGroupId});
      const profiles = [own];
      if (!process.env.WC_PROFILE_BASELINE) profiles.push(
        placeholder('duplicate',reader+'_home'),
        placeholder('joined-placeholder',host+'_extra1'),
        placeholder('removed-placeholder',host+'_removed')
      );
      snapshot['wheel-child-companions-v01'] = JSON.stringify(profiles);
      await setDoc(snapshotRef, {snapshot});
      await Promise.all([
        setDoc(doc(db,'wcGroups',reader+'_home'),{name:own.group,hostId:reader,memberIds:[reader]}),
        ...[[host,reader],[reader,host]].map(([owner,friend])=>
          setDoc(doc(db,'wcFriendEdges',owner+'_'+friend),{owner,friend}))
      ]);
      const pet = {species:'cat', name:'Shared Kitten', stage:0, xp:0, level:1, happiness:80};
      for (const [slug,status,member] of [
        ['extra1','accepted',true],['extra2','accepted',true],['extra3','accepted',true],
        ['extra4','accepted',true],['pending','pending',false],['removed','accepted',false]
      ]){
        const groupId = host+'_'+slug;
        const groupName = slug==='extra1' ? own.group : 'Book club '+slug;
        await setDoc(doc(db,'wcGroups',groupId),{name:groupName,hostId:host,memberIds:member?[host,reader]:[host]});
        await setDoc(doc(db,'wcBuddyInvites',groupId+'_'+reader),{
          groupId,groupName,fromId:host,toId:reader,status,createdAt:serverTimestamp()
        });
        if (slug!=='extra4') await setDoc(doc(db,'wcGroups',groupId,'companion','current'),pet);
      }
    });
  } finally { await env.cleanup(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
