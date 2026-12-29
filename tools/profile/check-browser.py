from pathlib import Path
import hashlib,json,sys
from urllib.request import Request,urlopen

root=Path(__file__).resolve().parents[2]
fixture_path=root/'tools/check_library_hub_refresh_browser.py'
output=Path(sys.argv[4]).resolve()
output.mkdir(parents=True,exist_ok=True)
body=fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
body=body.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',hashlib.sha256(Path(sys.argv[3]).read_bytes()).hexdigest())
fixture_scope={'__file__':str(fixture_path)}
exec(compile(body,str(fixture_path),'exec'),fixture_scope)
ns,kit,fixture,expect=(fixture_scope[key] for key in ('ns','kit','fixture','expect'))
base='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
host, reader = [ns['ids'][role] for role in ('host','reader')]
group=ns['group']
from urllib.error import HTTPError

headers={'Authorization':'Bearer owner','Content-Type':'application/json'}
def put(path,fields):
    req=Request(base+path,data=json.dumps({'fields':fields}).encode(),method='PATCH',headers=headers)
    with urlopen(req,timeout=5) as response:
        assert response.status==200
def get(path):
    with urlopen(Request(base+path,headers=headers),timeout=5) as response:
        return json.load(response)['fields']
def text(value): return {'stringValue':value}
def integer(value): return {'integerValue':str(value)}
def array(*values): return {'arrayValue':{'values':[text(value) for value in values]}}
def mapof(**fields): return {'mapValue':{'fields':fields}}

for actor,target in ((host,reader),(reader,host)):
    put(f'wcFriendEdges/{actor}_{target}',{'owner':text(actor),'friend':text(target)})
    put('wcPublicProfiles/'+actor,{'username':text('host' if actor==host else 'reader')})
for i in range(5):
    book='chapter-'+str(i)
    put(f'wcGroups/{group}/readingBooks/{book}',{'title':text('Shared Book '+str(i)),'author':text('Verified Writer'),'pages':integer(190)})
    for actor in (host,reader):
        put(f'wcGroups/{group}/readingProgress/{book}_{actor}',{'book':text(book),'uid':text(actor),
            'revision':integer(2),'start':integer(0),'completedAt':{'timestampValue':'2026-12-24T10:00:00Z'}})
put(f'wcGroups/{group}/readingBooks/archived-fixture',{
    'title':text('Removed Shared Title'),'author':text('Verified Writer'),'pages':integer(190),
    'removedAt':{'timestampValue':'2026-12-26T10:00:00Z'}})
put(f'wcGroups/{group}/readingProgress/archived-fixture_{host}',{
    'book':text('archived-fixture'),'uid':text(host),'revision':integer(2),'start':integer(0),
    'completedAt':{'timestampValue':'2026-12-24T10:00:00Z'}})
put(f'wcGroups/{group}/companionCare/_current', {'careId':text('creature-original'),'name':text('Fixture Kitten'),
    'species':text('cat'),'stage':integer(0),'xp':integer(0),'level':integer(1),'tokens':integer(0),
    'happiness':integer(100),'careXP':integer(0)})
# Eligible separate group for the final explicit invitation.
put('wcGroups/invite-fixture',{'name':text('Invite Fixture'),'hostId':text(host),'memberIds':array(host)})
for product in ('royal-archivist','river-court','frostbound-ranger','storm-herald','ember-monarch'):
    put('wcWardrobeGrants/'+host+'~'+product,{'uid':text(host),'product':text(product)})
put('wcWardrobeSettings/cutover',{'enabled':{'booleanValue':True},'enroll':{'booleanValue':False},'purchases':{'booleanValue':False}})
wallet='wcWardrobeWallets/s~'+host
put(wallet,dict(uid=text(host),group=text(''),opening=integer(0),earned=integer(0),spent=integer(0),revision=integer(1)))
put(wallet+'/appearance/solo~leviathan-fixture',dict(costume=text('abyssal-sovereign'),backdrop=text('coral-palace')))
for product in ('abyssal-sovereign','coral-palace'):
    put('wcWardrobeGrants/'+host+'~'+product,{'uid':text(host),'product':text(product)})
