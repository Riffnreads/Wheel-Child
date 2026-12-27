// Extra fixture data for the notification browser test. Both services must be local emulators.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {initializeTestEnvironment} = require('@firebase/rules-unit-testing');
const {doc,setDoc} = require('firebase/firestore');
const projectId = 'demo-wheel-child-287';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8787');

(async()=>{
  const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const ids={};
  for(const reader of ['host','reader','other','outsider']){
    const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:reader+'@fixture.test',password:'fixture-password',returnSecureToken:true})
    });
    assert.equal(response.status,200,'Start with an empty isolated Auth emulator');
    ids[reader]=(await response.json()).localId;
  }
  const env=await initializeTestEnvironment({projectId,firestore:{
    host:'127.0.0.1',port:8787,rules:fs.readFileSync(process.argv[3],'utf8')
  }});
  try{
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      const save=(path,data)=>setDoc(doc(db,...path),data);
      for(const [name,uid] of Object.entries(ids)){
        await save(['users',uid],{username:name});
        await save(['users',uid,'adventures','main'],{snapshot:input[name]||{...input.reader,'wheel-child-companions-v01':'[]'}});
      }
      for(const [owner,friend] of [[ids.host,ids.reader],[ids.reader,ids.host]]){
        await save(['wcFriendEdges',owner+'_'+friend],{owner,friend});
      }
      const groupId=ids.other+'_joined';
      await save(['wcGroups',groupId],{name:'Already Shared',hostId:ids.other,memberIds:[ids.other,ids.reader]});
      await save(['wcBuddyInvites',groupId+'_'+ids.reader],{groupId,groupName:'Already Shared',fromId:ids.other,toId:ids.reader,status:'accepted'});
      await save(['wcGroups',groupId,'companion','current'],{species:'cat',stage:0,name:'Companion',xp:30,level:1,happiness:95});
      for(let i=0;i<=20;i++){
        await save(['wcGroups',ids.host+'_notice'+i],{name:'Invitation '+i,hostId:ids.host,memberIds:[ids.host]});
      }
    });
    console.log(JSON.stringify(ids));
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
