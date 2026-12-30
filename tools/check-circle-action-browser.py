from pathlib import Path
import json,re,os,shutil
from playwright.sync_api import sync_playwright,expect
p=Path(__file__).resolve().parent/'check_shared_care_browser.py'
body=p.read_text().split('with sync_playwright() as playwright:')[0]
body=body.replace('(ROOT / path).read_text()',"(ROOT / path.split('?',1)[0]).read_text()")
body=body.replace("offline=True", "offline=False") # all routes remain intercepted
body=body.replace('    docs[ref] = {**docs.get(ref, {}), **data} if merge else data','    if data is None: docs.pop(ref,None)\n    else: docs[ref] = {**docs.get(ref, {}), **data} if merge else data')
body=body.replace('    if operation == "get":','    if operation in ("get","query"):\n        reads.append(value if isinstance(value,str) else value.get("path",""))\n    if operation == "get":')
body=body.replace('    elif operation == "commit":','    elif operation == "delete":\n        docs.pop(value,None);writes.append(value)\n    elif operation == "commit":')
body=body.replace('        elif fixture and url.startswith(BASE_URL + "assets/"):', '''        elif url.startswith(BASE_URL + 'scripts/') or url.startswith(BASE_URL + 'styles/'):
            path=(ROOT/unquote(url[len(BASE_URL):].split('?',1)[0])).resolve()
            if (path.is_relative_to(ROOT/'scripts') or path.is_relative_to(ROOT/'styles')) and path.is_file(): request.fulfill(body=path.read_bytes(),content_type='text/css' if path.suffix=='.css' else 'text/javascript');return
            request.abort();return
        elif fixture and url.startswith(BASE_URL + "assets/"):''')
ns={'__file__':str(p)};exec(compile(body,str(p),'exec'),ns);ns['reads']=[]
stub=ns['STUB']
stub=stub.replace("data: () => data ?? undefined", "data: () => data==null?undefined:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,['createdAt','updatedAt'].includes(k)&&typeof v==='number'?{seconds: Math.floor(v/1000),nanoseconds:(v%1000)*1e6,toDate:()=>new Date(v),isEqual:o=>o?.seconds===Math.floor(v/1000)&&o?.nanoseconds===(v%1000)*1e6}:v]))")
stub=stub.replace("return {docs: (await window.fixtureStore('query', ref)).map(([path, data]) => snapshot(data, path))};", "const docs=(await window.fixtureStore('query', ref)).map(([path,data])=>snapshot(data,path)); return {docs,size:docs.length,metadata:{fromCache:false,hasPendingWrites:false}};")
stub=stub.replace('export const addDoc = async () => {};','let fixtureSeq=0; export const addDoc = async (ref,data) => setDoc(ref+\'/new-\'+(++fixtureSeq),data);')
stub=stub.replace("return {update: (ref, data) => operations.push(() => updateDoc(ref, data)),\n    commit: () => Promise.all(operations.map(write => write()))};", "const batch={update(ref,data){operations.push(()=>updateDoc(ref,data));return batch;},set(ref,data){operations.push(()=>setDoc(ref,data));return batch;},delete(ref){operations.push(()=>deleteDoc(ref));return batch;},commit:()=>Promise.all(operations.map(write=>write()))};return batch;")
stub=stub.replace('set(ref, data, options) {changes.push([ref, data, options?.merge ?? false]);}', 'set(ref, data, options) {changes.push([ref, data, options?.merge ?? false]);},delete(ref){changes.push([ref,null,false]);}')
stub=stub.replace("export const doc = (_db, ...parts) => parts.join('/');","export const doc = (_db, ...parts) => (typeof _db==='string'?[_db,...parts]:parts).join('/');")
ns['STUB']=stub; docs=ns['docs'];now=ns['NOW'];own='wcCircleAuthors/host/posts/own';friend='wcCircleAuthors/reader/posts/friend';initial={own:{'body':'Own post','createdAt':now,'updatedAt':now},friend:{'body':'Friend post','createdAt':now-10000,'updatedAt':now-10000},own+'/likes/reader':{'liked':True},own+'/comments/friend-comment':{'reader':'reader','body':'Friend comment','createdAt':now-2000,'updatedAt':now-2000},'wcFriendEdges/host_reader':{'owner':'host','friend':'reader'},'wcFriendEdges/reader_host':{'owner':'reader','friend':'host'},'wcPublicProfiles/host':{'username':'host'},'wcPublicProfiles/reader':{'username':'reader'}}
original_store=ns['store']
query_log=[]
def store(source,operation,value):
 if operation=='query' and isinstance(value,dict) and re.fullmatch(r'wcCircleAuthors/[^/]+/posts',value['path']):
  path=value['path']; author=path.split('/')[1]
  assert author=='host' or ('wcFriendEdges/host_'+author in docs and 'wcFriendEdges/'+author+'_host' in docs), 'Denied non-mutual author'
  assert value['conditions'][-1]==['__limit',1],value
  pairs=sorted(((k,v) for k,v in docs.items() if k.rsplit('/',1)[0]==path),key=lambda x:(x[1]['createdAt'],x[0]),reverse=True)
  cursor=next((x[1] for x in value['conditions'] if x and x[0]=='__after'),None)
  if cursor is not None:
   pairs=[(k,v) for k,v in pairs if (v['createdAt'],k)<(cursor[0],cursor[1])]
  pairs=pairs[:1]; query_log.append((path,len(pairs))); return pairs
 if operation=='query' and isinstance(value,dict):
  value={**value,'conditions':[x for x in value['conditions'] if not x or not x[0].startswith('__')]}
 return original_store(source,operation,value)
