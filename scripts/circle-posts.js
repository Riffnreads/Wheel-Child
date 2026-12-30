// A bounded, demand-driven merge of authorized per-author collections. No
// collection-group reads. A lane retains one unconsumed head between pages;
// its cursor advances only when that head is emitted. Firestore orders equal
// times by descending document ID within each lane; author ID breaks cross-lane
// ties. New writes are picked up on explicit refresh, not a live listener.
export const POST_PAGE_SIZE=15, POST_POOL_SIZE=16;
export function newPostFeed(authors) {
  const unique=[...new Set(authors)], pools=[];
  for(let i=0;i<unique.length;i+=POST_POOL_SIZE) {
    pools.push(unique.slice(i,i+POST_POOL_SIZE).map(author=>({author,head:null,cursor:null,done:false})));
  }
  return {pools,nextPool:0};
}
async function inFours(values,run,current) {
  const results=[];
  for(let i=0;i<values.length;i+=4) {
    if(!current()) return null;
    const batch=await Promise.allSettled(values.slice(i,i+4).map(run));
    if(!current()) return null;
    const fail=batch.find(value=>value.status==='rejected');
    if(fail) throw fail.reason;
    results.push(...batch.map(value=>value.value));
  }
  return results;
}
export async function postPage(feed,fetchHead,current) {
  if(!current()) return null;
  // Only the chosen pool is copied/read. Other pools keep their committed
  // cursors; visit each nonexhausted pool in turn before reading deeper.
  const pools=feed.pools.slice();
  let index=-1;
  for(let i=0;i<pools.length;i++) {
    const n=(feed.nextPool+i)%pools.length;
    if(pools[n].some(lane=>!lane.done||lane.head)){index=n;break;}
  }
  if(index<0)return {rows:[],next:feed,more:false};
  const lanes=pools[index]=pools[index].map(lane=>({...lane}));
  const rows=[];
  async function refill(lane) {
    if(lane.done||lane.head)return;
    if(!current()) return;
    const head=await fetchHead(lane.author,lane.cursor);
    if(!current()) return;
    lane.head=head||null;lane.done=!head;
  }
  if(!await inFours(lanes,refill,current))return null;
  while(rows.length<POST_PAGE_SIZE) {
    if(!current())return null;
    const ordered=lanes.filter(lane=>lane.head).sort((a,b)=>{
      const x=a.head.data().createdAt,y=b.head.data().createdAt;
      return y.seconds-x.seconds||y.nanoseconds-x.nanoseconds||
        (a.author<b.author?-1:a.author>b.author?1:0);
    });
    if(!ordered.length)break;
    const lane=ordered[0],snap=lane.head;
    rows.push({author:lane.author,snap});
    lane.cursor=snap;lane.head=null;
    // Need one fresh head before choosing another row. At the page limit,
    // defer when another buffered head already proves more posts exist.
    if(rows.length<POST_PAGE_SIZE || !lanes.some(l=>l.head)) await refill(lane);
  }
  if(!current())return null;
  const next={pools,nextPool:(index+1)%pools.length};
  return {rows,next,more:pools.some(pool=>pool.some(lane=>!lane.done||lane.head))};
}

import {createDiscussion,circleOwnerActions,closeCircleOwnerActions} from './circle-discussion.js?v=d6fb45ae3308';

