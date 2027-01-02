// One explicit lookup session. No provider request on page load or typing.
import {createOpenLibraryCatalog,mountOpenLibraryCover} from './open-library-catalog.mjs?v=73806a8ba1f0';
const catalog=createOpenLibraryCatalog(),by=id=>document.getElementById(id);
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const button=(label,fn)=>Object.assign(node('button',label),{type:'button',className:'small-btn',onclick:fn});
const same=(a,b)=>a.trim().normalize('NFKC').toLowerCase()===b.trim().normalize('NFKC').toLowerCase();
const account=()=>window.wcFirebase?.auth.currentUser?.uid;
const live=uid=>!!uid&&uid===account()&&window.wcWardrobeAccountReady(uid)&&document.body.dataset.wcScreen==='game';
function preview(box,row,images){
 box.replaceChildren();
 if(images&&row.coverRef){
  const art=node('div');art.className='edition-art';box.append(art);
  mountOpenLibraryCover(art,row.coverRef,'M','No cover');
 }
 box.append(node('span',[row.title,row.author,row.edition,row.pages?row.pages+' pages':'Page count unavailable'].filter(Boolean).join(' · ')));
}
function picker({anchor,title,author,pages,buddy=false,locked=false,valid,choose,coverOnly=false}){
 const block=node('section'),summary=node('div');
 block.className='edition-controls';summary.className='edition-summary';summary.setAttribute('role','status');
 const read=()=>({title:title.value.trim(),author:author.value.trim()});
 let selection=null;
 const clear=()=>{selection=null;summary.replaceChildren();};
 const controller=new AbortController();
 for(const field of [title,author])field.addEventListener?.('input',clear,{signal:controller.signal});
 function accept(row,images){
  if(!locked){title.value=row.title;author.value=row.author;for(const f of [title,author])f.dispatchEvent(new Event('input',{bubbles:true}));}
  if(pages&&!coverOnly){
   pages.value=row.pages??'';
   pages.dispatchEvent(new Event('input',{bubbles:true}));
  }
  selection={...row,...read(),displayAuthor:row.author};
  preview(summary,row,images);
  if(buddy&&images&&row.coverRef){
   const note=node('small','Cover preview only · This cover won’t be saved to your group.');
   note.className='edition-check';summary.append(note);
  }
  if(pages&&!coverOnly){
   const hint=node('small',row.pages?'Suggested by Open Library · check against your copy':'No page count supplied. Check your copy.');
   hint.className='edition-check';
   summary.append(hint);
  }
  choose?.(selection);
 }
 const trigger=button('Find edition',async()=>{
  const uid=account(),initial=read(),adventure=window.wc179.active(),source=trigger.closest('dialog');
  if(!live(uid)||!valid())return;
  if(initial.title.length<2){summary.textContent='Type a title first, or enter details manually.';title.focus?.();return;}
  const dialog=node('dialog'),session=catalog.createSession(),results=node('div'),status=node('p');
  dialog.className='edition-picker';dialog.setAttribute('aria-label','Choose an edition');
  status.setAttribute('role','status');
  const ok=()=>dialog.open&&live(uid)&&valid()&&adventure===window.wc179.active()&&trigger.isConnected&&(!source||source.open)&&initial.title===read().title&&initial.author===read().author;
  const close=()=>{session.reset();dialog.close();dialog.remove();source?.removeEventListener('close',close);};
  source?.addEventListener('close',close,{once:true});dialog.oncancel=close;
  let detail;
  const go=button('Search Open Library',async()=>{
   detail?.remove();results.hidden=false;
   if(!ok())return close();
   go.disabled=true;results.replaceChildren();status.textContent='Looking up editions…';
   try{
    const gate=await window.wcBookCatalogStore.available(uid,true);
    if(!ok())return close();
    if(!gate.enabled)throw Error();
    const works=await session.search(initial);
    if(!ok())return close();
    for(const work of works.filter(w=>session.canChooseEditions(w)))results.append(button([work.title,work.author,work.detail].filter(Boolean).join(' · '),async()=>{
     results.replaceChildren();go.disabled=true;status.textContent='Loading editions…';
     try{
      const rows=await session.editions(work);
      if(!ok())return close();
      status.textContent=rows.length?'Choose the exact edition.':'No edition found. You can enter details manually.';
      for(const r of rows)results.append(button([r.title,r.detail].join(' · '),()=>{
       if(!ok())return close();
       const row=session.editionDraft(r);
       const picked=gate.covers?row:{...row,coverRef:null};
       detail=node('div');detail.className='edition-summary';preview(detail,picked,gate.covers);
       const back=button('Back to editions',()=>{detail.remove();results.hidden=false;status.textContent='Choose the exact edition.';});
       results.hidden=true;results.after(detail);detail.append(back);
       if(locked&&(!same(initial.title,row.title)||(initial.author&&!same(initial.author,row.author)))){
        status.textContent='This does not match the saved book. Choose another edition.';return;
       }
       if((!locked&&(row.title.length>title.maxLength||row.author.length>author.maxLength))||row.author.length>120){
        status.textContent='These details are too long. Enter them manually.';return;
       }
       if(coverOnly&&!picked.coverRef){status.textContent='No cover available. Your current book is unchanged.';return;}
       status.textContent=coverOnly?'Only your private cover will change.':(row.pages?'Review the suggested pages before saving.':'Enter your edition’s page count manually.')+
         (pages?.value?' This replaces the draft page total.':'')+(locked?' The saved title and author stay unchanged.':'');
       detail.append(button(coverOnly?'Save private cover':'Use this edition',()=>{
        if(!ok())return close();
        close();accept(picked,gate.covers);
       }));
      }));
     }catch{if(ok())status.textContent='Editions unavailable. Enter details manually.';}
     finally{go.disabled=false;}
    }));
    status.textContent=results.childElementCount?'Choose the matching work.':'No matching work. You can enter details manually.';
   }catch{if(ok())status.textContent='Lookup unavailable. Enter details manually.';}
   finally{go.disabled=false;}
  });
  dialog.append(node('h3','Choose an edition'),button('Cancel',close),node('p',[initial.title,initial.author].filter(Boolean).join(' · ')),
   node('p','Search sends this title and author to Open Library. '+(buddy?'Cover preview only. This cover won’t be saved to your group.':'A selected cover is private to your account.')),go,status,results);
  document.body.append(dialog);dialog.showModal();
 });
 block.append(trigger,summary);anchor.after(block);
 return {block,trigger,summary,clear,accept,dispose(){controller.abort();block.remove();},value:()=>selection&&selection.title===read().title&&selection.author===read().author?selection:null};
}
export function installEditions(){
 let main,entry,book,scope,shown='',gen=0;
 const title=by('title'),author=by('author'),total=by('total'),card=node('div');
 card.className='edition-art';card.hidden=true;by('wc183Title').before(card);
 const isSolo=()=>document.body.dataset.wcSolo==='true';
 const current=()=>isSolo()&&live(account())&&scope===window.wc179.active();
 const show=async data=>{
  const uid=account(),key=JSON.stringify([uid,scope,data.title,data.author]);
  if(key===shown)return;
  const request=++gen;shown=key;card.hidden=true;card.replaceChildren();
  if(!data.title||!current()||by('wc183Title').closest('[data-panel]').hidden){shown='';return;}
  try{
   const gate=await window.wcBookCatalogStore.available(uid);
   if(!gate.enabled||!gate.covers||request!==gen||!current())return;
   const ref=await window.wcBookCatalogStore.read(uid,data);
   if(ref&&request===gen&&current()&&live(uid)){mountOpenLibraryCover(card,ref,'M','▤');card.hidden=false;}
  }catch{if(request===gen)shown='';}
 };
 async function save(row,data){
  const uid=account(),adventure=scope;
  if(!row?.coverRef||!current()||row.title!==data.title||row.author!==data.author)return;
  try{
   await window.wcBookCatalogStore.save(uid,data,row.coverRef);
   if(current()&&live(uid)&&scope===adventure&&book?.title===data.title){shown='';show(book);}
  }catch{if(current()&&scope===adventure&&live(uid))by('readingNotice').textContent='Cover not saved. You can retry in Profile.';}
 }
 function sync(data,adding){
  const next=window.wc179.active();
  if(scope!==next||!isSolo()){entry?.block.remove();entry=null;main?.dispose();main=null;shown='';gen++;card.hidden=true;}
  if(!isSolo())return;
  scope=next;book={title:data.title||'',author:data.author||''};
  const existing=!!book.title&&!adding&&!!data.startedAt;
  if(!main||main.existing!==existing||main.key!==data.wc179ReadId){
   main?.dispose();
   const active=()=>main===installed&&current()&&(!existing||(title.value.trim()===book.title&&author.value.trim()===book.author));
   const installed=main=picker({anchor:author,title,author,pages:total,locked:existing,coverOnly:existing,valid:active,choose:row=>{if(existing)save(row,book);}});
   Object.assign(main,{existing,key:data.wc179ReadId});
   if(existing)main.trigger.textContent='Choose private cover';
  }
  main.block.hidden=existing&&(title.value.trim()!==book.title||author.value.trim()!==book.author);
  if(adding){card.hidden=true;shown='';gen++;}else show(book);
 }
 new MutationObserver(()=>{shown='';if(book&&current()&&!main?.block.hidden&&main?.existing)show(book);}).observe(title.closest('[data-panel]'),{attributes:true,attributeFilter:['hidden']});
 return {picker,sync,save,
  start(name,writer,wheel,setWriter){
   entry?.block.remove();entry=null;if(!current())return;
   const pages=by('wcStartTotal'),saved=!wheel&&!main?.existing&&main?.value();
   const t={value:name},a={value:writer};
   entry=picker({anchor:by('wc190TotalRow'),title:t,author:a,pages,locked:true,valid:current,choose:row=>{
    if(!a.value&&wheel&&row.displayAuthor.length<=120){a.value=row.displayAuthor;row.author=a.value;setWriter(a.value);}
   }});
   if(saved){entry.accept(saved,true);pages.value=total.value;}
  },
  commit(name,writer){const row=entry?.value();entry?.block.remove();entry=null;return save(row,{title:name,author:writer});},
  reset(){main?.clear();entry?.block.remove();entry=null;},
  total:()=>main?.value()?total.value:''
 };
}
