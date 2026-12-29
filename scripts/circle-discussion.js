// One open thread. No listeners or child reads on the timeline itself.
export function createDiscussion({db,doc,collection,getDocFromServer,getDocsFromServer,
  runTransaction,query,orderBy,startAfter,limit,profile,addDoc,updateDoc,deleteDoc,serverTimestamp}) {
  let close;
  function el(tag,text='',cls=''){
    const element=document.createElement(tag);
    element.textContent=text;element.className=cls;
    return element;
  }
  function button(text,action,cls){
    const b=el('button',text,cls);
    b.type='button';b.onclick=action;
    return b;
  }
  return (card,post,uid,valid,unavailable)=>{
    const toggle=button('Likes & comments',open,'thread-toggle');
    toggle.setAttribute('aria-expanded','false');
    card.append(toggle);
    function open(){
      const expanded=toggle.getAttribute('aria-expanded')==='true';
      close?.();
      if (expanded || !valid()) return;
      const panel=el('section','','thread-panel'), list=el('div'), status=el('p'),
        controls=el('div','','thread-controls'), form=el('form'), box=document.createElement('textarea'),
        send=el('button','Post comment'), cancel=button('Cancel edit',reset),
        count=el('span'), refresh=button('Refresh discussion',()=>read()),
        older=button('Older comments',()=>read(cursor)), like=button('Like',react);
      const comments=collection(post.ref,'comments'), likes=collection(post.ref,'likes'),
        mine=doc(likes,uid);
      let editing=null, cursor=null, liked=false, busy=false;
      const active=()=>panel.isConnected && valid();
      close=()=>{
        panel.remove();toggle.setAttribute('aria-expanded','false');
        toggle.textContent='Likes & comments';close=null;
      };
      toggle.setAttribute('aria-expanded','true');toggle.textContent='Close discussion';
      panel.setAttribute('aria-label','Likes and comments');
      status.setAttribute('role','status');
      box.setAttribute('aria-label','Your comment');box.maxLength=500;
      box.rows=2;box.placeholder='Write a comment…';
      cancel.hidden=older.hidden=true;send.type='submit';
      controls.append(like,count,refresh);
      form.append(box,send,cancel);
      panel.append(controls,el('p','Everyone who can see this post can read comments. For a private reply, use Messages.'),
        form,status,list,older);
      card.append(panel);
      function reset(){
        editing=null;box.value='';cancel.hidden=true;send.textContent='Post comment';
      }
      function wait(text){
        busy=true;status.textContent=text;
        send.disabled=cancel.disabled=true;
        for (const item of [controls,list,older]) item.inert=true;
      }
      async function write(action,done,clear=false){
        if (!active() || busy) return;
        if (!navigator.onLine) return unavailable();
        const draft=box.value;
        wait('Waiting for confirmation…');
        try {
          await action();
          if (!active()) return;
          if (clear) {
            const next=box.value;
            reset();
            if (next!==draft) box.value=next;
          }
          busy=false;await read(null,done);
        } catch {
          if (active()) {busy=false;await read(null,'Change unconfirmed. Check before retrying.');}
        }
      }
      function react(){
        const desired=!liked;
        write(()=>runTransaction(db,async tx=>{
          const current=await tx.get(mine);
          if (!active()) throw Error('Closed');
          if (current.exists()===desired) return;
          if (desired) tx.set(mine,{liked:true});
          else tx.delete(mine);
        }),'');
      }
      form.onsubmit=e=>{
        e.preventDefault();
        const body=box.value.trim();
        if (!/[^\s\p{Z}\p{C}]/u.test(body) || box.value.length>500){
          status.textContent='Enter 1–500 characters.';return;
        }
        if (editing?.data().body===body){status.textContent='No changes yet.';return;}
        write(()=>editing ? updateDoc(editing.ref,{body,updatedAt:serverTimestamp()}) :
          addDoc(comments,{reader:uid,body,createdAt:serverTimestamp(),updatedAt:serverTimestamp()}),
          editing?'Comment updated.':'Comment added.',true);
      };
      async function row(snapshot){
        const c=snapshot.data(), own=c.reader===uid;
        const name=own?'You':(await profile(c.reader)).username || 'Reader';
        const item=el('div','','thread-item'), body=el('p',c.body,'thread-body');
        body.dir='auto';
        item.append(el('strong',name),el('time',c.createdAt.toDate().toLocaleString()+
          (c.createdAt.isEqual(c.updatedAt)?'':' · Edited')),body);
        if (own) item.append(button('Edit comment',()=>{
          if (!active() || busy || (box.value && !confirm('Replace your comment draft?'))) return;
          editing=snapshot;box.value=c.body;cancel.hidden=false;send.textContent='Save comment';box.focus();
        }),button('Delete comment',()=>{
          if (confirm('Delete your comment?')) write(()=>deleteDoc(snapshot.ref),'Comment deleted.',editing?.id===snapshot.id);
        }));
        return item;
      }
      async function read(after=null,message=''){
        if (busy || !active()) return;
        wait('Checking discussion…');list.replaceChildren();count.textContent='';
        older.hidden=true;
        try {
          const [parent,own,total,page]=await Promise.all([
            getDocFromServer(post.ref),getDocFromServer(mine),
            getDocsFromServer(query(likes,limit(21))),
            getDocsFromServer(query(comments,orderBy('createdAt','desc'),...(after?[startAfter(after)]:[]),limit(9)))
          ]);
          if (!active()) return;
          if (!parent.exists() || [parent,own,total,page].some(s=>s.metadata.fromCache || s.metadata.hasPendingWrites))
            return unavailable();
          if (!parent.data().updatedAt.isEqual(post.data().updatedAt)) return unavailable();
          const items=await Promise.all(page.docs.slice(0,8).map(row));
          if (!active()) return;
          liked=own.exists();like.textContent=liked?'Unlike':'Like';
          like.setAttribute('aria-pressed',String(liked));
          count.textContent=total.size>20?'20+ likes':total.size+(total.size===1?' like':' likes');
          list.replaceChildren(...items);cursor=page.docs[7];older.hidden=page.size<=8;
          status.textContent=message || (items.length?(after?'Older comments':'Newest comments first'):'No comments here yet.');
          busy=false;
          send.disabled=cancel.disabled=false;
          for (const item of [controls,list,older]) item.inert=false;
          if (after) {status.tabIndex=-1;status.focus();}
        } catch {if (active()) unavailable();}
      }
      void read();
    }
  };
}
