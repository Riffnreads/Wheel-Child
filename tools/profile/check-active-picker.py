"""Run with check-browser.py's isolated loopback emulator harness and Profile test rules."""
from pathlib import Path
src=Path(__file__).with_name('check-browser.py').read_text()
exec(src.rsplit("with ns['sync_playwright']()",1)[0])
from playwright.sync_api import sync_playwright

root_path='wcGroups/'+group
stamp={'timestampValue':'2026-12-24T10:00:00Z'}
null={'nullValue':None}
put(root_path+'/readingState/current',dict(current=text('a'),revision=integer(1),wheel=array(),winner=text('')))
state.update(title='Solo active',author='Solo Author',startedAt=123456789)
solo['data']['wheel-child-prototype-v01']=json.dumps(state)
snapshot['wheel-child-companions-v01']['stringValue']=json.dumps(registry)
put(path,fields)
put('wcWardrobeSettings/cutover',{'enabled':{'booleanValue':True},'enroll':{'booleanValue':True},'purchases':{'booleanValue':False}})
for key in 'abcdefghij':
    book=dict(title=text('Shared '+key),author=text('Author'),pages=integer(150),startedAt=stamp,archivedAt=null)
    if key=='c':book.update(removedAt=stamp)
    if key=='d':book.update(archivedAt=stamp)
    if key=='e':book.update(startedAt=null)
    if key=='j':book.update(title=text('Shared i'))
    put(root_path+'/readingBooks/'+key,book)
for key,actor,extra in [('a',reader,{'dnf':{'booleanValue':True}}),('b',host,{'completedAt':stamp}),('f',host,{'dnf':{'booleanValue':True}})]:
    put(root_path+'/readingProgress/'+key+'_'+actor,dict(uid=text(actor),book=text(key),revision=integer(2),startedAt=stamp,**extra))
put(root_path+'/readingParticipation/g_'+reader,dict(uid=text(reader),book=text('g'),active={'booleanValue':False}))
watch=['readingBooks/a','readingBooks/i','readingProgress/a_'+reader,'readingProgress/b_'+host,'readingState/current','companionCare/_current']
def records():return [get(root_path+'/'+k) for k in watch]
before=records()
def denied(page,ref):
    code=page.evaluate("""async ([sdk,ref])=>{
      const {doc,getDocFromServer}=await import(sdk);
      try {await getDocFromServer(doc(window.wcFirebase.db,ref));return 'allowed'}catch(e){return e.code}
    }""",[ns['sdk']+'firestore.js',ref])
    assert code=='permission-denied',code

def find(page):
    page.locator('#findActive').click()
    box=page.locator('#activeChoices')
    for _ in range(6):
        expect(box).not_to_contain_text('Checking active reads')
        more=box.get_by_role('button',name='Check more Buddy reads')
        if not more.count():break
        more.click()
    return box
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1','--disable-background-networking'])
    a,b=[ns['page_for'](browser,w) for w in (1280,320)]
    for page,user,other,expected in [(a,'host',reader,'aghi'),(b,'reader',host,'bfhi')]:
        kit['account'](page,user)
        own_profile(page)
        page.set_default_timeout(8500)
        page.locator('#manageCurrent').click()
        expect(page.locator('#findActive')).to_be_enabled()
        page.wait_for_function('()=>window.wcProfileActiveBooks')
        assert page.evaluate('id=>window.wcProfileActiveBooks(id).then(()=>false,()=>true)',other)
        box=find(page)
        names=box.locator('button').all_inner_texts()
        assert sorted(n.split(' · ')[0] for n in names if n.startswith('Shared '))==['Shared '+k for k in expected],names
        assert ('Solo active · Solo Author' in names)==(user=='host')
        expect(page.locator('#currentList li.gallery-book')).to_have_count(0)
        print('PASS',user,'exact active choices across pages, exclusions and no auto-pin')
    for n,key in enumerate('igh'):
        box=find(a)
        box.locator('button').filter(has_text='Shared '+key).click()
        expect(a.locator('#currentList li.gallery-book')).to_have_count(n)
        a.locator('#currentForm').get_by_role('button',name='Add book').click()
        expect(a.locator('#currentList li.gallery-book')).to_have_count(n+1)
    expect(a.locator('#findActive')).to_be_disabled()
    shelf=get('users/'+host+'/profilePreferences/currentReading')
    assert not shelf['shared']['booleanValue']
    assert all(set(x['mapValue']['fields'])=={'title','author'} for x in shelf['books']['arrayValue']['values'])
    denied(b,'users/'+host+'/profilePreferences/currentReading')
    visitor(b,'host')
    expect(b.locator('#wc234Reader')).not_to_contain_text('Shared i')
    expect(b.locator('#wc234Reader #findActive')).to_have_count(0)
    print('PASS explicit pin, three-book cap, private metadata and visitor denial')
    stale=a.evaluate('async uid=>{try{await wcPrivateReaderShelf.save(uid,0,[],true,true);return false}catch(e){return e.message.includes("another device")}}',host)
    assert stale
    a.locator('#shareCurrent').check()
    expect(b.locator('#wc234Reader')).to_contain_text('Shared i')
    expect(b.locator('#wc234Reader')).not_to_contain_text('Solo active')
    expect(b.locator('#wc234Reader')).not_to_contain_text('Shared h · 25%')
    a.locator('#shareCurrent').uncheck()
    expect(b.locator('#wc234Reader')).not_to_contain_text('Shared i')
    print('PASS stale save denied and current shelf opt-in/revoke in open visitor view')
    put('wcBuddyInvites/'+group+'_'+reader,dict(fromId=text(host),toId=text(reader),groupId=text(group),status=text('revoked')))
    expect(b.locator('#activeChoices button')).to_have_count(0)
    denied(b,root_path+'/readingBooks/i')
    assert b.evaluate('async uid=>(await window.wcProfileActiveBooks(uid)).books.length',reader)==0
    assert before==records()
    assert not ns['page_errors'],ns['page_errors']
    print('PASS revoked access and unchanged adventure, DNF, progress and care')
    browser.close()
