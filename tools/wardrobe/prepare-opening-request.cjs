#!/usr/bin/env node
// Private, offline REST request preparation. This file never contacts Firebase.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');

const stableId=/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const timestamp=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/;
const permittedProject = project => project==='wheel-child'||project==='demo-wheel-child-wardrobe-accrual';
const unsigned = value => Number.isSafeInteger(value)&&value>=0;

function valueOf(value) {
  if(typeof value==='string')return {stringValue:value};
  if(typeof value==='boolean')return {booleanValue:value};
  if(Number.isSafeInteger(value))return {integerValue:String(value)};
  if(value && typeof value==='object' && !Array.isArray(value)){
    return {mapValue:{fields:fieldsOf(value,[])}};
  }
  throw Error('Unsupported checkpoint value.');
}

function fieldsOf(data,times) {
  assert(data && typeof data==='object' && !Array.isArray(data));
  assert(times.every(field=>field==='started' && timestamp.test(data[field])));
  return Object.fromEntries(Object.entries(data).map(([key,value]) =>
    [key,times.includes(key)?{timestampValue:value}:valueOf(value)]));
}

function prepare(project,draft) {
  assert(permittedProject(project),'Unexpected Firestore project.');
  const [type,id,extra]=draft.scope.split('~');
  assert(['g','s'].includes(type)&&stableId.test(id)&&extra===undefined&&unsigned(draft.opening));
  const prefix='projects/'+project+'/databases/(default)/documents/';
  const wallet='wcWardrobeWallets/'+draft.scope;
  const group='wcGroups/'+id;
  const used=new Set();
  const addPath=path=>{
    assert(!used.has(path),'Duplicate document path.');
    used.add(path);
  };
  assert(draft.conditions.length>0&&draft.creates.length>0&&draft.conditions.length+draft.creates.length<=500);
  const verifications=draft.conditions.map(({verify,currentDocument})=>{
    const parts=verify.split('/');
    const isSave=parts.length===4&&parts[0]==='users'&&stableId.test(parts[1])
      && parts[2]==='adventures'&&parts[3]==='main';
    const isGroupSource=verify===group||(parts.length===4&&parts.slice(0,2).join('/')===group
      && (parts[2]==='companionCare'||parts[2]==='readingRewards')
      && (stableId.test(parts[3])||parts[2]==='companionCare'&&parts[3]==='_current'));
    assert(type==='s'?verify==='users/'+id+'/adventures/main':isSave||isGroupSource,'Source outside the reviewed scope.');
    addPath(verify);
    const precondition=currentDocument?.exists===false
      ? (parts[2]==='readingRewards'&&{exists:false})
      : (timestamp.test(currentDocument?.updateTime)&&{updateTime:currentDocument.updateTime});
    assert(precondition&&Object.keys(currentDocument).length===1,'Missing or invalid source precondition.');
    return {verify:prefix+verify,currentDocument:precondition};
  });
  assert(type==='s'?used.size===1:used.has(group)&&used.has(group+'/companionCare/_current'));
  const creates=draft.creates.map(({path,data,timestampFields=[],currentDocument})=>{
    const parts=path.split('/');
    const allowed=type==='s'?['sources','soloAdventures','books','retiredBooks']:['sources'];
    assert(path===wallet||parts.length===4&&parts.slice(0,2).join('/')===wallet&&allowed.includes(parts[2])&&parts[3]);
    addPath(path);
    assert.deepEqual(currentDocument,{exists:false});
    if (path===wallet) {
      assert.deepEqual(data,{opening:draft.opening,group:type==='g'?id:'',uid:type==='s'?id:'',
        earned:0,spent:0,revision:0,source:'',product:'',provenance:'grandfathered',stage:'closed'});
    }
    return {update:{name:prefix+path,fields:fieldsOf(data,timestampFields)},currentDocument:{exists:false}};
  });
  assert(used.has(wallet),'Missing new wallet document.');
  return {writes:[...verifications,...creates]};
}

function main() {
  const [source,scope,output]=process.argv.slice(2);
  assert(source&&scope&&output,'Usage: node prepare-opening-request.cjs PRIVATE_V3_PLAN ONE_REVIEWED_SCOPE PRIVATE_OUTPUT');
  const fd=fs.openSync(source,fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let raw;
  try {
    const stat=fs.fstatSync(fd);
    assert(stat.isFile()&&!(stat.mode&0o077)&&stat.size<=20*1024*1024,'The reviewed plan must be a private regular file.');
    raw=fs.readFileSync(fd);
  } finally {fs.closeSync(fd);}
  const plan=JSON.parse(raw);
  assert(plan.walletSchema==='solo-account-v3'&&plan.dryRun===true&&plan.ownerApprovedForImport===false
    &&plan.plannerCommit==='cd167c68183bb76cee993a07e3b1a8004fb5295e','Expected an offline V3 preview.');
  const scopes=plan.commits.filter(draft=>draft.scope===scope);
  assert(scopes.length===1,'Exactly one matching scope is required.');
  const draft=scopes[0];
  const request=prepare(plan.project,draft);
  const prepared=JSON.stringify(request,null,2)+'\n';
  fs.writeFileSync(output,prepared,{mode:0o600,flag:'wx'});
  const checksum=value=>createHash('sha256').update(value).digest('hex');
  console.log('Private request prepared without contacting Firebase. The wallet opens closed.');
  console.log(draft.opening+' opening tokens, '+draft.conditions.length+' source verifications, '+draft.creates.length+' create-only writes.');
  console.log('V3 preview SHA-256 '+checksum(raw));
  console.log('Request SHA-256 '+checksum(prepared));
}

module.exports=prepare;
if(require.main===module)try{main();}catch(error){console.error(error.message);process.exitCode=1;}