path='users/'+host+'/adventures/main'
fields=get(path)
snapshot=fields['snapshot']['mapValue']['fields']
registry=json.loads(snapshot['wheel-child-companions-v01']['stringValue'])
solo=next(entry for entry in registry if entry['id']=='solo')
state=json.loads(solo['data']['wheel-child-prototype-v01'])
state['history']=[{'title':'Solo Completion '+str(i),'author':'A Writer','wc179Id':'run-'+str(i),
    'date':'12/01/2026','with':'Manual Partner'} for i in range(6)]
state['history'] += [dict(state['history'][0],title='SOLO COMPLETION 0',wc179Id='duplicate'),
    {'title':'DNF Example','author':'A Writer','wc179Id':'dnf','status':'dnf'}]
state.setdefault('creatures',[]).append({'id':'leviathan-fixture','species':'leviathan','name':'Mythic Fixture','happinessEvolutionUnlocked':4})
solo['data']['wheel-child-prototype-v01']=json.dumps(state)
snapshot['wheel-child-companions-v01']['stringValue']=json.dumps(registry)
put(path,fields)
up_next=[mapof(title=text('Shared Choice'),author=text('A Writer')),
         mapof(title=text('Same Title'),author=text('Different Writer'))]
put('users/'+reader+'/profilePreferences/upNext',{
    'books':{'arrayValue':{'values':up_next}},'revision':integer(1),'shared':{'booleanValue':False}
})

def own_profile(page):
    page.locator('#wcMusicToggle').click()
    page.locator('#wcSettingsProfile').click()
    expect(page.locator('#wcProfileOverlay')).to_be_visible()

def add(page,title,author):
    if page.locator('#galleryManage').get_attribute('aria-expanded')=='false':
        page.locator('#galleryManage').click()
    values=page.locator('#wcReaderNextForm')
    values.locator('[name=title]').fill(title)
    values.locator('[name=author]').fill(author)
    values.get_by_role('button',name='Add book').click()
    expect(page.locator('#wcReaderNextList')).to_contain_text(title)

