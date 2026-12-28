// Exercises Firestore's actual preconditions on synthetic loopback documents only.
const assert = require('node:assert/strict');

const base = 'http://127.0.0.1:8796/v1/projects/demo-wheel-child-wardrobe-accrual/databases/(default)/documents';
const name = 'projects/demo-wheel-child-wardrobe-accrual/databases/(default)/documents/';
const path = 'users/cutover-demo/adventures/main';
const wallet = 'wcWardrobeWallets/s~cutover-demo~night-library';

async function request(method, suffix, body) {
  const response = await fetch(base+suffix,{method,headers:{
    Authorization:'Bearer owner','Content-Type':'application/json'
  },body:body ? JSON.stringify(body) : undefined});
  return {status:response.status,data:await response.json()};
}

function commit(updateTime) {
  return request('POST',':commit',{writes:[
    {verify:name+path,currentDocument:{updateTime}},
    {update:{name:name+wallet,fields:{
      opening:{integerValue:'410'},stage:{stringValue:'closed'},provenance:{stringValue:'grandfathered'}
    }},currentDocument:{exists:false}}
  ]});
}

async function main() {
  const initial = await request('PATCH','/'+path,{fields:{tokens:{integerValue:'400'}}});
  const latest = await request('PATCH','/'+path,{fields:{tokens:{integerValue:'410'}}});
  assert.equal(initial.status,200);
  assert.equal(latest.status,200);
  assert.notEqual(latest.data.updateTime,initial.data.updateTime);
  assert.notEqual((await commit(initial.data.updateTime)).status,200);
  assert.equal((await request('GET','/'+wallet)).status,404);
  assert.equal((await commit(latest.data.updateTime)).status,200);
  assert.notEqual((await commit(latest.data.updateTime)).status,200);
  assert.equal((await request('GET','/'+wallet)).data.fields.opening.integerValue,'410');
  assert.equal((await request('GET','/'+path)).data.fields.tokens.integerValue,'410');
  console.log('Cutover REST on loopback: stale source rejected atomically, 410 opened once, replay denied, legacy document unchanged.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