export function mountCirclePosts(deps) {
  const {avatar,api,db,collection,query,orderBy,limit,startAfter,getDocsFromServer,
    addDoc,updateDoc,serverTimestamp,doc,writeBatch}=deps;
  const discussion=createDiscussion(deps);
  const $=id=>document.getElementById(id);
  const circle=$('wcReadingCircle'), box=$('postBody'), rows=$('postRows'), feedback=$('postFeedback'),
    status=$('postStatus'), load=$('loadPosts'), older=$('olderPosts'),
    send=$('sendPost'), cancel=$('cancelPost'), scope=$('postScope');
  const node=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
  const posts=author=>collection(db,'wcCircleAuthors',author,'posts');
  const allowed=uid=>uid && !circle.hidden && api.allowed(uid,uid) && window.wcWardrobeAccountReady(uid);
  const roster=uid=>[uid,...api.friends(uid)];
  let generation=0, authors=[], feed=null, seen=new Set(), editing=null, writing=null, pending=null;
  let scrollIntent=0, mayContinue=false, autoReady=false;
  let opened=null, waiting=false;
  const sameRoster=uid=>deps.rosterReady(uid)&&JSON.stringify(roster(uid))===JSON.stringify(authors);
  function controls(){
    load.disabled=older.disabled=send.disabled=!!(writing||pending);
    cancel.disabled=box.disabled=!!writing;
    rows.inert=!!writing;
  }
  function count(){ $('postCount').textContent=box.value.length+' / 500'; }
  function resetEditor(){
    editing=null;box.value='';count();cancel.hidden=true;
    send.textContent='Publish post';feedback.textContent='';
  }
  function busy(value){
    writing=value;
    controls();
  }
  function clearFeed(){
    closeCircleOwnerActions();generation++;authors=[];feed=null;seen.clear();rows.replaceChildren();
    scrollIntent=mayContinue=autoReady=false;
    scope.textContent=status.textContent='';older.hidden=true;
    load.textContent='Refresh posts';controls();
  }
  function reset(){opened=null;waiting=false;busy(null);resetEditor();clearFeed();}
  // Coalesce roster changes while the previous, now invalid page drains.
  // A failed read waits for an explicit retry, never a profile refresh.
  function changeLinks(){
    if(!opened)return;
    if(!allowed(opened)||api.viewer()!==opened){reset();return;}
    if(document.hidden||!navigator.onLine)return;
    if(authors.length&&!sameRoster(opened)){clearFeed();waiting=true;}
    if(!waiting)return;
    if(!deps.rosterReady(opened)){
      status.textContent='Waiting for confirmed friends. If this continues, reopen when online.';
      return;
    }
    if(pending||writing)return;
    waiting=false;
    void show();
  }
  function enter(){
    reset();
    if(circle.hidden)return;
    opened=api.viewer();
    waiting=true;
    if(!navigator.onLine)status.textContent='Reconnect to check posts.';
    else changeLinks();
  }
  function display({author,snap},uid,person,valid){
    const data=snap.data(), card=node('article',''), link=node('button','');
    link.type='button';link.className='post-author';
    link.append(person.avatar,node('b',person.name));
    link.onclick=()=>{
      if (!valid()) return;
      if (uid===author) window.wcOpenProfile?.();
      else window.wcOpenPrivateProfilePartner?.(uid,author,'circle');
    };
    const date=data.createdAt.toDate(), edited=!data.updatedAt.isEqual(data.createdAt);
    const stamp=node('time',date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})+(edited?' · Edited':''));
    stamp.dateTime=date.toISOString();
    const body=node('p',data.body);body.className='post-text';body.dir='auto';
    card.append(link,stamp,body);
    const toolbar=node('div','');toolbar.className='post-toolbar';card.append(toolbar);
    discussion(card,snap,uid,valid,()=>{
      clearFeed();status.textContent='This discussion could not be verified. Refresh posts to try again.';
    },toolbar);
    if (uid===author) {
      toolbar.append(circleOwnerActions('Post options',[
        ['Edit',()=>{
          if (!valid() || writing || pending || (box.value && !confirm('Replace your current draft?'))) return;
          editing=snap;box.value=data.body;count();cancel.hidden=false;
          send.textContent='Save edit';feedback.textContent='Editing your post.';box.focus();
        },'Edit post'],
        ['Delete',()=>{
          if (!valid() || writing || pending || !confirm('Delete this post for everyone who can see it?') || !valid()) return;
          save(uid,()=>writeBatch(db)
            .set(doc(db,'wcCircleAuthors',author,'removed',snap.id),{removed:true})
            .delete(snap.ref).commit(),'Post deleted.',editing?.id===snap.id);
        },'Delete post']
      ],()=>valid()&&!writing&&!pending));
    }
    return card;
  }
  async function show(continuing=false){
    if(pending||writing)return;
    const uid=api.viewer();
    if (!allowed(uid) || document.hidden || !navigator.onLine) {
      clearFeed();status.textContent='Reconnect to check posts.';return;
    }
    if(opened!==uid)return;
    if(!deps.rosterReady(uid)){waiting=true;changeLinks();return;}
    waiting=false;
    if(continuing && (!mayContinue||!feed||!sameRoster(uid)))return;
    if(!continuing){
      clearFeed();authors=roster(uid);feed=newPostFeed(authors);
    }
    const token=generation, op={};pending=op;
    const valid=()=>token===generation && allowed(uid) && !document.hidden && navigator.onLine && sameRoster(uid);
    const authorValid=author=>valid() && api.allowed(uid,author);
    scrollIntent=autoReady=false;controls();
    load.textContent='Refresh posts';
    scope.textContent=authors.length>POST_POOL_SIZE?'Showing recent posts from your circle as you scroll.':'Showing posts from you and your mutual friends.';
    status.textContent=continuing?'Checking more posts…':'Checking posts…';
    try{
      const page=await postPage(feed,async(author,cursor)=>{
        if(!authorValid(author))throw Error('Circle changed');
        const constraints=[orderBy('createdAt','desc')];
        if(cursor)constraints.push(startAfter(cursor));
        const snap=await getDocsFromServer(query(posts(author),...constraints,limit(1)));
        if(!authorValid(author)||snap.metadata.fromCache||snap.metadata.hasPendingWrites||snap.docs.length>1)
          throw Error('Unconfirmed posts');
        return snap.docs[0]||null;
      },valid);
      if(!page||!valid())return;
      const fresh=page.rows.filter(row=>!seen.has(row.author+'~'+row.snap.id));
      const ids=[...new Set(fresh.map(row=>row.author))];
      const identities=await inFours(ids,author=>api.identity(uid,author),valid);
      if(!valid()||!identities||identities.some(x=>!x))throw Error('Unverified author');
      const people=new Map(ids.map((id,i)=>[id,identities[i]]));
      const cards=fresh.map(row=>{
        const person=people.get(row.author);
        return display(row,uid,{name:person.name,avatar:avatar(row.author,person.name)},()=>authorValid(row.author));
      });
      if(!valid()||!ids.every(authorValid))return;
      // Commit rendered cards and cursors together only after the whole page
      // was confirmed. Never replace earlier cards when scrolling.
      rows.append(...cards);feed=page.next;
      fresh.forEach(row=>seen.add(row.author+'~'+row.snap.id));
      mayContinue=page.more;older.hidden=!mayContinue;
      autoReady=mayContinue&&cards.length>0;
      status.textContent=!rows.children.length?
        (mayContinue?'No recent posts in this portion of your circle. Load more to keep looking.':'No posts here yet.'):
        (!mayContinue?'You’re caught up. Refresh for updates.':authors.length<=POST_POOL_SIZE?'Newest first · Refresh for updates.':'Refresh for updates.');
    }catch{
      if(token===generation){clearFeed();load.textContent='Retry posts';status.textContent='Posts could not be verified. Try again.';}
    }finally{
      if(pending===op){pending=null;controls();}
      // If authorization changed without an event during a request, still
      // discard all previously rendered rows.
      if(token===generation&&!valid()){clearFeed();status.textContent='Your circle changed. Refresh for the current list.';}
      if(waiting)changeLinks();
    }
  }
  async function save(uid,write,message,clearDraft){
    if (!allowed(uid) || writing || pending) return;
    if (!navigator.onLine){feedback.textContent='Reconnect before saving.';return;}
    const op={};busy(op);feedback.textContent='Waiting for confirmation…';
    try{
      await write();
      if (op!==writing || !allowed(uid)) return;
      if (clearDraft) resetEditor();
      feedback.textContent=message;busy(null);void show();
    }catch{
      if (op===writing) {busy(null);if(waiting)changeLinks();feedback.textContent='Could not save the change. Try again.';}
    }
  }
  $('jumpCircleNotes').onclick=()=>{
    const target=$('wcCircleOwnerHeading');
    target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
  };
  box.oninput=count;
  cancel.onclick=resetEditor;
  $('postForm').onsubmit=e=>{
    e.preventDefault();
    const uid=api.viewer(),body=box.value.trim();
    if (!/[^\s\p{Z}\p{C}]/u.test(body) || box.value.length>500) {
      feedback.textContent='Enter 1–500 characters.';return;
    }
    if (editing && editing.data().body===body) {feedback.textContent='No changes yet.';return;}
    save(uid,()=>editing ? updateDoc(editing.ref,{body,updatedAt:serverTimestamp()}) :
      addDoc(posts(uid),{body,createdAt:serverTimestamp(),updatedAt:serverTimestamp()}),
      editing?'Post updated.':'Post published.',true);
  };
  load.onclick=()=>show();
  older.onclick=()=>show(true);
  // Require a new downward user gesture or its actual scroll with the
  // continuation control near the viewport. Layout changes, empty pages,
  // programmatic scrolls and intersection on initial render never auto-read.
  function markScroll(){
    if(!autoReady||pending||writing||circle.hidden||older.hidden)return;
    const rect=older.getBoundingClientRect();
    if(rect.bottom<0)return;
    // A wheel/swipe down at the very end may emit no scroll event at all.
    // The deliberate gesture itself is sufficient when the control is visible.
    if(rect.top<=window.innerHeight){scrollIntent=autoReady=false;void show(true);}
    else scrollIntent=performance.now()+1800;
  }
  circle.addEventListener('wheel',event=>{if(event.deltaY>0)markScroll();},{passive:true});
  let touchY=null;
  circle.addEventListener('touchstart',event=>{touchY=event.touches[0]?.clientY??null;},{passive:true});
  circle.addEventListener('touchmove',event=>{
    const y=event.touches[0]?.clientY;
    if(touchY!==null&&y<touchY-8){touchY=null;markScroll();}
  },{passive:true});
  document.addEventListener('keydown',event=>{
    if(circle.hidden||!['ArrowDown','PageDown','End',' '].includes(event.key)||event.target.closest?.('input,textarea,button,[contenteditable]'))return;
    markScroll();
  });
  document.addEventListener('scroll',()=>{
    if(scrollIntent<performance.now()||!autoReady||pending||writing||circle.hidden||older.hidden)return;
    const rect=older.getBoundingClientRect();
    if(rect.top<=window.innerHeight+100){
      scrollIntent=autoReady=false;void show(true);
    }
  },{capture:true,passive:true});
  document.addEventListener('wc:reader-profile-links',changeLinks);
  window.addEventListener('wc229-avatar-clear',reset);
  window.addEventListener('offline',()=>{
    if(!opened)return;
    clearFeed();waiting=true;status.textContent='Reconnect to check posts.';
  });
  window.addEventListener('online',changeLinks);
  document.addEventListener('visibilitychange',()=>{
    if(!opened)return;
    if(document.hidden){waiting=false;clearFeed();}
    else if(waiting)changeLinks();
    else if(!authors.length)status.textContent='Refresh for the latest posts.';
  });
  new MutationObserver(enter).observe(circle,{attributes:true,attributeFilter:['hidden']});
}
