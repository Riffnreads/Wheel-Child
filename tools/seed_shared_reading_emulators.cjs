// Synthetic browser fixture. Both Firebase services must be loopback emulators.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,Timestamp}=require('firebase/firestore');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8787');

(async()=>{
  const [inputPath,rules,group,book,...readers]=process.argv.slice(2);
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:8787,rules:fs.readFileSync(rules,'utf8')
  }});
  try{
    if(group){
      // Advance only synthetic reading start times to exercise the real server pacing guard.
      await env.withSecurityRulesDisabled(async context=>{
        const db=context.firestore(), startedAt=Timestamp.fromMillis(Date.now()-3*3600000);
        await Promise.all(readers.map(uid=>updateDoc(doc(db,'wcGroups',group,'readingProgress',book+'_'+uid),{startedAt})));
      });
      return;
    }
    const input=JSON.parse(fs.readFileSync(inputPath,'utf8'));
    const ids={};
    for(const name of ['host','reader','outsider']){
      const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:name+'@fixture.test',password:'fixture-password',returnSecureToken:true})
      });
      assert.equal(response.status,200,'Use an empty local Auth emulator');
      ids[name]=(await response.json()).localId;
    }
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      for(const [name,uid] of Object.entries(ids)){
        await setDoc(doc(db,'users',uid),{username:name});
        await setDoc(doc(db,'users',uid,'adventures','main'),{snapshot:input[name]||input.reader});
      }
      const id=ids.host+'_buddy';
      await setDoc(doc(db,'wcGroups',id),{name:'Fixture Buddy Read',hostId:ids.host,memberIds:[ids.host,ids.reader]});
      await setDoc(doc(db,'wcBuddyInvites',id+'_'+ids.reader),{fromId:ids.host,toId:ids.reader,groupId:id,status:'accepted'});
      await setDoc(doc(db,'wcGroups',id,'companion','current'),{species:'cat',stage:0,name:'Princess Donut',xp:60,level:1,happiness:0});
    });
    console.log(JSON.stringify(ids));
  }finally{await env.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
