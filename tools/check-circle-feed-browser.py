"""Actual deployed entrypoint: bounded timeline, routed synthetic accounts only."""
from pathlib import Path
source=Path(__file__).resolve().parent/'check-circle-action-browser.py'
exec(compile(source.read_text().split('with sync_playwright() as pl:')[0],str(source),'exec'))
def setup(n,count):
 for k in list(docs):
  if k.startswith(('wcCircleAuthors/','wcFriendEdges/','wcPublicProfiles/')):docs.pop(k)
 names=['host']+[f'friend{i:02}' for i in range(n-1)]
 for a in names:
  docs['wcPublicProfiles/'+a]={'username':a}
  if a!='host':
   docs['wcFriendEdges/host_'+a]={'owner':'host','friend':a}
   docs['wcFriendEdges/'+a+'_host']={'owner':a,'friend':'host'}
 for ai,a in enumerate(names):
  for j in range(count):
   stamp=now-1000*((j//2)*10+ai%3)
   key=f'wcCircleAuthors/{a}/posts/{j:03}'
   docs[key]={'body':f'Post {a} {j:03}','createdAt':stamp,'updatedAt':stamp}
 return names
def page_rows(page):
 return page.locator('#postRows article .post-text').all_text_contents()
def expected(names):
 result=[]
 for i in range(0,len(names),16):
  pool=names[i:i+16]
  result.append(sorted([(v['createdAt'],k.split('/')[1],k.split('/')[-1],v['body']) for k,v in docs.items() if k.startswith('wcCircleAuthors/') and k.split('/')[1] in pool],key=lambda x:(-x[0],x[1],-int(x[2]))))
 ordered=[]
 while any(result):
  for pool in result:
   ordered.extend(x[3] for x in pool[:15]); del pool[:15]
 return ordered
with sync_playwright() as pl:
 b=pl.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium') or '/tmp/chromium',args=['--no-sandbox','--no-proxy-server','--disable-background-networking'])
 for width,n,count in ((320,6,6),(390,16,3),(1280,17,3)):
  if os.environ.get('FEED_TEST_WIDTH') and width!=int(os.environ['FEED_TEST_WIDTH']):continue
  names=setup(n,count); exp=expected(names)
  query_log.clear();ns['reads'].clear()
  page,errors=ns['page_for'](b,width,True);page.set_default_timeout(12000);ns['signin'](page,'host')
  page.locator('#wcReadingCircleOpen').click()
  page.wait_for_function('(n)=>window.wcReaderNotes.friends("host").length===n',arg=n-1)
  assert not query_log
  page.locator('#loadPosts').click()
  expect(page.locator('#postRows article')).to_have_count(15)
  expect(page.locator('#loadPosts')).to_be_enabled()
  assert len(query_log)<=31,(width,len(query_log))
  assert page_rows(page)==exp[:15]
  assert page.locator('#otherAuthors').count()==0
  assert 'Group' not in page.locator('#postScope').inner_text()
  calls=len(query_log)
  page.wait_for_timeout(300);assert len(query_log)==calls
  # Real wheel input with continuation near viewport. Move to the end
  # control without user gesture first; this cannot itself trigger requests.
  older=page.locator('#olderPosts');older.scroll_into_view_if_needed()
  assert len(query_log)==calls
  pos=older.bounding_box();page.mouse.move(pos['x']+pos['width']/2,pos['y']+pos['height']/2)
  page.mouse.wheel(0,400)
  want=15+(min(15,count) if n>16 else 15)
  expect(page.locator('#postRows article')).to_have_count(want)
  expect(page.locator('#loadPosts')).to_be_enabled()
  assert page_rows(page)==exp[:want],page_rows(page)
  assert len(query_log)-calls<=31
  while older.is_visible():
   calls=len(query_log);older.click()
   expect(page.locator('#loadPosts')).to_be_enabled()
   assert len(query_log)-calls<=31
  assert page_rows(page)==exp,(width,page_rows(page),exp)
  assert not any('/likes' in v or '/comments' in v for v in ns['reads'])
  print('ACTUAL FEED PASS',width,n,'posts',len(exp),'queries',len(query_log),'returned',sum(v for _,v in query_log),flush=True)
  # Offline immediately clears old rows, reload on explicit action only.
  page.evaluate("window.dispatchEvent(new Event('offline'))")
  expect(page.locator('#postRows article')).to_have_count(0)
  page.wait_for_timeout(100);page.locator('#loadPosts').click()
  expect(page.locator('#postRows article')).to_have_count(15)
  # Revocation notification invalidates roster and cards. Actual fixtures
  # poll auth edges the same way as the rest of the routed app fixture.
  docs.pop('wcFriendEdges/host_'+names[1],None)
  page.wait_for_function('(a)=>!window.wcReaderNotes.friends("host").includes(a)',arg=names[1])
  expect(page.locator('#postRows article')).to_have_count(0)
  if width==1280:
   page.evaluate('window.__feedReject=true')
   page.locator('#loadPosts').click()
   expect(page.locator('#postStatus')).to_contain_text('could not be verified')
   expect(page.locator('#postRows article')).to_have_count(0)
   page.evaluate('window.__feedReject=false')
   page.locator('#loadPosts').click()
   expect(page.locator('#postRows article')).to_have_count(15)
   # Hold server responses while the real account-reset event invalidates
   # the active view. A late authorized result must never repopulate it.
   page.evaluate('()=>{window.__feedStarted=false;window.__feedGate=new Promise(r=>window.__feedRelease=r)}')
   page.locator('#loadPosts').click()
   page.wait_for_function('window.__feedStarted')
   page.evaluate("window.dispatchEvent(new Event('wc229-avatar-clear'));window.__feedRelease();window.__feedGate=null")
   expect(page.locator('#postRows article')).to_have_count(0)
   expect(page.locator('#loadPosts')).to_be_enabled()
   print('ACTUAL DENIAL / LATE ACCOUNT RESET PASS',flush=True)
  assert not errors,errors
  page.context.close()
 b.close()
