"""Local signed-in avatar hydration and Buddy routing regression checks."""
from pathlib import Path
import hashlib,json,re,sys
from urllib.request import Request,urlopen

root=Path(__file__).resolve().parents[2]
fixture_path=root/'tools/check_library_hub_refresh_browser.py'
prefix=fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
prefix=prefix.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',
                      hashlib.sha256(Path(sys.argv[3]).read_bytes()).hexdigest())
support={'__file__':str(fixture_path)}
exec(compile(prefix,str(fixture_path),'exec'),support)
ns,kit,fixture,expect,preview=(support[key] for key in ('ns','kit','fixture','expect','preview'))
project='demo-wheel-child-297'
base=f'http://127.0.0.1:8795/v1/projects/{project}/databases/(default)/documents/'
headers={'Authorization':'Bearer owner','Content-Type':'application/json'}
host_id,reader_id=(ns['ids'][key] for key in ('host','reader'))
group=ns['group']

def put(path,fields,merge=False):
    update='?'+'&'.join('updateMask.fieldPaths='+field for field in fields) if merge else ''
    req=Request(base+path+update,data=json.dumps({'fields':fields}).encode(),method='PATCH',headers=headers)
    with urlopen(req,timeout=5) as response:
        assert response.status==200

def text(value): return {'stringValue':value}
def boolean(value): return {'booleanValue':value}
def integer(value): return {'integerValue':str(value)}
def mapof(**fields): return {'mapValue':{'fields':fields}}
def signup(name,uid):
    url=f'http://127.0.0.1:9105/identitytoolkit.googleapis.com/v1/projects/{project}/accounts'
    data={'localId':uid,'email':name+'@fixture.test','password':'fixture-password','emailVerified':True}
    with urlopen(Request(url,data=json.dumps(data).encode(),headers=headers),timeout=5) as response:
        assert json.load(response)['localId']==uid

founder=re.search(r"'([^']+)':'Boy-exclusive'",(root/'scripts/profile-settings.js').read_text()).group(1)
signup('founder',founder)
put('users/'+founder,{'username':text('founder'),'companionAvatar':text('Boy-exclusive')})
put('wcWardrobeProfileIcons/'+founder,{'product':text('behemoth-default')})
put('wcWardrobeSettings/cutover',{'enabled':boolean(True),'enroll':boolean(False),'purchases':boolean(False)})
put('users/'+reader_id,{'companionAvatar':text('Kitten')},merge=True)
put('wcWardrobeProfileIcons/'+reader_id,{'product':text('behemoth-default')})
put('wcWardrobeUnlocks/'+reader_id,{'wallet':text('s~'+reader_id),'creature':text('verified-leviathan')})
put('wcWardrobeWallets/s~'+reader_id,{'uid':text(reader_id),'group':text(''),'opening':integer(0),
    'earned':integer(0),'spent':integer(0),'revision':integer(0),'source':text(''),'product':text(''),'stage':text('closed')})
put('wcWardrobeWallets/s~'+reader_id+'/sources/adventure~creature-original',{'species':text('behemoth'),'xp':integer(0)})

def show_profile(page):
    page.locator('#wcMusicToggle').click()
    page.locator('#wcSettingsProfile').click()
    expect(page.locator('#wcProfileOverlay')).to_be_visible()

def picture(page,area):
    return page.locator(area+' img')

def source(page,area,kind):
    attribute=re.compile(r'^data:image/') if kind=='founder' else re.compile('behemoth-default.png')
    expect(picture(page,area)).to_have_attribute('src',attribute)
    return picture(page,area).get_attribute('src')

def hidden_route(page):
    tabs=page.locator('#gameShell .tabbar button').filter(visible=True)
    expect(tabs).to_have_count(5)
    expect(page.locator('#gameShell [data-tab="buddySettings"]')).to_have_count(0)

