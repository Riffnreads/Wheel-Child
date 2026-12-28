// Exercises Firestore's actual preconditions on synthetic loopback documents only.
const assert = require('node:assert/strict');
const plan = require('./plan-opening.cjs');

const base = 'http://127.0.0.1:8796/v1/projects/demo-wheel-child-wardrobe-accrual/databases/(default)/documents';
const name = 'projects/demo-wheel-child-wardrobe-accrual/databases/(default)/documents/';
const path = 'users/cutover-demo/adventures/main';
const wallet = 'wcWardrobeWallets/s~cutover-demo';

async function request(method, suffix, body) {
  const response = await fetch(base+suffix,{method,headers:{
    Authorization:'Bearer owner','Content-Type':'application/json'
  },body:body ? JSON.stringify(body) : undefined});
  return {status:response.status,data:await response.json()};
}

function firestoreValue(value) {
  if (typeof value === 'string') return {stringValue:value};
  if (typeof value === 'boolean') return {booleanValue:value};
  if (Number.isSafeInteger(value)) return {integerValue:String(value)};
  if (value && typeof value === 'object') {
    return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,firestoreValue(v)]))}};
  }
  throw Error('Unexpected dry-run value.');
}

function commit(updateTime,opening) {
  const [draft] = plan([{uid:'cutover-demo',approved:true,opening,
    observed:[{path,updateTime}],adventures:[{adventure:'night-library',activeCreature:'cat',opening,booksReviewed:true,
    creatures:[{id:'cat',xp:95,care:{pet:0,play:0,feed:0}}],
    books:[{title:'Current Read',pages:90,start:0,position:45000,peak:67500,marks:3,
      started:'2026-12-27T01:00:00Z',done:false}]}]}]);
  return request('POST',':commit',{writes:[
    ...draft.conditions.map(step=>({...step,verify:name+step.verify})),
    ...draft.creates.map(step=>({update:{name:name+step.path,fields:Object.fromEntries(
      Object.entries(step.data).map(([key,value])=>[key,step.timestampFields?.includes(key)
        ? {timestampValue:value} : firestoreValue(value)]))},currentDocument:step.currentDocument}))
  ]});
}

async function main() {
  const initial = await request('PATCH','/'+path,{fields:{tokens:{integerValue:'400'}}});
  const latest = await request('PATCH','/'+path,{fields:{tokens:{integerValue:'410'}}});
  assert.equal(initial.status,200);
  assert.equal(latest.status,200);
  assert.notEqual(latest.data.updateTime,initial.data.updateTime);
  assert.notEqual((await commit(initial.data.updateTime,400)).status,200);
  assert.equal((await request('GET','/'+wallet)).status,404);
  assert.equal((await commit(latest.data.updateTime,410)).status,200);
  assert.notEqual((await commit(latest.data.updateTime,410)).status,200);
  assert.equal((await request('GET','/'+wallet)).data.fields.opening.integerValue,'410');
  assert.equal((await request('GET','/'+path)).data.fields.tokens.integerValue,'410');
  const protectedBook = await request('GET','/'+wallet+'/books/night-library~b~current read');
  assert.equal(protectedBook.data.fields.marks.integerValue,'3');
  assert.equal(protectedBook.data.fields.started.timestampValue,'2026-12-27T01:00:00Z');
  console.log('Cutover REST on loopback: stale source rejected atomically, 410 opened once, replay denied, legacy document unchanged.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
