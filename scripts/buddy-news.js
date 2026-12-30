(() => {
  const pageSize=12;
  const denied=error=>error?.code==='permission-denied';
  function connect({db,doc,collection,getDocFromServer,getDocsFromServer,query,orderBy,limit,startAfter,
    setDoc,serverTimestamp,uid}) {
    let gate;
    const config=doc(db,'wcBuddyNewsConfig','availability');
    const events=group=>collection(db,'wcGroups',group,'buddyNews');
    const ref=(group,id)=>doc(events(group),id);
    function available(reader,force=false) {
      if(!reader||reader!==uid())return Promise.resolve(false);
      if(force||gate?.reader!==reader){
        const request={reader};
        gate=request;
        request.result=getDocFromServer(config).then(snapshot=>{
          const value=snapshot.data();
          return gate===request&&reader===uid()&&value?.enabled===true
            &&Number.isFinite(value.startsAt?.toMillis())&&value.startsAt.toMillis()<=Date.now();
        }).then(enabled=>request.enabled=enabled).catch(()=>false);
      }
      return gate.result;
    }
    function join(tx,group,actor) {
      tx.set(ref(group,'join-'+actor),{kind:'joined',actor,at:serverTimestamp()});
    }
    function progress(tx,group,actor,book,revision,from,to,finished,title,xp,listening=false) {
      if(to<=from&&!finished)return;
      tx.set(ref(group,(listening?'listen-':'read-')+book+'_'+actor+'_'+revision),
        {kind:listening?'listening':'reading',actor,book,revision,from,to,finished,title,xp,at:serverTimestamp()});
    }
    function care(tx,group,creature,actor,action,stamp) {
      tx.set(ref(group,'care-'+creature+'~'+actor+'~'+action+'~'+stamp),
        {kind:'care',actor,creature,action,stamp,at:serverTimestamp()});
    }
    async function cosmetic(group,actor,product) {
      if(!await available(actor)||actor!==uid())return;
      const receipt=await getDocFromServer(doc(db,'wcWardrobeReceipts','g~'+group+'~'+product));
      if(actor!==uid()||receipt.data()?.actor!==actor)return;
      try{
        await setDoc(ref(group,'cosmetic-'+product),{kind:'cosmetic',actor,product,at:receipt.data().at});
      }catch(error){
        // Duplicate receipts and revoked access must never affect the purchase.
        if(!denied(error))throw error;
      }
    }
    async function page(group,reader,cursor){
      if(!await available(reader)||reader!==uid())return null;
      const recent=query(events(group),orderBy('at','desc'),...(cursor?[startAfter(cursor)]:[]),limit(pageSize));
      const result=await getDocsFromServer(recent);
      if(reader!==uid())return null;
      if(result.metadata.fromCache||result.metadata.hasPendingWrites)throw Error();
      return {rows:result.docs.map(item=>({...item.data(),id:item.id})),
        cursor:result.docs.at(-1),more:result.size===pageSize};
    }
    async function points(group,reader,book,members){
      if(reader!==uid()||!members.includes(reader)||members.length>5)throw Error();
      const load=async (type,id)=>{
        const snap=await getDocFromServer(doc(db,'wcGroups',group,type,id));
        if(reader!==uid()||snap.metadata.hasPendingWrites||snap.metadata.fromCache)throw Error();
        return snap.data();
      };
      const source=await load('readingBooks',book.id);
      if(!source?.startedAt||source.removedAt||source.archivedAt||source.pages!==book.pages||source.title!==book.title)throw Error();
      const rows=await Promise.all(members.map(id=>load('readingProgress',book.id+'_'+id)));
      return rows.map((row,i)=>evidence(source,book.id,members[i],row));
    }
    return {points,enabled:actor=>gate?.reader===actor&&gate.enabled===true&&actor===uid(),available,join,progress,care,cosmetic,page,clear:()=>{gate=undefined;}};
  }
  const element=(tag,text)=>{
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    return node;
  };
  const control=(text,handler)=>{
    const button=element('button',text);
    button.type='button';
    button.dataset.wcBuddyNewsControl='';
    button.onclick=handler;
    return button;
  };
  function mount({store,panel,context,name}) {
    if(!panel)return null;
    const shell=panel.closest('#gameShell');
    const status=element('p');
    status.className='muted';
    status.setAttribute('role','status');
    const list=element('ol');
    list.className='wc-buddy-news-list';
    const refresh=control('Refresh activity',()=>reset(true));
    const older=control('Load older activity',()=>take(current));
    const buttons=element('div');
    buttons.className='wc-buddy-news-controls';
    buttons.append(refresh,older);
    panel.append(status,list,buttons);
    panel.hidden=true;
    let current;
    const time=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'numeric'});
    const shown=()=>context();
    const same=active=>{
      const selected=shown();
      return active&&selected&&active.uid===selected.uid&&active.group.id===selected.group.id
        &&active.group.hostId===selected.group.hostId&&active.members===selected.group.memberIds.join(',');
    };
    const open=()=>!shell.hidden&&!panel.closest('[data-panel]').hidden;
    function describe(row,actor){
      if(row.kind==='joined')return actor+' joined the Buddy Read';
      if(row.kind==='cosmetic')return actor+' unlocked a shared cosmetic for the group';
      if(row.kind==='care'){
        const verbs={pet:'petted',play:'played with',feed:'fed'};
        if(!Object.hasOwn(verbs,row.action))return '';
        return actor+' '+verbs[row.action]+' the shared companion';
      }
      if(row.kind==='reading'||row.kind==='listening'){

        const steps=Array.from({length:Math.max(0,Math.min(row.to,4)-Math.max(row.from,0))},
          (_,index)=>(Math.max(row.from,0)+index+1)*25+'%');
        const action=steps.length?'reached '+new Intl.ListFormat('en').format(steps)+(row.finished?' and finished':' in'):'finished';
        const credit=row.xp?' +'+row.xp+' shared XP'+(row.finished?(steps.length?' including completion.':' for completion.'):'.'):' No XP awarded.';
        return actor+' '+action+' “'+row.title+'”.'+credit;
      }
      return '';
    }
    async function take(active){
      if(current!==active||active.busy||!same(active)||!open())return;
      active.busy=true;
      refresh.disabled=true;
      older.disabled=true;
      status.textContent='Loading activity…';
      try{
        const page=await store.page(active.group.id,active.uid,active.cursor);
        if(current!==active||!same(active)||!open())return;
        if(!page){panel.hidden=true;return;}
        const missing=new Set(page.rows.map(row=>row.actor).filter(actor=>
          active.group.memberIds.includes(actor)&&!active.names.has(actor)));
        await Promise.all([...missing].map(async actor=>{
          active.names.set(actor,actor===active.uid?'You':await name(actor).catch(()=>null));
        }));
        if(current!==active||!same(active)||!open())return;
        for(const row of page.rows){
          if(active.ids.has(row.id))continue;
          active.ids.add(row.id);
          const message=describe(row,active.names.get(row.actor)||'A reader');
          if(!message||typeof row.at?.toDate!=='function')continue;
          const item=element('li');
          const title=element('span',message);
          const date=row.at.toDate();
          const stamp=element('time',time.format(date));
          stamp.dateTime=date.toISOString();
          item.append(title,stamp);
          list.append(item);
        }
        active.cursor=page.cursor||active.cursor;
        older.hidden=!page.more;
        status.textContent=list.children.length?'':'No recent Buddy Read activity.';
      }catch{
        if(current!==active||!same(active)||!open())return;
        list.replaceChildren();
        active.ids.clear();
        active.cursor=undefined;
        older.hidden=true;
        status.textContent='Activity is unavailable. Refresh to try again.';
      }finally{
        if(current===active){active.busy=false;refresh.disabled=false;older.disabled=false;}
      }
    }
    async function reset(force=false){
      const selected=shown();
      if(!selected||!open()){clear();return;}
      const active=current={...selected,members:selected.group.memberIds.join(','),ids:new Set(),names:new Map()};
      list.replaceChildren();
      older.hidden=true;
      const enabled=await store.available(active.uid,force);
      if(current!==active||!same(active)||!open())return;
      if(!enabled){panel.hidden=true;return;}
      panel.hidden=false;
      await take(active);
    }
    function clear(){
      current=null;
      list.replaceChildren();
      panel.hidden=true;
    }
    window.addEventListener('offline',clear);
    window.addEventListener('online',()=>{store.clear();sync();});
    function sync(){
      if(!navigator.onLine||!open()||!shown()){clear();return;}
      if(!same(current))reset();
    }
    const observer=new MutationObserver(sync);
    observer.observe(panel.closest('[data-panel]'),{attributes:true,attributeFilter:['hidden']});
    return {sync,clear};
  }
  // A peak is not a payment receipt. Never extrapolate a legacy XP or Pages payout.
  function evidence(source,id,uid,row){
    if(!row)return 'No saved checkpoint.';
    const {start,peak}=row, pages=source.pages;
    if(row.uid!==uid||row.book!==id||!Number.isSafeInteger(pages)||pages<=0||
       !Number.isSafeInteger(start)||!Number.isSafeInteger(peak)||start<0||peak<start||peak>pages*1000)
      return 'Starting checkpoint unavailable. Award unverified.';
    const skipped=[],crossed=[];
    for(const step of [25,50,75,100]){
      const threshold=pages*step*10;
      if(start>=threshold)skipped.push(step+'%');
      else if(peak>=threshold)crossed.push(step+'%');
    }
    return [row.dnf?'DNF.':'',skipped.length?'Started at or above '+skipped.join(', ')+'.':'',
      crossed.length?'Crossed '+crossed.join(', ')+' after starting.':'No new milestones reached.',
      source.rewardEligible===true&&start<=pages*750?'':'Ineligible for reading XP.'].filter(Boolean).join(' ');
  }
  function checkpoints({groupId,viewer,book,memberIds,readerName,current}){
    const box=element('div'),output=element('div');
    output.setAttribute('role','status');
    const check=control('Check milestones',async()=>{
      if(!current()||!box.isConnected)return;
      check.disabled=true;
      output.textContent='Checking saved checkpoints…';
      try{
        const rows=await window.wcBuddyNewsStore.points(groupId,viewer,book,memberIds);
        if(!current()||!box.isConnected){output.replaceChildren();return;}
        output.replaceChildren(...rows.map((text,i)=>element('p',(memberIds[i]===viewer?'You':readerName(memberIds[i]))+' · '+text)),
          element('small','This check shows page and percentage checkpoints only. See Home → News Feed for recorded XP, including listening. Older payouts cannot be verified here.'));
      }catch{output.textContent='Cannot verify checkpoints. Check your connection and try again.';}
      finally{check.disabled=false;}
    });
    box.append(check,output);
    return box;
  }
  window.WheelChildBuddyNews={connect,mount,checkpoints,evidence};
})();