def show_readers(page,legacy=False):
    page.locator('#gameShell [data-tab="buddyHome"]').click()
    if legacy: page.evaluate('window.wc247cSettings()')
    else: page.locator('#wc247bReaders').click()
    expect(page.get_by_role('dialog',name='Readers & Invitations')).to_be_visible()
    return page.locator('#wcSocialBody')

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    desktop=ns['page_for'](browser,1280)
    desktop.add_init_script("""localStorage.setItem('wheel-child-companions-v01',
      JSON.stringify([{id:'debug',mode:'solo',species:'behemoth'}]));""")
    kit['account'](desktop,'founder')
    home=source(desktop,'#wcMusicToggle','founder')
    assert source(desktop,'#wc225Avatar','founder')==home
    desktop.reload()
    assert source(desktop,'#wcMusicToggle','founder')==home
    show_profile(desktop)
    assert source(desktop,'#wc225Avatar','founder')==home
    expect(desktop.get_by_role('button',name='Owned Icons',exact=True)).to_have_count(0)
    desktop.locator('#wc225Avatar').click()
    options=desktop.get_by_role('dialog',name='Choose profile picture')
    options.get_by_role('button',name='Owned',exact=True).click()
    expect(options.get_by_text('No owned icons yet.')).to_be_visible()
    expect(options.get_by_role('button',name='Stoneborn Calf')).to_have_count(0)
    options.get_by_role('button',name='Cancel').click()
    desktop.locator('#wcProfileClose').click()
    assert source(desktop,'#wcMusicToggle','founder')==home
    desktop.context.close()

    phone=ns['page_for'](browser,390)
    kit['account'](phone,'reader')
    calf=source(phone,'#wcMusicToggle','calf')
    assert source(phone,'#wc225Avatar','calf')==calf
    second=ns['page_for'](browser,1280)
    kit['account'](second,'reader')
    assert source(second,'#wcMusicToggle','calf').split('/assets/')[-1]==calf.split('/assets/')[-1]
    show_profile(phone)
    assert source(phone,'#wc225Avatar','calf')==calf
    phone.locator('#wc225Avatar').click()
    options=phone.get_by_role('dialog',name='Choose profile picture')
    expect(options.get_by_role('button',name='Stoneborn Calf')).to_have_attribute('aria-pressed','true')
    options.get_by_role('button',name='Restore Default').click()
    options.get_by_role('button',name='Save',exact=True).click()
    expect(options).to_be_hidden()
    expect(picture(second,'#wcMusicToggle')).to_have_count(0)
    phone.locator('#wcProfileClose').click()

    desktop=ns['page_for'](browser,1280)
    kit['account'](desktop,'host')
    support['open_buddy'](desktop)
    hidden_route(desktop)
    area=show_readers(desktop,legacy=True)
    expect(area.get_by_role('button',name='Permissions',exact=True)).to_have_attribute('aria-pressed','true')
    expect(area.get_by_label('Manage Shop & Cosmetics')).to_be_visible()
    desktop.locator('#wcSocialClose').click()
    expect(desktop.locator('#gameShell [data-panel=buddyHome]').get_by_role('heading',name='Announcements')).to_be_visible()
    fixture['joined_enter'](phone)
    hidden_route(phone)
    area=show_readers(phone,legacy=True)
    expect(area.get_by_role('button',name='Permissions',exact=True)).to_have_count(0)
    phone.locator('#wcSocialClose').click()
    expect(phone.locator('#gameShell [data-panel=buddyHome]').get_by_role('heading',name='Announcements')).to_be_hidden()
    put('wcGroups/'+group,{'roles':mapof(**{reader_id:text('admin')}),
        'adminPermissions':mapof(**{reader_id:mapof(invite=boolean(True))})},merge=True)
    area=show_readers(phone)
    expect(area.get_by_role('button',name='Invitations',exact=True)).to_be_visible()
    expect(area.get_by_role('button',name='Permissions',exact=True)).to_have_count(0)
    desktop.context.close()
    put('wcGroups/'+group,{'ownershipTransferredAt':{'timestampValue':'2026-01-01T00:00:00Z'}},merge=True)
    desktop=ns['page_for'](browser,390)
    kit['account'](desktop,'host')
    support['open_buddy'](desktop)
    expect(desktop.locator('body')).to_have_attribute('data-wc-joined-hub','true')
    hidden_route(desktop)
    area=show_readers(desktop,legacy=True)
    expect(area.get_by_role('button',name='Permissions',exact=True)).to_have_attribute('aria-pressed','true')
    assert not ns['page_errors'],ns['page_errors']
    browser.close()
print('PASS: Founder original reload and Profile agree, unverified saved Calf withheld, server-backed Calf on two devices, owned-picker reset, and five-tab legacy/shared hosts, admin and ordinary member permission routes.')
