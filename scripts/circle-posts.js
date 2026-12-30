// Each lane is an authorized collection, newest first, including Firestore's
// descending document ID tie-break. Only advance past rows actually displayed.
export async function postPage(authors, cursors, fetchChunk, current) {
  const lanes = authors.map(author=>({author,rows:[],done:false}));
  const next = new Map(cursors), rows = [];
  while (rows.length < 16) {
    if (!current()) return null;
    await Promise.all(lanes.map(async lane=>{
      if (lane.done || lane.rows.length) return;
      lane.rows = await fetchChunk(lane.author, next.get(lane.author));
      lane.done = lane.rows.length < 4;
    }));
    if (!current()) return null;
    const ordered = lanes.filter(lane=>lane.rows.length).sort((a,b)=>{
      const x=a.rows[0].data().createdAt, y=b.rows[0].data().createdAt;
      return y.seconds-x.seconds || y.nanoseconds-x.nanoseconds || authors.indexOf(a.author)-authors.indexOf(b.author);
    });
    if (!ordered.length) break;
    const lane=ordered[0], snap=lane.rows.shift();
    if (rows.length===15) return {rows,next,more:true};
    next.set(lane.author,snap);
    rows.push({author:lane.author,snap});
  }
  return {rows,next,more:false};
}

import {createDiscussion,circleOwnerActions,closeCircleOwnerActions} from './circle-discussion.js?v=e3c633049f93';

export function mountCirclePosts(deps) {
  const {avatar,api,db,collection,query,orderBy,limit,startAfter,getDocsFromServer,
    addDoc,updateDoc,serverTimestamp,doc,writeBatch}=deps;
  const discussion=createDiscussion(deps);
  const $=id=>document.getElementById(id);
  const circle=$('wcReadingCircle'), box=$('postBody'), rows=$('postRows'), feedback=$('postFeedback'),
    status=$('postStatus'), load=$('loadPosts'), older=$('olderPosts'), group=$('otherAuthors'),
    send=$('sendPost'), cancel=$('cancelPost'), scope=$('postScope');
  const node=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
  const posts=author=>collection(db,'wcCircleAuthors',author,'posts');
  const allowed=uid=>uid && !circle.hidden && api.allowed(uid,uid) && window.wcWardrobeAccountReady(uid);
  const roster=uid=>[uid,...api.friends(uid)];
  let generation=0, authors=[], batch=0, cursors=new Map(), editing=null, writing=null;
  function count(){ $('postCount').textContent=box.value.length+' / 500'; }
  function resetEditor(){
    editing=null;box.value='';count();cancel.hidden=true;
    send.textContent='Publish post';feedback.textContent='';
  }
  function busy(value){
    writing=value;
    for (const button of [send,cancel,box,load,older,group]) button.disabled=!!value;
    rows.inert=!!value;
  }
  function clearFeed(){
    closeCircleOwnerActions();generation++;authors=[];batch=0;cursors.clear();rows.replaceChildren();
    scope.textContent=status.textContent='';group.hidden=older.hidden=true;
    load.textContent='Show posts';load.disabled=!!writing;
  }
  function reset(){busy(null);resetEditor();clearFeed();}
  function changeLinks(){
    if (authors.length && (!allowed(authors[0]) || JSON.stringify(roster(authors[0]))!==JSON.stringify(authors))) {
      clearFeed();status.textContent='Your circle changed. Show posts again for the current list.';
    }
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
          if (!valid() || writing || (box.value && !confirm('Replace your current draft?'))) return;
          editing=snap;box.value=data.body;count();cancel.hidden=false;
          send.textContent='Save edit';feedback.textContent='Editing your post.';box.focus();
        },'Edit post'],
        ['Delete',()=>{
          if (!valid() || writing || !confirm('Delete this post for everyone who can see it?') || !valid()) return;
          save(uid,()=>writeBatch(db)
            .set(doc(db,'wcCircleAuthors',author,'removed',snap.id),{removed:true})
            .delete(snap.ref).commit(),'Post deleted.',editing?.id===snap.id);
        },'Delete post']
      ],()=>valid()&&!writing));
    }
    return card;
  }
  async function show(index=0,continuing=false){
    const uid=api.viewer();
    if (!allowed(uid) || writing || document.hidden || !navigator.onLine) {
      clearFeed();status.textContent='Reconnect to check posts.';return;
    }
    const token=++generation;
    authors=roster(uid);batch=index;
    const list=authors.slice(index*4,index*4+4), total=Math.ceil(authors.length/4);
    const valid=()=>token===generation && allowed(uid) && !document.hidden && list.every(id=>api.allowed(uid,id));
    closeCircleOwnerActions();rows.replaceChildren();older.hidden=group.hidden=true;load.disabled=true;
    load.textContent='Refresh posts';scope.textContent='';status.textContent='Checking posts…';
    if (!continuing) cursors.clear();
    try{
      const page=await postPage(list,cursors,async(author,cursor)=>{
        const constraints=[orderBy('createdAt','desc')];
        if (cursor) constraints.push(startAfter(cursor));
        const snap=await getDocsFromServer(query(posts(author),...constraints,limit(4)));
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) throw Error('Unconfirmed posts');
        return snap.docs;
      },valid);
      if (!page || !valid()) return;
      const identities=await Promise.all(list.map(author=>api.identity(uid,author)));
      if (!valid() || identities.some(x=>!x)) return;
      const cards=page.rows.map(row=>{
        const person=identities[list.indexOf(row.author)];
        return display(row,uid,{name:person.name,avatar:avatar(row.author,person.name)},valid);
      });
      scope.textContent=total>1?'Showing posts · Group '+(index+1)+' of '+total+' · Next group for more friends.':'Showing posts from you and your mutual friends.';
      group.hidden=total===1;
      group.textContent=index+1===total?'First group':'Next group';
      status.textContent=cards.length?(total>1?'Newest first within this group · Refresh for updates.':'Newest first · Refresh for updates.'):'No posts here yet.';
      rows.replaceChildren(...cards);cursors=page.next;older.hidden=!page.more;
      if (continuing || index) {status.tabIndex=-1;status.focus();status.scrollIntoView({block:'start'});}
    }catch{
      if (token===generation) {clearFeed();status.textContent='Posts could not be verified. Try again.';}
    }finally{if (token===generation) load.disabled=!!writing;}
  }
  async function save(uid,write,message,clearDraft){
    if (!allowed(uid) || writing) return;
    if (!navigator.onLine){feedback.textContent='Reconnect before saving.';return;}
    const op={};busy(op);feedback.textContent='Waiting for confirmation…';
    try{
      await write();
      if (op!==writing || !allowed(uid)) return;
      if (clearDraft) resetEditor();
      feedback.textContent=message;busy(null);void show();
    }catch{
      if (op===writing) {busy(null);feedback.textContent='Could not save the change. Try again.';}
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
  load.onclick=()=>show(batch);
  older.onclick=()=>show(batch,true);
  group.onclick=()=>show((batch+1)%Math.ceil(authors.length/4));
  document.addEventListener('wc:reader-profile-links',changeLinks);
  window.addEventListener('wc229-avatar-clear',reset);
  window.addEventListener('offline',clearFeed);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearFeed();});
  new MutationObserver(reset).observe(circle,{attributes:true,attributeFilter:['hidden']});
}
