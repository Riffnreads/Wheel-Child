import assert from 'node:assert/strict';
import {newPostFeed,postPage,POST_POOL_SIZE} from '../scripts/circle-posts.js';
function make(n,rows=12) {
  const authors=Array.from({length:n},(_,i)=>'author-'+String(i).padStart(2,'0'));
  const docs=new Map(authors.map((author,a)=>[author,Array.from({length:rows},(_,i)=>{
    const ts={seconds:2000-Math.floor(i/2),nanoseconds:(a%3)*100+i%2};
    return {id:String(i).padStart(4,'0'),data:()=>({createdAt:ts}),author};
  }).sort(compare)]));
  return {authors,docs};
}
function compare(a,b){
  const x=a.data().createdAt,y=b.data().createdAt;
  return y.seconds-x.seconds||y.nanoseconds-x.nanoseconds||
    (a.author<b.author?-1:a.author>b.author?1:a.id>b.id?-1:a.id<b.id?1:0);
}
function fixture(n,rows){
  const {authors,docs}=make(n,rows);
  let active=0,peak=0,queries=0,returned=0,valid=true,deny=null;
  const fetch=async (a,cursor)=>{
    queries++;active++;peak=Math.max(peak,active);
    await Promise.resolve();active--;
    if(a===deny)throw Error('Denied');
    const data=docs.get(a),i=cursor?data.indexOf(cursor)+1:0,result=data[i];
    if(result)returned++;
    return result;
  };
  return {authors,docs,fetch,current:()=>valid,stop:()=>valid=false,allow:()=>valid=true,
    reject:a=>deny=a,metrics:()=>({queries,returned,peak})};
}
for(const n of [1,6,16,17,33]){
  const f=fixture(n,5);let state=newPostFeed(f.authors),all=[],more=true,expected=[];
  let previous=f.metrics(),p=0,max=0,total=0;
  const pools=state.pools.map(pool=>pool.flatMap(l=>f.docs.get(l.author)).sort(compare));
  while(pools.some(pool=>pool.length)){
    for(const pool of pools)if(pool.length)expected.push(...pool.splice(0,15));
  }
  while(more){
    const page=await postPage(state,f.fetch,f.current);p++;
    const now=f.metrics(),calls=now.queries-previous.queries;
    max=Math.max(max,calls);assert(calls<=POST_POOL_SIZE+15);assert(now.peak<=4);
    all.push(...page.rows.map(x=>x.snap));total+=calls;
    state=page.next;more=page.more;previous=now;assert(p<100);
  }
  assert.deepEqual(all,expected);assert.equal(new Set(all).size,n*5);
  console.log({authors:n,pages:p,total,max,returned:f.metrics().returned,peak:f.metrics().peak});
}
{
 const f=fixture(16,20),s=newPostFeed(f.authors);
 const page=await postPage(s,f.fetch,f.current);
 assert.equal(page.rows.length,15);assert.equal(f.metrics().queries,30);assert.equal(f.metrics().returned,30);
 const next=await postPage(page.next,f.fetch,f.current);
 assert.equal(next.rows.length,15);assert.equal(f.metrics().queries,45);
 assert.equal(new Set([...page.rows,...next.rows].map(x=>x.snap)).size,30);
 console.log('worst full page',f.metrics());
}
{
 const f=fixture(33,0);let s=newPostFeed(f.authors),count=0;
 do{const page=await postPage(s,f.fetch,f.current);count++;s=page.next;if(!page.more)break;}while(count<5);
 assert.equal(count,3);assert.equal(f.metrics().queries,33);
}
{
 const f=fixture(6,5),s=newPostFeed(f.authors);
 f.reject(f.authors[2]);await assert.rejects(postPage(s,f.fetch,f.current),/Denied/);
 assert(s.pools.flat().every(l=>!l.head&&!l.cursor&&!l.done));
 f.reject(null);const page=await postPage(s,f.fetch,f.current);assert.equal(page.rows.length,15);
 const stopped=postPage(page.next,async(a,c)=>{const v=await f.fetch(a,c);f.stop();return v;},f.current);
 assert.equal(await stopped,null);f.allow();
 const recovered=await postPage(page.next,f.fetch,f.current);assert.equal(recovered.rows.length,15);
 assert.equal(new Set([...page.rows,...recovered.rows].map(x=>x.snap)).size,30);
}
console.log('chronology incl nanosecond/author/doc ties, continuation/empty/revoked/late rollback PASS');
