(() => {
  'use strict';
  const speciesSteps = Object.freeze({
    cat:[2,4], otter:[2,4], wolf:[3,6], griffin:[3,6],
    dragon:[3,5,8], phoenix:[3,5,8], leviathan:[2,5,10,15], behemoth:[2,5,10,15]
  });
  const speciesNames = Object.keys(speciesSteps);
  const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value);
  const isSpecies = value => Object.hasOwn(speciesSteps,value);
  const validStage = (species,stage) => isSpecies(species) && Number.isInteger(stage) && stage >= 0 && stage <= speciesSteps[species].length;
  function earned(species,stage,reading,care,now) {
    if (!validStage(species,stage)) return false;
    if (stage===0) return true;
    const threshold=speciesSteps[species][stage-1];
    const progress=['dragon','phoenix','leviathan'].includes(species)?reading?.completed:reading?.units/2;
    return Number.isFinite(progress) && progress>=threshold &&
      (species==='otter'||(Number.isFinite(care?.happiness)&&Number.isFinite(care?.updated)
        &&care.happiness-Math.max(0,now-care.updated)>=777600000));
  }
  function connect({db,doc,collection,query,where,limit,getDocFromServer,getDocsFromServer,runTransaction,user}) {
    const own=uid=>!!uid&&uid===user();
    const receipt=(uid,species)=>doc(db,'wcCollectionsDiscovery',uid,'forms',species);
    const wallet=id=>doc(db,'wcWardrobeWallets',id);
    const source=(id,creature)=>doc(db,'wcWardrobeWallets',id,'sources',creature);
    const groupDoc=(group,...path)=>doc(db,'wcGroups',group,...path);
    const scope=(uid,group,creature,active)=>own(uid)&&validId(group)&&validId(creature)&&
      active?.careId===creature&&isSpecies(active.species);
    const attempts=new Map();
    // Bounded persisted proof; older active-save projection is deliberately not
    // returned as verified evidence here. Current/legacy evidence may be shown separately.
    async function load(uid) {
      if(!own(uid))throw Error('Account changed.');
      const forms=new Set();
      let unavailable=false;
      const receipts=getDocsFromServer(query(collection(db,'wcCollectionsDiscovery',uid,'forms'),limit(8)))
        .then(result=>{
          for(const entry of result.docs){
            const stage=entry.data()?.stage;
            if(validStage(entry.id,stage))for(let index=0;index<=stage;index++)forms.add(entry.id+':'+index);
          }
        },()=>{unavailable=true;});
      const solo=(async()=>{
        const id='s~'+uid;
        const record=await getDocFromServer(wallet(id));
        if(!own(uid))throw Error('Account changed.');
        if(!record.exists()||record.data()?.uid!==uid||record.data()?.group!=='')return;
        // Existing protected source records survive retirement; no discovery
        // write or enumeration of unlimited prior adventures is required.
        const results=await Promise.allSettled(speciesNames.map(async species=>{
          const proof=await getDocsFromServer(query(collection(db,'wcWardrobeWallets',id,'sources'),where('species','==',species),limit(1)));
          if(!proof.empty)forms.add(species+':0');
        }));
        if(results.some(result=>result.status==='rejected'))unavailable=true;
      })().catch(()=>{unavailable=true;});
      await Promise.all([receipts,solo]);
      if(!own(uid))throw Error('Account changed.');
      return {forms,unavailable,historicalComplete:false};
    }
    async function prepareBuddy(tx,uid,group,creature,active,newReveal=null) {
      if(!scope(uid,group,creature,active))return null;
      const species=active.species,id='g~'+group;
      const account=(await tx.get(wallet(id))).data();
      if(!account||account.group!==group)return null;
      const proof=(await tx.get(source(id,creature))).data();
      if(proof?.species!==species||!own(uid))return null;
      const ref=receipt(uid,species);
      const previous=(await tx.get(ref)).data()?.stage??-1;
      let stage=0;
      if(validStage(species,newReveal)&&newReveal>previous&&newReveal>0){
        const reading=(await tx.get(groupDoc(group,'readingRewards',creature))).data();
        const care=species==='otter'?null:(await tx.get(groupDoc(group,'companionCare',creature))).data();
        // Client preflight uses only the checkpoint value, never device time.
        // Authoritative server rules enforce happiness decay at request.time.
        // If decayed happiness fails that rule, the reveal falls back normally.
        if(earned(species,newReveal,reading,care,care?.updated??0))stage=newReveal;
      }
      if(!own(uid)||stage<=previous)return null;
      return ()=>tx.set(ref,{group,creature,stage});
    }
    async function observeBuddy(uid,group,creature) {
      if(!own(uid)||!validId(group)||!validId(creature))return;
      const key=JSON.stringify([uid,group,creature]);
      if((attempts.get(key)??0)>Date.now())return;
      // One attempt per selected companion per session; no polling/listener.
      attempts.set(key,Infinity);
      try {
        await runTransaction(db,async tx=>{
          const active=(await tx.get(groupDoc(group,'companionCare','_current'))).data();
          const write=await prepareBuddy(tx,uid,group,creature,active);
          if(own(uid))write?.();
        });
      } catch {
        // Old rules or absent proof must not affect companion use. A user who
        // returns later or changes account can try again, without a retry loop.
        attempts.set(key,Date.now()+120000);
      }
    }
    return {load,observeBuddy,prepareBuddy};
  }
  const api={connect,earned,speciesSteps};
  if(typeof module==='object')module.exports=api;
  else window.WheelChildCollectionsPersistence=api;
})();
