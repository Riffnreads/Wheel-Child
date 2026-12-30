// Compact action disclosure, shared by post and comment owners. No data reads.
let openActions;
export function closeCircleOwnerActions(){openActions?.close();}
export function circleOwnerActions(label,actions,valid){
  const wrap=document.createElement('span'),toggle=document.createElement('button'),menu=document.createElement('span');
  wrap.className='circle-owner-actions';toggle.className='circle-action-dots';toggle.textContent='⋯';toggle.type='button';
  toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-expanded','false');
  menu.className='circle-action-menu';menu.hidden=true;
  const close=()=>{menu.hidden=true;toggle.setAttribute('aria-expanded','false');if(openActions?.wrap===wrap)openActions=null;};
  toggle.onclick=()=>{
    if(!valid())return;
    if(!menu.hidden){close();return;}
    closeCircleOwnerActions();openActions={wrap,close,toggle};menu.hidden=false;toggle.setAttribute('aria-expanded','true');
  };
  for(const [text,action,aria] of actions){
    const item=document.createElement('button');item.type='button';item.textContent=text;
    if(aria)item.setAttribute('aria-label',aria);
    item.onclick=()=>{close();if(valid())action();};menu.append(item);
  }
  wrap.append(toggle,menu);return wrap;
}
if(typeof document!=='undefined'){
  document.addEventListener('click',e=>{if(openActions&&!openActions.wrap.contains(e.target))closeCircleOwnerActions();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&openActions){openActions.toggle.focus();closeCircleOwnerActions();}});
}
function textIcon(button,label,icon,text=''){
  const span=document.createElement('span');span.className='circle-action-icon';span.setAttribute('aria-hidden','true');if(icon==='discussion'){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','20');svg.setAttribute('height','20');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');svg.setAttribute('stroke-linejoin','round');path.setAttribute('d','M5 3.5h14a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-7l-5 4v-4H5A2.5 2.5 0 0 1 2.5 15V6A2.5 2.5 0 0 1 5 3.5z');svg.append(path);span.append(svg);
  }else span.textContent=icon;
  button.replaceChildren(span);if(text)button.append(document.createTextNode(text));button.setAttribute('aria-label',label);button.title=label;
}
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
  return (card,post,uid,valid,unavailable,toolbar=card)=>{
    const toggle=button('Likes & comments',open,'thread-toggle');
    toggle.setAttribute('aria-expanded','false');
    textIcon(toggle,'Discussion: Likes & comments','discussion','Discussion');toolbar.append(toggle);
    function open(){
      const expanded=toggle.getAttribute('aria-expanded')==='true';
      close?.();
      if (expanded || !valid()) return;
      const panel=el('section','','thread-panel'), list=el('div'), status=el('p'),
        controls=el('div','','thread-controls'), form=el('form'), box=document.createElement('textarea'),
        send=el('button'), cancel=button('Cancel edit',reset),
        count=el('span','','thread-like-count'), refresh=button('Refresh discussion',()=>read(),'thread-refresh'),
        older=button('Older comments',()=>read(cursor),'thread-older'), like=button('Like',react,'thread-like');
      const comments=collection(post.ref,'comments'), likes=collection(post.ref,'likes'),
        mine=doc(likes,uid);
      let editing=null, cursor=null, liked=false, busy=false;
      const active=()=>panel.isConnected && valid();
      close=()=>{
        closeCircleOwnerActions();panel.remove();toggle.setAttribute('aria-expanded','false');
        textIcon(toggle,'Discussion: Likes & comments','discussion','Discussion');close=null;
      };
      toggle.setAttribute('aria-expanded','true');textIcon(toggle,'Close discussion','discussion','Close');
      textIcon(like,'Like','♡');like.setAttribute('aria-pressed','false');textIcon(refresh,'Refresh discussion','↻','Refresh');send.className='circle-submit';
      panel.setAttribute('aria-label','Likes and comments');
      status.setAttribute('role','status');
      box.setAttribute('aria-label','Your comment');box.maxLength=500;
      box.rows=1;box.placeholder='Write a comment…';
      cancel.hidden=older.hidden=true;send.type='submit';
      controls.append(like,count,refresh);
      const entry=el('div','','thread-entry');
      function resize(){
        box.style.height='auto';
        box.style.height=(box.scrollHeight+2)+'px';
      }
      function update(){
        const label=editing?'Save comment':'Post comment';
        send.title=label;send.setAttribute('aria-label',label);
        send.disabled=busy || !/[^\s\p{Z}\p{C}]/u.test(box.value) || box.value.length>500;
        resize();
      }
      box.addEventListener('input',update);
      box.addEventListener('keydown',e=>{
        if(e.key==='Enter' && (e.ctrlKey||e.metaKey) && !e.isComposing && !send.disabled){
          e.preventDefault();form.requestSubmit(send);
        }
      });
      const arrow=el('span','↑');arrow.setAttribute('aria-hidden','true');send.append(arrow);
      entry.append(box,send);form.append(entry,cancel);
      panel.append(controls,el('p','Comments are visible to everyone who can see this post.'),
        older,list,status,form);
      card.append(panel);update();
      function reset(){
        editing=null;box.value='';cancel.hidden=true;update();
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
        const username=own?'':(await profile(c.reader)).username;
        const name=own?'You':username || 'Reader';
        const item=el('div','','thread-item'), body=el('p',c.body,'thread-body');
        body.dir='auto';
        item.append(el('strong',name),el('time',c.createdAt.toDate().toLocaleString()+
          (c.createdAt.isEqual(c.updatedAt)?'':' · Edited')),body);
        if (!own) {
          const reply=button('Reply',()=>{
            if (!active() || busy) return;
            if (editing) {status.textContent='Save or cancel your edit before replying.';return;}
            const prefix=username?'@'+username.replace(/^@/,'')+' ':name+': ';
            if (!box.value.startsWith(prefix)) {
              if (prefix.length+box.value.length>box.maxLength) {
                status.textContent='Shorten the draft to add a reply.';box.focus();return;
              }
              box.value=prefix+box.value;
            }
            update();box.focus();box.setSelectionRange(box.value.length,box.value.length);
            status.textContent='Plain text reply. No alert will be sent.';
          },'thread-reply');
          reply.setAttribute('aria-label','Reply to '+name);
          item.append(reply);
        }
        if (own) {item.classList.add('has-owner-actions');item.append(circleOwnerActions('Comment options',[['Edit',()=>{
          if (!active() || busy || (box.value && !confirm('Replace your comment draft?'))) return;
          editing=snapshot;box.value=c.body;cancel.hidden=false;update();box.focus();
        },'Edit comment'],['Delete',()=>{
          if (confirm('Delete your comment?')) write(()=>deleteDoc(snapshot.ref),'Comment deleted.',editing?.id===snapshot.id);
        },'Delete comment']],()=>active()&&!busy));}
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
          liked=own.exists();textIcon(like,liked?'Unlike':'Like',liked?'♥':'♡');
          like.setAttribute('aria-pressed',String(liked));
          count.textContent=total.size>20?'20+ likes':total.size+(total.size===1?' like':' likes');
          list.replaceChildren(...items.reverse());cursor=page.docs[7];older.hidden=page.size<=8;
          status.textContent=message || (items.length?(after?'Older comments':'Latest comments'):'No comments here yet.');
          busy=false;
          cancel.disabled=false;update();
          for (const item of [controls,list,older]) item.inert=false;
          if (after) {status.tabIndex=-1;status.focus();}
        } catch {if (active()) unavailable();}
      }
      void read();
    }
  };
}
