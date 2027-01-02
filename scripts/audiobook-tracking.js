(function (root) {
  'use strict';
  const maxMinutes = 60000;
  const wholeMinutes = value => Number.isInteger(value) && value >= 0 && value <= maxMinutes;
  const empty = {format:'print', minutes:0, duration:null, paused:false, revision:0};

  function next(previous, changes) {
    const current = previous || empty;
    const {format, minutes, duration, paused} = {...current, ...changes};
    if (!['print','audio'].includes(format) || !wholeMinutes(minutes) ||
        (duration !== null && (!wholeMinutes(duration) || duration === 0 || minutes > duration)) ||
        typeof paused !== 'boolean' || (format === 'print' && paused)) {
      throw Error('Enter a valid listening position and a duration at or beyond it.');
    }
    return {format, minutes, duration, paused, revision:current.revision + 1};
  }

  const percent = record => record.duration === null ? null : 100 * record.minutes / record.duration;
  const units = minutes => [Math.floor(minutes / 60) + 'h', minutes % 60 + 'm'].join(' ');
  const position = record => units(record.minutes) +
    (record.duration === null ? ' listened · Duration unknown' : ' / ' + units(record.duration) + ' listened');

  // A duration correction can change display percentage. Consume the new floor
  // without paying it. Edition and origin remain fixed for server pacing.
  function advanceMeter(previous, value, {finish, printFloor=0, eligible=true, timestamp, bonus}) {
    const old=previous?.meter;
    if(old?.done) throw Error('This listen is already complete.');
    if(!value.duration) {
      if(old || finish) throw Error('Keep a duration for this listen.');
      return null;
    }
    const length=old?.length ?? value.duration;
    const origin=old?.origin ?? value.minutes;
    const clock=old?.clock ?? timestamp();
    const active=value.format==='audio' && !value.paused && !value.archived;
    const moving=active && previous?.format==='audio' && !previous.paused && !previous.archived &&
      previous.duration===value.duration && !!old;
    if(finish && !(moving && value.minutes===value.duration && previous.minutes===value.minutes))
      throw Error('Save the end position before confirming completion.');
    const floor=Math.max(old?.marks||0,printFloor);
    const marks=Math.max(floor,Math.floor(4*value.minutes/value.duration));
    const paid=moving && eligible && origin*4<=length*3
      ? (marks-floor)*25+(finish?bonus:0) : 0;
    return {length,origin,clock,marks,paid,done:finish?timestamp():null};
  }

  function lengthReward(minutes) {
    return {xp:minutes<180?25:minutes<360?75:minutes<720?150:minutes<1080?200:minutes<1440?250:300,
      units:minutes<=450?1:minutes<1080?2:minutes<1440?3:4};
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  function progressMeter(label,value) {
    const bar=element('div'),fill=element('div');
    bar.className='bar wc-audio-progress';fill.className='fill';
    bar.setAttribute('role','progressbar');
    bar.setAttribute('aria-label',label);
    bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');
    bar.setAttribute('aria-valuenow',String(value));
    fill.style.width=value+'%';bar.append(fill);
    return bar;
  }
  // The player reports wall-clock time. Round remaining time up, so a
  // fractional minute cannot advance a checkpoint or turn into a finish.
  function fromRemaining(duration,left,hundredths) {
    if(!wholeMinutes(duration)||!duration||!Number.isSafeInteger(left)||left<1||
       !Number.isSafeInteger(hundredths)||hundredths<50||hundredths>300)
      throw Error('Enter time left above zero and a valid playback speed.');
    const remaining=Math.ceil(left*hundredths/100);
    if(remaining>duration)throw Error('Time left at that speed exceeds the original duration.');
    return duration-remaining;
  }

  function edit({title, record, current, save, standalone=false, parent, reference}) {
    if (parent ? !parent.open : document.querySelector('dialog[open]')) return null;
    const previous = record || empty;
    const dialog = element('dialog');
    dialog.className = 'wc178-dialog wc-audio-reading-dialog';
    dialog.setAttribute('aria-label', 'Audiobook tracking');
    const heading = element('h2', 'Audiobook tracking');
    const form = element('form');
    const switching=!standalone && previous.format!=='audio';
    const initial=!!parent || !record || switching || !previous.duration;
    const shared=!previous.duration && wholeMinutes(reference) && reference>0;
    form.append(element('strong',title),element('p',switching ?
      'Your pages and earned rewards stay saved. Switching formats earns no XP.' :
      initial ? 'Starting positions earn no XP.' : 'Duration corrections earn no XP. Finish separately after saving the end.'));
    function timeFields(text,value,maxHours=1000) {
      const group=element('fieldset'),legend=element('legend',text);
      group.append(legend);
      const inputs=['Hours','Minutes'].map((unit,index)=>{
        const label=element('label',unit), input=element('input');
        input.type='number';input.inputMode='numeric';input.min='0';
        input.max=String(index?59:maxHours);input.step='1';
        input.value=value==null?'':String(index?value%60:Math.floor(value/60));
        label.append(input);group.append(label);
        return input;
      });
      form.append(group);
      return {group,inputs,read(){
        if(inputs.some(i=>!i.validity.valid || (i.value && !/^\d+$/.test(i.value))))
          throw Error('Enter whole hours and use 0 to 59 for minutes.');
        if(inputs.every(i=>!i.value))return null;
        return Number(inputs[0].value)*60+Number(inputs[1].value);
      }};
    }
    const method=element('select'),choice=element('label','Enter your position as');
    method.add(new Option('Time listened at 1×','elapsed'));
    method.add(new Option('Time left at playback speed','left'));
    choice.append(method);form.append(choice);
    const elapsed=timeFields('Listened position at 1×',previous.minutes);
    const left=timeFields('Time left on player',null,2000);
    const speed=element('select'),rate=element('label','Playback speed');
    for(let n=50;n<=300;n+=5)
      speed.add(new Option(n/100+'×',String(n),false,n===100));
    rate.append(speed);
    const tip=element('small','Use the speed shown beside time left. This only converts time, never multiplies XP. The 3× reward pace limit still applies.');
    form.append(rate,tip);
    const duration=timeFields('Original duration at 1× (required)',shared?reference:previous.duration);
    form.append(element('small',(shared?'Check the shared duration against your edition. ':'')+
      'Use the original length to calculate progress and check completion and XP.'));
    const preview=element('p'), error=element('p'), actions=element('div');
    preview.className='wc-listening-preview';preview.setAttribute('role','status');
    error.setAttribute('role','alert');
    const submit=element('button',parent?'Confirm starting position':switching?'Switch to audiobook':'Save listening progress');
    const cancel=element('button','Cancel');
    cancel.type='button';cancel.onclick=()=>dialog.close();
    actions.className='wc-audio-actions';actions.append(submit,cancel);
    form.append(preview,error,actions);
    function values(){
      const total=duration.read();
      if(!total || !wholeMinutes(total))throw Error('Enter the full duration at 1×, up to 1,000 hours.');
      const remaining=method.value==='left';
      const input=(remaining?left:elapsed).read();
      if(input===null)throw Error('Enter your position in hours or minutes.');
      if(remaining && input===0)throw Error('At the end? Enter the full length under Time listened, then confirm completion separately.');
      const minutes=remaining?fromRemaining(total,input,Number(speed.value)):input;
      if(minutes>total)throw Error('Listened position exceeds the duration.');
      if(minutes===0 && previous.minutes>0 && remaining)
        throw Error('This returns you to the beginning. To save zero, enter it under Time listened.');
      return {format:'audio',minutes,duration:total};
    }
    function refresh(){
      const remaining=method.value==='left';
      elapsed.group.hidden=remaining;
      left.group.hidden=rate.hidden=tip.hidden=!remaining;
      elapsed.inputs.forEach(i=>i.disabled=remaining);
      left.inputs.forEach(i=>i.disabled=!remaining);
      error.textContent='';
      try{
        const v=values(),pct=v.minutes===v.duration?'100':Math.min(99.9,percent(v)).toFixed(1);
        preview.textContent=units(v.minutes)+' listened ('+pct+'%) · '+units(v.duration-v.minutes)+' left at 1×'+
          (remaining && left.read()*Number(speed.value)%100?' · Time left rounded up to a whole minute.':'')+
          (v.minutes===v.duration?' · Saving does not finish the book.':'')+
          (initial && !previous.meter && v.minutes*4>v.duration*3?' · Starting past 75% is tracking only, with no XP.':'');
        submit.disabled=false;
      }catch(e){preview.textContent=e.message;submit.disabled=true;}
    }
    form.addEventListener('input',refresh);form.addEventListener('change',refresh);refresh();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled||form.inert)return;
      try{
        if(!current())throw Error('This read has changed. Reopen it to edit your progress.');
        const v=values();
        next(record,v);
        if(v.minutes===0 && previous.minutes>0 && !root.confirm('Save your listened position as zero?'))return;
        form.inert=true;
        await save(v);
        dialog.close();
      }catch(failure){
        form.inert=false;
        error.textContent=failure.code==='permission-denied'?
          'Could not save. Check your position, listening time and access.':failure.message;
      }
    };
    dialog.oncancel=e=>{if(form.inert)e.preventDefault();};
    dialog.append(heading,form);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.showModal();
    return dialog;
  }

  // Validate before the existing title/start action can write anything.
  function setup(parent,title) {
    return new Promise(resolve=>{
      let result=null;
      const child=edit({parent,title,standalone:true,current:()=>parent.open,save:v=>{result=v;}});
      if(!child)return resolve(null);
      const abort=()=>child.close();
      parent.addEventListener('close',abort,{once:true});
      child.addEventListener('close',()=>{
        parent.removeEventListener('close',abort);
        resolve(parent.open?result:null);
      },{once:true});
    });
  }

  function watchServer(sdk, ref, receive, denied) {
    return sdk.onSnapshot(ref,{includeMetadataChanges:true},snapshot=>{
      if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites)receive(snapshot);
    },denied);
  }

  function soloStorage(sdk, uid, adventure, current) {
    const {db,doc,collection,runTransaction}=sdk;
    const path=['wcSoloAudio',uid,'adventures',adventure,'books'];
    const ref=id=>doc(db,...path,id);
    const conflict=()=>Error('This read changed. Review the latest position and try again.');
    return {
      watch:(id,receive,denied)=>watchServer(sdk,ref(id),snapshot=>receive(snapshot.data()),denied),
      list:(receive,denied)=>watchServer(sdk,collection(db,...path),
        snapshot=>receive(snapshot.docs.map(doc=>({id:doc.id,...doc.data()}))),denied),
      async save(id, revision, changes, metadata={}, title) {
        const store=root.wcWardrobeStore;
        const scope=store?.currentScope();
        if(store?.protectedSolo(scope)){
          if(scope.uid!==uid||scope.adventure!==adventure)throw conflict();
          const result=await store.soloAudio(scope,id,revision,changes,metadata,title,current);
          if(!result.legacy)return result;
        }
        if(changes.finish)throw Error('Completion requires an enrolled listening record.');
        return runTransaction(db,async tx=>{
          const snapshot=await tx.get(ref(id));
          const previous=snapshot.data();
          if(!current()||(previous?.revision||0)!==revision)throw conflict();
          const value=next(previous,changes);
          tx.set(ref(id),{...previous,...metadata,...value,
            peakMinutes:Math.max(previous?.peakMinutes||0,value.minutes),credited:0});
        });
      }
    };
  }

  function listeningStatus(record, eligible=true) {
    const m=record?.meter;
    if(m?.done)return 'Finished listening';
    if(!eligible || record?.rewardEligible===false || (m && m.origin*4>m.length*3))return 'Tracking only · No XP for this listen.';
    if(!m)return 'Add a duration to track milestones. Starting progress earns no XP.';
    return 'Eligible new quarters earn 25 XP each. Completion requires confirmation.';
  }

  function finishControl(record, save) {
    if(!record?.meter || record.meter.done || record.paused || record.minutes!==record.duration)return null;
    const button=element('button','Finish audiobook');
    button.type='button';
    button.className='small-btn';
    const status=element('p');
    status.setAttribute('role','status');
    const group=element('div');
    button.onclick=async()=>{
      button.disabled=true;
      try {
        if(await root.wc244Confirm('Confirm you finished listening? This finalizes your progress for this book.'))await save({finish:true});
      } catch(error) {
        status.textContent=error.code==='permission-denied'?'Completion could not be verified. Check your position and listening time before retrying.':error.message;
      } finally {button.disabled=false;}
    };
    group.append(button,status);
    return group;
  }

  function mountSolo(panel, read, refresh) {
    let key, dialog, stop, record, ready=false;
    const section = element('section');
    section.className = 'wc-audio-solo';
    const summary = panel.querySelector('.wc183-read-summary');
    summary.after(section);
    return function render() {
      const context = read();
      const id = context ? JSON.stringify(context.scope) : null;
      if(key!==id){
        dialog?.close();
        stop?.();
        key=id;
        record=null;
        ready=false;
        if(context)stop=context.storage.watch(context.book,saved=>{
          if(key!==id)return;
          record=saved;
          ready=true;
          render();
        },()=>{
          if(key!==id)return;
          ready=false;
          render();
        });
      }
      const audio = record?.format === 'audio'&&ready;
      panel.toggleAttribute('data-wc-solo-audio', audio);
      section.hidden = !key||!ready;
      section.replaceChildren();
      if(!key||!ready)return;
      const current = () => {
        const now = read();
        return now && id === JSON.stringify(now.scope);
      };
      const previous=record;
      const save=async changes=>{
        if(!current())throw Error('This read has changed. Open it again to edit your listening progress.');
        if(!previous)await context.link();
        if(!current())throw Error('This read changed before listening progress was saved.');
        await context.storage.save(context.book,previous?.revision||0,changes,{},context.title);
        refresh();
      };
      const action = (label, run) => {
        const button = element('button', label);
        button.type = 'button';
        button.className = 'small-btn';
        button.onclick = async () => {
          try { await run(); }
          catch (error) { message.textContent = error.message; }
        };
        section.append(button);
      };
      const message = element('p');
      message.setAttribute('role','status');
      if (audio) {
        const progress = percent(record);
        section.append(element('strong','Your progress'), element('p',
          (progress === null ? '' : progress.toFixed(1) + '% · ') + position(record)));
        if (progress !== null) {
          section.append(progressMeter('Your listening progress',progress));
        }
        section.append(element('p',listeningStatus(record,!!record.walletKey)));
        if(record.meter?.done)return;
        const finish=finishControl(record,save);
        if(finish)section.append(finish);
        if(record.paused){
          action('Resume listening',()=>save({paused:false}));
          section.append(message);
          return;
        }
        action('DNF my listen',async()=>{
          if(await root.wc244Confirm('Stop listening? Your position and earned rewards stay saved.'))await save({paused:true});
        });
        action('Edit listening progress', () => { dialog = edit({title:context.title, record:previous, current, save}); });
        action('Switch to pages or percentage', async () => {
          if (await root.wc244Confirm('Return to your previously saved pages or percentage? Listening progress stays saved to your account.'))
            await save({format:'print', paused:false});
        });
      } else {
        action('Track as audiobook', () => { dialog = edit({title:context.title, record:previous, current, save}); });
      }
      section.append(message);
    };
  }

  async function standaloneId(title,author) {
    const key=JSON.stringify([title,author].map(value=>value.normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ')));
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));
    return 'listen-'+Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
  }

  function titleDialog(current, save) {
    if(document.querySelector('dialog[open]'))return null;
    const dialog=element('dialog');
    dialog.className='wc178-dialog wc-audio-reading-dialog';
    dialog.setAttribute('aria-label','Add audiobook');
    const form=element('form');
    form.append(element('h2','Add audiobook'));
    function field(label, max) {
      const container=element('label',label);
      const input=element('input');
      input.maxLength=max;
      container.append(input);
      form.append(container);
      return input;
    }
    const title=field('Book title',120), author=field('Author (optional)',120);
    title.required=true;
    const solo=document.body.dataset.wcSolo==='true';
    const choice=window.wcEditions?.picker({anchor:author.parentElement,title,author,buddy:!solo,valid:()=>current()&&dialog.open});
    const message=element('p');
    message.setAttribute('role','status');
    const submit=element('button','Add audiobook');
    const cancel=element('button','Cancel');
    cancel.type='button';
    cancel.onclick=()=>dialog.close();
    const actions=element('div');
    actions.className='wc-audio-actions';
    actions.append(submit,cancel);
    form.append(message,actions);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled||!current())return;
      if(!title.value.trim()){message.textContent='Enter a book title.';return;}
      submit.disabled=true;
      try{
        const name=title.value.trim(), writer=author.value.trim();
        const id=await standaloneId(name,writer);
        const values=await setup(dialog,name);
        if(!values||!current()){submit.disabled=false;return;}
        await save(id,name,writer,values);
        if(solo&&current())window.wcEditions?.save(choice?.value(),{title:name,author:writer});
        dialog.close();
      }catch(error){message.textContent=error.message;submit.disabled=false;}
    };
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.showModal();
    return dialog;
  }

  function mountShelf(container, storage, {canManage, viewer, readerName, catalog, choose, conflicts}) {
    const section=element('section');
    section.className='wc-audio-catalog';
    section.hidden=true;
    container.append(section);
    let books=[], preferred, selected, waiting=true, closed=false, dialog, stopReaders, readers=[];
    function draw() {
      if(closed)return;
      section.hidden=waiting;
      section.replaceChildren();
      if(waiting)return;
      const heading=element('h3','Audiobooks');
      const select=element('select');
      select.setAttribute('aria-label','Select audiobook');
      const active=books.filter(book=>!book.archived&&!book.meter?.done);
      const book=active.find(book=>book.id===preferred)||(catalog?null:active[0]);
      if(selected!==book?.id){
        dialog?.close();
        stopReaders?.();
        selected=book?.id;
        readers=[];
        if(selected&&storage.readers){
          const watched=selected;
          stopReaders=storage.readers(watched,entries=>{
            if(closed||selected!==watched)return;
            readers=entries;
            draw();
          },()=>{readers=[];draw();});
        }
      }
      const status=element('p');
      status.setAttribute('role','status');
      const valid=()=>!closed&&selected===book?.id;
      function action(label,run) {
        const control=element('button',label);
        control.type='button';
        control.className='small-btn';
        control.onclick=async()=>{
          try{await run();}
          catch(error){status.textContent=error.message;}
        };
        return control;
      }
      if(!catalog)section.append(heading);
      if(canManage())section.append(action('Add audiobook',()=>{
        dialog=titleDialog(()=>!closed&&canManage(),async(id,title,author,values)=>{
          if(conflicts?.(title))throw Error('Use the existing book and choose Track as audiobook to keep its progress.');
          if(books.some(entry=>entry.id===id)){
            throw Error('This audiobook is already saved. Choose it here or restore it from Archived audiobooks.');
          }
          await storage.add(id,title,author,values);
          if(storage.readers && !closed){
            // Shared title creation cannot carry a duration under the current rules.
            // Use the same independent first-position transaction as Begin listening.
            try{await storage.progress(id,0,values);}
            catch{if(!closed)root.alert('The book is on the shelf. Check your position and choose Begin listening if it was not saved.');}
          }
          preferred=id;choose?.(id);draw();
        });
      }));
      if(book){
        for(const item of active)select.add(new Option(item.title,item.id));
        select.value=book.id;
        select.onchange=()=>{preferred=select.value;draw();};
        if(!catalog)section.append(select);
        section.append(element('strong',book.title));
        if(book.author)section.append(element('small',book.author));
        const own=storage.readers?readers.find(entry=>entry.uid===viewer):book;
        function showProgress(label,entry){
          if(!entry)return;
          const progress=percent(entry);
          const block=element('div');
          const labelText=entry.meter?.done?label+' · Finished':entry.paused?label+' · DNF':label;
          block.append(element('strong',labelText),element('p',
            (progress===null?'':progress.toFixed(1)+'% · ')+position(entry)));
          if(progress!==null){
            block.append(progressMeter(labelText,progress));
          }
          section.append(block);
        }
        showProgress('Your listening progress',own);
        for(const entry of readers.filter(item=>item.uid!==viewer))
          showProgress(readerName(entry.uid)+' listening progress',entry);
        const save=changes=>{
          if(!valid())throw Error('Choose this audiobook again to edit listening progress.');
          return storage.progress(book.id,own?.revision||0,changes);
        };
        section.append(element('small',listeningStatus(own,!!storage.readers||!!own?.walletKey)));
        const finish=finishControl(own,save);
        if(finish)section.append(finish);
        if(!own?.paused&&!own?.meter?.done)section.append(action(own?'Edit audiobook position':'Begin listening',()=>{
          dialog=edit({title:book.title,record:own,current:valid,save,standalone:true,reference:book.reference});
        }));
        if(own&&!own.meter?.done)section.append(action(own.paused?'Resume audiobook':'DNF for me',async()=>{
          if(await root.wc244Confirm(own.paused?'Resume listening at your saved position?':
             'Mark this audiobook Did Not Finish? Your listening position stays saved.'))
            await save({paused:!own.paused});
        }));
        if(canManage())section.append(action('Archive audiobook',async()=>{
          if(await root.wc244Confirm('Archive this audiobook? Saved listening positions stay available.'))
            await storage.archive(book,true);
        }));
      }
      const archived=books.filter(book=>book.archived);
      if(archived.length){
        const details=element('details');
        details.append(element('summary','Archived audiobooks'));
        for(const item of archived){
          const row=element('div',item.title);
          if(canManage())row.append(action('Restore audiobook',async()=>{
            await storage.archive(item,false);
            preferred=item.id;choose?.(item.id);draw();
          }));
          details.append(row);
        }
        section.append(details);
      }
      const finished=books.filter(item=>item.meter?.done);
      if(finished.length){
        const details=element('details');
        details.append(element('summary','Finished audiobooks'));
        for(const item of finished)details.append(element('p',item.title+' · '+item.meter.done.toDate().toLocaleDateString()+' · '+position(item)));
        section.append(details);
      }
      section.append(status);
    }
    const stop=storage.list(entries=>{if(closed)return;books=entries;waiting=false;catalog?.(entries,true);draw();},
      ()=>{waiting=true;books=[];catalog?.([],false);draw();});
    return {
      select(id){if(preferred!==id){preferred=id;draw();}},
      refresh:draw,
      close(){closed=true;stop();stopReaders?.();dialog?.close();section.remove();}
    };
  }

  // One authoritative listener drives the unified picker and the account's
  // completion projection. Mixed-format sidecars never become duplicate
  // standalone catalogue rows.
  function soloCatalog(storage,allRecords) {
    return {
      list:(receive,denied)=>storage.list(entries=>{
        allRecords?.(entries,true);
        receive(entries.filter(book=>book.id.startsWith('listen-')&&book.title));
      },error=>{allRecords?.([],false);denied(error);}),
      add:(id,title,author,values)=>storage.save(id,0,values||{format:'audio'},{title,author,archived:false}),
      progress:(id,revision,changes)=>storage.save(id,revision,{format:'audio',...changes}),
      archive:(book,archived)=>storage.save(book.id,book.revision,{}, {archived})
    };
  }

  function soloCompletion(record) {
    const meter=record?.meter;
    if(!meter?.done||!record.walletKey||!record.creature)return null;
    const title=record.title||record.printTitle;
    if(!title)return null;
    const standalone=record.id.startsWith('listen-');
    const pages=standalone?null:record.printPages;
    const length=standalone?lengthReward(meter.length):pages?
      {units:pages<=250?1:pages<600?2:pages<800?3:4}:null;
    return {id:record.id, title, author:record.author||'', pages:pages||null,
      date:meter.done.toDate().toLocaleDateString(), minutes:record.minutes, duration:record.duration,
      creature:record.creature, earned:meter.paid>0, units:meter.paid>0?(length?.units??null):0};
  }
  const api = {setup, fromRemaining, soloCompletion, standaloneId, finishControl, listeningStatus, advanceMeter, lengthReward, next, percent, position, edit, mountSolo, soloStorage, watchServer, soloCatalog, mountShelf};
  if (typeof module === 'object') module.exports = api;
  else root.WheelChildAudiobooks = api;
}(typeof window === 'object' ? window : globalThis));