def visitor(page,name):
    page.locator('#wcProfileOverlay').get_by_role('button',name=name,exact=True).click()
    expect(page.get_by_role('dialog',name='Reader profile')).to_be_visible()

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1','--disable-background-networking'])
    desktop,phone=ns['page_for'](browser,1280),ns['page_for'](browser,390)
    for page,user in ((desktop,'host'),(phone,'reader')):
        page.on('pageerror',lambda error:print('JS error',str(error)[:140]))
        print('sign in',user)
        kit['account'](page,user)
        own_profile(page)
        print('Profile visible',user)
    print(desktop.locator('#wcProfileOverlay').inner_text()[:300])
    expect(desktop.locator('#wcProfileBooks')).to_have_text('12')
    expect(desktop.locator('#wcReaderHistory')).to_contain_text('Removed Shared Title')
    expect(desktop.locator('#wcReaderHistory')).not_to_contain_text('DNF Example')
    trigger=desktop.locator('#wcReaderAchievementsOpen')
    trigger.click()
    modal=desktop.locator('#wcReaderAchievementsDialog')
    expect(modal.locator('li')).to_have_count(8)
    for name in ('First Chapter','Bookwyrm','Bookbound','Fellowship','Ascension','Mythic Ascendant','Curator'):
        expect(modal.get_by_role('button',name='Feature '+name,exact=True)).to_be_enabled()
    expect(modal.get_by_role('button',name='Feature Bestiary Keeper',exact=True)).to_have_count(0)
    for name in ('First Chapter','Bookwyrm','Bookbound'):
        modal.get_by_role('button',name='Feature '+name,exact=True).click()
        expect(modal.get_by_role('button',name='Remove '+name,exact=True)).to_be_visible()
    expect(modal.get_by_role('button',name='Feature Fellowship',exact=True)).to_be_disabled()
    modal.get_by_role('button',name='Close',exact=True).click()
    expect(desktop.locator('#wcReaderShowcase article')).to_have_count(3)
    desktop.locator('#galleryEdit').click()
    fav=desktop.locator('#wcReaderFavoriteChoice')
    expect(fav).to_be_enabled()
    key=fav.locator('option[value*="leviathan-fixture"]').get_attribute('value')
    fav.select_option(value=key)
    desktop.locator('#wcReaderFavoriteSave').click()
    expect(desktop.locator('#wcReaderFavoriteStatus')).to_have_text('Favorite saved privately.')
    desktop.locator('#galleryEdit').click()
    desktop.locator('#wcReaderAchievements').screenshot(path=str(output/'profile-earned-desktop.png'))
    desktop.locator('#wcReaderVisitorSettings summary').click()
    options=desktop.locator('#wcReaderVisitorChoices')
    expect(options.locator('#wcVisitorChoice-favorite option')).to_have_count(2)
    expect(options.locator('#wcVisitorChoice-book1 option')).to_have_count(6)
    expect(options.locator('#wcVisitorChoice-book1')).not_to_contain_text('Removed Shared Title')
    visitor(phone,'host')
    viewed=phone.locator('.wc-reader-visitor-content')
    expect(viewed.locator('article')).to_have_count(0)

    def publish(slot,label):
        select=options.locator('#wcVisitorChoice-'+slot)
        select.select_option(label=label)
        select.locator('..').get_by_role('button',name='Share',exact=True).click()
        expect(options.locator('#wcVisitorChoice-'+slot)).to_contain_text('Shared: ')

    initial_form=options.locator('#wcVisitorChoice-favorite option').nth(1).inner_text()
    publish('favorite',initial_form)
    publish('book1','Shared Book 0 · Verified Writer')
    publish('showcase1','Bookbound')
    publish('showcase2','Curator')
    expect(viewed).to_contain_text(initial_form)
    expect(viewed).to_contain_text('Shared Book 0 · Verified Writer')
    expect(viewed).to_contain_text('Bookbound')
    expect(viewed).to_contain_text('Curator')
    expect(viewed).not_to_contain_text('Manual Partner')
    expect(viewed).not_to_contain_text('Solo Completion')
    favorite=viewed.locator('article',has_text='Favorite companion')
    expect(favorite).to_contain_text(initial_form)
    expect(favorite).not_to_contain_text('Fixture Kitten')
    assert 'abyssal-sovereign' not in viewed.inner_html() and 'leviathan-fixture' not in viewed.inner_html()
    viewed.screenshot(path=str(output/'profile-visitor-verified-phone.png'))
    desktop.reload(wait_until='domcontentloaded')
    expect(desktop.locator('#menuLanding')).to_be_visible()
    own_profile(desktop)
    expect(fav).to_have_value(key)
    expect(desktop.locator('#wcReaderShowcase article')).to_have_count(3)
    desktop.wait_for_function('()=>document.querySelector("#wcReaderFavoritePreview img")?.naturalWidth>0 && document.querySelector("#wcReaderFavoritePreview img").src.includes("abyssal-sovereign/stage-5")',timeout=9000)
    assert 'coral-palace.webp' in desktop.locator('.wc-reader-favorite-scene').evaluate('e=>getComputedStyle(e).backgroundImage')
    for width in (320,375,390,414,1280):
        desktop.set_viewport_size({'width':width,'height':850})
        desktop.wait_for_timeout(140)
        assert desktop.locator('.wc-profile-card').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert desktop.locator('.wc-reader-favorite-scene>img').evaluate('e=>{let r=e.getBoundingClientRect(),p=e.parentNode.getBoundingClientRect();return getComputedStyle(e).objectFit==="contain" && r.left>=p.left-1&&r.right<=p.right+1&&r.top>=p.top-1&&r.bottom<=p.bottom+1}')
        desktop.locator('#wcProfileHeading').evaluate("e=>e.scrollIntoView({block:'start'})")
        desktop.screenshot(path=str(output/('owner'+str(width)+'.png')))
    print('PASS private favorite, three slots after reload and responsive geometry')
    desktop.locator('#wcReaderVisitorSettings summary').click()
    expect(options.locator('#wcVisitorChoice-favorite')).to_contain_text('Shared: '+initial_form)
    expect(favorite).to_contain_text(initial_form)
    options.locator('#wcVisitorChoice-favorite').locator('..').get_by_role('button',name='Stop sharing').click()
    expect(favorite).to_have_count(0)
    expect(options.locator('#wcVisitorChoice-favorite option').first).to_have_text('Private')
    options.locator('#wcVisitorChoice-book1').locator('..').get_by_role('button',name='Stop sharing').click()
    expect(viewed).not_to_contain_text('Shared Book 0')
    expect(viewed).to_contain_text('Bookbound')
    phone.locator('#wc234Reader').get_by_role('button',name='← Back',exact=True).click()
    expect(phone.locator('#wcProfileOverlay')).to_be_visible()
    add(desktop,'SHARED CHOICE','A Writer')
    add(desktop,'Same Title','Other Writer')
    for n in range(4):add(desktop,'Queued '+str(n),'Writer')
    expect(desktop.locator('#wcReaderNextForm')).to_be_hidden()
    desktop.get_by_role('button',name='Move up Queued 3').click()
    expect(desktop.locator('#wcReaderNextList li').nth(4)).to_contain_text('Queued 3')
    print('PASS six Up Next and reorder')
    visitor(desktop,'reader')
    expect(desktop.locator('#wc234Reader')).to_contain_text('No shared shelf is available.')
    expect(desktop.locator('#wc234Reader')).not_to_contain_text('Shared Choice')
    if phone.locator('#galleryManage').get_attribute('aria-expanded')=='false':
        phone.locator('#galleryManage').click()
    phone.locator('#wcReaderShareShelf').check()
    expect(phone.locator('#wcReaderShelfStatus')).to_have_text('Shelf saved.')
    phone.locator('#wcReaderNext').screenshot(path=str(output/'profile-private-share-phone.png'))
    sheet=desktop.locator('#wc234Reader')
    expect(sheet.get_by_text('You both want to read this',exact=True)).to_have_count(1)
    expect(sheet.locator('li',has_text='Same Title')).not_to_contain_text('You both want to read this')
    sheet.get_by_role('dialog',name='Reader profile').screenshot(path=str(output/'profile-visitor-overlap.png'))
    phone.locator('#wcReaderShareShelf').uncheck()
    expect(sheet).to_contain_text('No shared shelf is available.')
    expect(sheet).not_to_contain_text('Shared Choice')
    phone.locator('#wcReaderShareShelf').check()
    expect(sheet.get_by_text('You both want to read this',exact=True)).to_have_count(1)
    expect(sheet).to_contain_text('It won’t include this book title or change the current book.')
    sheet.get_by_role('button',name='Invite to a Buddy Read',exact=True).click()
    sheet.get_by_label('Buddy Read to invite to').select_option('invite-fixture')
    sheet.get_by_role('button',name='Review invitation',exact=True).click()
    expect(desktop.get_by_role('heading',name='Readers & Invitations')).to_be_visible()
    expect(desktop.get_by_role('button',name='Send invitations (0)',exact=True)).to_be_disabled()
    try:
        get('wcBuddyInvites/invite-fixture_'+reader)
    except HTTPError as error:
        assert error.code==404
    else:
        raise AssertionError('Opening invitation review sent an invitation')
    desktop.locator('#wcSocialBody .wc247f-friend').filter(has_text='reader').click()
    desktop.get_by_role('button',name='Send invitations (1)',exact=True).click()
    expect(desktop.locator('#wcSocialStatus')).to_have_text('Invitations sent.')
    assert get('wcBuddyInvites/invite-fixture_'+reader)['status']['stringValue']=='pending'
    for width in (320,375,414,1280):
        phone.set_viewport_size({'width':width,'height':850})
        assert phone.locator('#wcProfileOverlay').evaluate('e=>e.scrollWidth<=e.clientWidth')
    assert not ns['page_errors'],ns['page_errors']
    browser.close()
print('Profile browser passed: seven earned families and unconfirmed forms excluded, three-slot cap, dedup/DNF exclusion, private by default, opt-in/revoke, title collision, case-normalized overlap, explicit real invite, five viewport widths, verified visitor sharing and per-field revocation.')