ns['store']=store
stub=ns['STUB'].replace('export const orderBy = () => [];','export const orderBy = () => [];')
stub=stub.replace('export const limit = orderBy;','export const limit = n => ["__limit",n];')
stub=stub.replace('export const startAfter = orderBy;','export const startAfter=snap=>["__after",[snap.data().createdAt.toDate().getTime(),snap.ref]];')
stub=stub.replace("export async function getDocs(ref) {",r'''export async function getDocs(ref) {
 if(/^wcCircleAuthors\/[^/]+\/posts$/.test(ref.path||'')) {
   if(window.__feedReject)throw Error('Fixture permission denied');
   if(window.__feedGate){window.__feedStarted=true;await window.__feedGate;}
 }
''')
ns['STUB']=stub
with sync_playwright() as pl:
 b=pl.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium') or '/tmp/chromium',args=['--no-sandbox','--no-proxy-server','--disable-background-networking'])
 for width in (320,390,1280):
  for k in list(docs):
   if k.startswith('wcCircleAuthors/'): docs.pop(k)
  docs.update(initial);ns['reads'].clear();page,errors=ns['page_for'](b,width,True);page.set_default_timeout(9000);page.on('dialog',lambda d:d.accept());ns['signin'](page,'host');page.locator('#wcReadingCircleOpen').click();page.locator('#loadPosts').click();owner=page.locator('#postRows article',has_text='Own post');friendcard=page.locator('#postRows article',has_text='Friend post');expect(owner).to_have_count(1);expect(friendcard).to_have_count(1);expect(friendcard.get_by_role('button',name='Post options')).to_have_count(0);assert not any('/likes' in v or '/comments' in v for v in ns['reads'])
  expect(page.locator("#postScope")).to_have_text("Showing posts from you and your mutual friends.")
  assert page.locator('#sendPost').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(60, 48, 53)'
  dots=owner.get_by_role('button',name='Post options');dots.focus();dots.press('Enter');expect(owner.get_by_role('button',name='Edit post')).to_be_visible();dots.press('Escape');expect(owner.get_by_role('button',name='Edit post')).to_be_hidden();dots.click();owner.get_by_role('button',name='Edit post').click();expect(page.locator('#postBody')).to_have_value('Own post');page.locator('#postBody').fill('Edited owner post');page.locator('#sendPost').click();owner=page.locator('#postRows article',has_text='Edited owner post');expect(owner).to_have_count(1);assert docs[own]['body']=='Edited owner post'
  owner.get_by_role('button',name='Likes & comments').click();panel=owner.locator('.thread-panel');expect(panel.locator('.thread-like-count')).to_have_text('1 like');expect(panel.get_by_role('button',name='Like',exact=True)).to_have_attribute('aria-pressed','false');expect(panel.locator('.thread-item',has_text='Friend comment').get_by_role('button',name='Comment options')).to_have_count(0);panel.get_by_role('button',name='Like',exact=True).click();expect(panel.get_by_role('button',name='Unlike')).to_have_attribute('aria-pressed','true');expect(panel.locator('.thread-like-count')).to_have_text('2 likes');assert docs[own+'/likes/host']=={'liked':True};assert panel.get_by_role('button',name='Unlike').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)';panel.get_by_role('button',name='Unlike').click();expect(panel.locator('.thread-like-count')).to_have_text('1 like');assert own+'/likes/host' not in docs
  panel.get_by_role('button',name='Refresh discussion').click();expect(panel.locator('.thread-like-count')).to_have_text('1 like');assert panel.get_by_role('button',name='Post comment').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(60, 48, 53)'
  panel.get_by_role('textbox',name='Your comment').fill('Own comment');panel.get_by_role('button',name='Post comment').click();comment=panel.locator('.thread-item',has_text='Own comment');expect(comment).to_have_count(1);comment.get_by_role('button',name='Comment options').click();comment.get_by_role('button',name='Edit comment').click();panel.get_by_role('textbox',name='Your comment').fill('Edited comment');panel.get_by_role('button',name='Save comment').click();comment=panel.locator('.thread-item',has_text='Edited comment');expect(comment).to_have_count(1);comment.get_by_role('button',name='Comment options').click();comment.get_by_role('button',name='Delete comment').click();expect(comment).to_have_count(0)
  owner.get_by_role('button',name='Close discussion').click();expect(panel).to_have_count(0);page.locator('#postBody').fill('New post');page.locator('#sendPost').click();expect(page.locator('#postRows article',has_text='New post')).to_have_count(1);owner=page.locator('#postRows article',has_text='Edited owner post');owner.get_by_role('button',name='Post options').click();owner.get_by_role('button',name='Delete post').click();expect(owner).to_have_count(0);assert own not in docs and docs['wcCircleAuthors/host/removed/own']=={'removed':True};assert not errors,errors
  print('SOCIAL ACTIONS ACTUAL ENTRYPOINT PASS',width,flush=True);page.context.close()
 b.close()
