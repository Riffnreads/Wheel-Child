(() => {
  'use strict';
  const ttl=24*60*60*1000, pageSize=12;
  const noteId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
  const normalized=text=>typeof text==='string'?text.trim():'';
  const validText=text=>typeof text==='string'&&text===normalized(text)&&text.length>=1&&text.length<=60&&!/[\r\n\t]/.test(text);
  function noteValue(data,now){
    if(!data||typeof now!=='number'||!Number.isFinite(now)||!validText(data.text))return null;
    const time=data.publishedAt?.toMillis?.();
    if(!Number.isFinite(time)||time>now||time+ttl<=now)return null;
    return {text:data.text,publishedAt:time,expires:time+ttl};
  }
  function connect({db,doc,onSnapshot,setDoc,deleteDoc,serverTimestamp,auth,viewer,mutualFriends,canOpen,profile,avatar,request=fetch,monotonic=()=>performance.now(),wall=()=>Date.now()}){
    const own=uid=>noteId(uid)&&uid===viewer()&&auth.currentUser?.uid===uid;
    const allowed=(uid,author)=>own(uid)&&noteId(author)&&(author===uid||canOpen(uid,author));
    const ref=author=>doc(db,'wcReaderNotes',author);
    // Same authenticated, masked Firestore batch-get pattern already used for care.
    // Read only a nonexistent clock field on the signed-in user's own profile:
    // no adventure or private reading history is loaded. An upper-bound clock
    // expires notes conservatively during transit and does not trust device time.
    async function clock(uid){
      if(!own(uid))throw Error('Account changed.');
      const user=auth.currentUser, project=auth.app.options.projectId;
      if(typeof project!=='string'||!/^[a-z0-9-]+$/.test(project))throw Error('Server time unavailable.');
      const root='projects/'+project+'/databases/(default)/documents', name=root+'/users/'+uid;
      const controller=new AbortController();
      let timer;
      try{
        const token=await user.getIdToken();
        if(!own(uid)||auth.currentUser!==user)throw Error('Account changed.');
        const start=monotonic();timer=setTimeout(()=>controller.abort(),4000);
        const response=await request('https://firestore.googleapis.com/v1/'+root+':batchGet',{
          method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({documents:[name],mask:{fieldPaths:['noteClockOnly']}}),
          cache:'no-store',redirect:'error',signal:controller.signal
        });
        if(!response.ok)throw Error('Server time unavailable.');
        const rows=await response.json(),row=rows?.[0],stamp=row?.readTime;
        const match=typeof stamp==='string'&&/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(stamp);
        const server=match&&Date.parse(match[1]+'.'+(match[2]||'').slice(0,3).padEnd(3,'0')+'Z');
        const received=monotonic(),receivedWall=wall(),trip=received-start;
        if(rows?.length!==1||(row?.found?.name||row?.missing)!==name||!Number.isFinite(server)
          ||!Number.isFinite(trip)||trip<0||trip>4000||!own(uid)||auth.currentUser!==user)throw Error('Server time unavailable.');
        return {now:()=>own(uid)&&auth.currentUser===user
          ? server+Math.ceil(trip)+Math.max(0,monotonic()-received,wall()-receivedWall) : NaN};
      }finally{clearTimeout(timer);}
    }
    function watch(uid,author,receive){
      if(!allowed(uid,author)){receive(null,true);return ()=>{};}
      return onSnapshot(ref(author),{includeMetadataChanges:true},snapshot=>{
        if(!allowed(uid,author)){receive(null,true);return;}
        // Neither a cached value nor an optimistic write is authorized display.
        if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites){receive(null,false);return;}
        receive(snapshot.data()||null,true);
      },()=>receive(null,true));
    }
    async function publish(uid,text){
      text=normalized(text);
      if(!own(uid)||!validText(text))throw Error('Write a note of 1–60 characters.');
      await setDoc(ref(uid),{text,publishedAt:serverTimestamp()});
      if(!own(uid))throw Error('Account changed.');
    }
    async function remove(uid){
      if(!own(uid))throw Error('Account changed.');
      await deleteDoc(ref(uid));
      if(!own(uid))throw Error('Account changed.');
    }
    async function identity(uid,author){
      if(!allowed(uid,author))return null;
      const result=await profile(author);
      if(!allowed(uid,author))return null;
      const name=result.readerDisplayName||result.username||'Reader';
      return {name,avatar:avatar(author,name)};
    }
    return {viewer,allowed,clock,watch,publish,remove,identity,
      friends:uid=>own(uid)?[...new Set(mutualFriends(uid).filter(id=>id!==uid&&allowed(uid,id)))].sort():[]};
  }
  // Every screen owns a bounded, cancelable subscription set. No global note
  // listeners, background polling or retained notes when the view disappears.
  function session({api,uid,authors,active,change,status,visibility=()=>document.visibilityState,
    visibilityTarget=document,schedule=setTimeout,cancel=clearTimeout}){
    let generation=0,stopped=false,stops=[],timer,clock,values=new Map(),pending=new Set();
    const live=()=>!stopped&&active()&&api.viewer()===uid&&visibility()!=='hidden';
    const clear=()=>{
      generation++;stops.forEach(off=>off());stops=[];cancel(timer);timer=undefined;clock=null;
      values.clear();pending.clear();change(new Map());
    };
    function paint(){
      cancel(timer);timer=undefined;
      if(!live()||!clock){values.clear();change(new Map());return;}
      const now=clock.now(), visible=new Map();
      if(!Number.isFinite(now)){values.clear();change(visible);status('unavailable');return;}
      for(const [author,data] of values){
        const note=api.allowed(uid,author)&&noteValue(data,now);
        if(note)visible.set(author,note);else values.delete(author);
      }
      change(visible);
      if(visible.size){
        const remaining=Math.min(...[...visible.values()].map(note=>note.expires-now));
        timer=schedule(paint,Math.max(1,Math.ceil(remaining)));
      }
    }
    async function start(){
      clear();
      if(!live())return;
      const token=generation;status('checking');
      try{
        const time=await api.clock(uid);
        if(!live()||token!==generation)return;
        clock=time;
      }catch{
        if(live()&&token===generation)status('unavailable');return;
      }
      const eligible=[...new Set(authors)].filter(author=>api.allowed(uid,author));
      pending=new Set(eligible);
      status(pending.size?'checking':'ready',pending);
      if(!pending.size)return;
      for(const author of eligible){
        const off=api.watch(uid,author,(data,settled)=>{
          if(!live()||token!==generation)return;
          if(data&&api.allowed(uid,author))values.set(author,data);else values.delete(author);
          if(settled){pending.delete(author);status(pending.size?'checking':'ready',pending);}
          paint();
        });
        stops.push(off);
      }
    }
    function visibilityChanged(){if(visibility()==='hidden')clear();else if(!stopped)void start();}
    visibilityTarget.addEventListener('visibilitychange',visibilityChanged);
    void start();
    return {refresh:start,stop(){if(stopped)return;stopped=true;visibilityTarget.removeEventListener('visibilitychange',visibilityChanged);clear();}};
  }
  if(typeof module==='object'){module.exports={connect,session,noteValue,validText,ttl,pageSize};return;}
  const $=id=>document.getElementById(id);
  const circle=$('wcReadingCircle'),profileOverlay=$('wcProfileOverlay'),editor=$('wcCircleNoteEditor');
  const gateway=()=>window.wcReaderNotes;
  const text=(node,value)=>{node.textContent=value;};
  let circleView,ownView,editorView;
  const currentUid=()=>gateway()?.viewer();
  function ownerReady(uid){return !!uid&&uid===currentUid()&&window.wcWardrobeAccountReady?.(uid);}
  function element(tag,label){const node=document.createElement(tag);if(label)text(node,label);return node;}
  function pulse(node,note,empty=''){text(node,note?.text||empty);node.hidden=!note&&!empty;}
  // Removal needs owner authorization, never a clock sample or cached text.
  function removalFallback(view,edit){
    const remove=element('button','Remove my note'),status=element('span');
    remove.type='button';status.setAttribute('role','status');
    edit.after(remove,status);
    const active=()=>remove.isConnected&&ownerReady(view.uid)&&(circleView===view||ownView===view);
    remove.onclick=async()=>{
      if(!active()||remove.disabled||!window.confirm('Remove my current Reading Circle note, if any? This cannot be undone.')||!active())return;
      remove.disabled=true;text(status,'Removing note…');
      try{
        await gateway().remove(view.uid);
        if(active())text(status,'No note remains.');
      }catch{
        if(active())text(status,'Could not remove your note. Please try again.');
      }finally{if(active())remove.disabled=false;}
    };
    view.removeFallback=()=>{remove.remove();status.remove();};
    view.toggleFallback=hidden=>{remove.hidden=hidden;if(hidden)text(status,'');};
  }
  function updateOwn(view,note){
    if(!view)return;
    view.note=note||null;view.toggleFallback(!!note);
  }
  function openEditor(view,button){
    if(!view||!view.canEdit||!ownerReady(view.uid)||editor.open)return;
    editorView={uid:view.uid,returnFocus:button,view};
    $('wcCircleNoteInput').value=view.note?.text||'';
    text($('wcCircleNoteStatus'),'');
    $('wcCircleNoteRemove').hidden=!view.note;
    $('wcCircleNoteSubmit').disabled=false;$('wcCircleNoteRemove').disabled=false;
    editor.showModal();$('wcCircleNoteInput').focus();
  }
  function closeEditor(){if(editor.open)editor.close();}
  $('wcCircleNoteCancel').addEventListener('click',closeEditor);
  editor.addEventListener('close',()=>{
    const last=editorView;editorView=null;$('wcCircleNoteInput').value='';text($('wcCircleNoteStatus'),'');
    if(last&&ownerReady(last.uid)&&last.returnFocus?.isConnected)last.returnFocus.focus();
  });
  async function saveEditor(remove=false){
    const target=editorView,api=gateway();
    if(!target||!ownerReady(target.uid))return;
    const value=normalized($('wcCircleNoteInput').value);
    if(!remove&&!validText(value)){text($('wcCircleNoteStatus'),'Enter 1–60 characters.');return;}
    $('wcCircleNoteSubmit').disabled=true;$('wcCircleNoteRemove').disabled=true;
    text($('wcCircleNoteStatus'),remove?'Removing note…':'Publishing note…');
    try{
      if(remove)await api.remove(target.uid);else await api.publish(target.uid,value);
      if(editorView!==target||!ownerReady(target.uid))return;
      closeEditor();
      // Re-check expiry and acknowledged records. This is an explicit write
      // response, not background polling.
      target.view.session?.refresh();
    }catch{
      if(editorView!==target||!ownerReady(target.uid))return;
      text($('wcCircleNoteStatus'),'Could not save your note. Please try again.');
      $('wcCircleNoteSubmit').disabled=false;$('wcCircleNoteRemove').disabled=false;
    }
  }
  $('wcCircleNoteForm').addEventListener('submit',event=>{event.preventDefault();void saveEditor();});
  $('wcCircleNoteRemove').addEventListener('click',()=>void saveEditor(true));
  function closeCircle(){
    const previous=circleView;circleView=null;previous?.removeFallback();previous?.session?.stop();
    $('wcCircleNotesList').replaceChildren();$('wcCircleOwnerNote').textContent='';
    $('wcCircleOwnerIdentity').replaceChildren();$('wcCircleStatus').textContent='';
    if(editorView?.view===previous)closeEditor();
  }
  function renderCircle(view,notes){
    if(circleView!==view||circle.hidden||!ownerReady(view.uid))return;
    updateOwn(view,notes.get(view.uid));
    pulse($('wcCircleOwnerNote'),view.note,'No active note.');
    text($('wcCircleOwnerEdit'),view.note?'Edit or remove note':'Write a note');
    const list=$('wcCircleNotesList');list.replaceChildren();
    const rows=[...notes.entries()].filter(([author])=>author!==view.uid&&gateway().allowed(view.uid,author))
      .sort((a,b)=>b[1].publishedAt-a[1].publishedAt||a[0].localeCompare(b[0]));
    if(!rows.length){list.append(element('p','No active notes on this page.'));return;}
    for(const [author,note] of rows){
      const row=element('article');row.className='wc-circle-note-row';
      const who=element('div');who.className='wc-circle-person';
      const label=element('button','Reader');label.type='button';label.className='wc-circle-reader-link';
      label.addEventListener('click',()=>{if(circleView===view&&gateway().allowed(view.uid,author))window.wcOpenPrivateProfilePartner?.(view.uid,author,'circle');});
      who.append(label);const bubble=element('p',note.text);bubble.className='wc-circle-bubble';
      row.append(who,bubble);list.append(row);
      gateway().identity(view.uid,author).then(identity=>{
        if(!identity||!row.isConnected||circleView!==view||!gateway().allowed(view.uid,author))return;
        text(label,identity.name);who.prepend(identity.avatar);
      }).catch(()=>{});
    }
  }
  function openCircle(page=0){
    closeCircle();const api=gateway(),uid=api?.viewer();
    if(circle.hidden||!ownerReady(uid)||!$('wcSocialOverlay')?.hidden)return;
    const friends=api.friends(uid),pages=Math.max(1,Math.ceil(friends.length/pageSize));
    page=Math.max(0,Math.min(pages-1,page));
    const view=circleView={uid,page,signature:JSON.stringify(friends),note:null,session:null,canEdit:false};
    $('wcCircleOwnerEdit').disabled=true;
    text($('wcCirclePaginationLabel'),'Page '+(page+1)+' of '+pages);
    $('wcCirclePrevious').disabled=page===0;$('wcCircleNext').disabled=page===pages-1;
    const ownerRow=$('wcCircleOwnerIdentity');
    api.identity(uid,uid).then(identity=>{
      if(!identity||circleView!==view||circle.hidden||!ownerReady(uid))return;
      ownerRow.replaceChildren(identity.avatar,element('strong',identity.name));
    }).catch(()=>{});
    removalFallback(view,$('wcCircleOwnerEdit'));
    view.session=session({api,uid,authors:[uid,...friends.slice(page*pageSize,(page+1)*pageSize)],
      active:()=>circleView===view&&!circle.hidden&&ownerReady(uid),change:notes=>renderCircle(view,notes),
      status:(value,pending)=>{if(circleView!==view)return;if(value==='unavailable')text($('wcCircleOwnerNote'),'Note unavailable.');view.canEdit=value!=='unavailable'&&!!pending&&!pending.has(uid);$('wcCircleOwnerEdit').disabled=!view.canEdit;text($('wcCircleStatus'),value==='checking'?'Checking notes…':value==='unavailable'?'Cannot verify note expiry. Refresh when connected.':friends.length?'':'Add mutual friends to see their notes.');}});
  }
  $('wcCircleOwnerEdit').addEventListener('click',event=>openEditor(circleView,event.currentTarget));
  $('wcCircleRefresh').addEventListener('click',()=>openCircle(circleView?.page||0));
  $('wcCirclePrevious').addEventListener('click',()=>openCircle((circleView?.page||0)-1));
  $('wcCircleNext').addEventListener('click',()=>openCircle((circleView?.page||0)+1));
  new MutationObserver(()=>circle.hidden?closeCircle():openCircle()).observe(circle,{attributes:true,attributeFilter:['hidden']});
  function closeOwn(){
    const previous=ownView;ownView=null;previous?.removeFallback();previous?.session?.stop();pulse($('wcCircleProfileNoteText'),null);
    if(editorView?.view===previous)closeEditor();
  }
  function openOwn(){
    closeOwn();const api=gateway(),uid=api?.viewer();
    if(profileOverlay.hidden||!ownerReady(uid))return;
    const view=ownView={uid,note:null,session:null,canEdit:false};
    const button=$('wcCircleProfileEdit');button.disabled=true;text(button,'Checking note…');
    removalFallback(view,button);
    view.session=session({api,uid,authors:[uid],active:()=>ownView===view&&!profileOverlay.hidden&&ownerReady(uid),
      change:notes=>{if(ownView!==view)return;updateOwn(view,notes.get(uid));pulse($('wcCircleProfileNoteText'),view.note);if(view.canEdit)text(button,view.note?'Edit or remove note':'Write a note');},status:(value,pending)=>{if(ownView!==view)return;view.canEdit=value!=='unavailable'&&!!pending&&!pending.has(uid);button.disabled=!view.canEdit;text(button,view.canEdit?(view.note?'Edit or remove note':'Write a note'):value==='unavailable'?'Note unavailable':'Checking note…');}});
  }
  $('wcCircleProfileEdit').addEventListener('click',event=>openEditor(ownView,event.currentTarget));
  new MutationObserver(()=>profileOverlay.hidden?closeOwn():openOwn()).observe(profileOverlay,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('wc:reader-profile-links',()=>{
    const view=circleView;
    if(view&&!circle.hidden&&ownerReady(view.uid)&&view.signature!==JSON.stringify(gateway().friends(view.uid)))openCircle(view.page);
  });
  function reset(){closeCircle();closeOwn();closeEditor();if(!circle.hidden)$('wcReadingCircleBack').click();}
  window.addEventListener('wc229-avatar-clear',reset);
  window.addEventListener('wheelchild:account-hydrated',()=>{if(!circle.hidden&&!circleView)openCircle();if(!profileOverlay.hidden&&!ownView)openOwn();});
  document.addEventListener('DOMContentLoaded',()=>{
  const social=$('wcSocialOverlay');
  let resumePage=0;
  new MutationObserver(()=>{
    if(circle.hidden)return;
    if(!social.hidden){resumePage=circleView?.page||0;closeCircle();}
    else openCircle(resumePage);
  }).observe(social,{attributes:true,attributeFilter:['hidden']});
  },{once:true});
  function mountVisitor(uid,author,avatarNode,allowed){
    const api=gateway();if(!api||!ownerReady(uid)||!allowed()||!api.allowed(uid,author)||!avatarNode.parentElement)return ()=>{};
    const wrapper=element('div');wrapper.className='wc-circle-visitor-identity';
    const bubble=element('p');bubble.className='wc-circle-bubble';bubble.hidden=true;
    avatarNode.before(wrapper);wrapper.append(avatarNode,bubble);
    let closed=false;
    const view=session({api,uid,authors:[author],active:()=>!closed&&wrapper.isConnected&&allowed()&&ownerReady(uid),
      change:notes=>pulse(bubble,notes.get(author)),status:()=>{}});
    return ()=>{if(closed)return;closed=true;view.stop();if(wrapper.isConnected){wrapper.before(avatarNode);wrapper.remove();}};
  }
  window.WheelChildCircle={connect,mountVisitor};
})();
