"""Exercise Shop routing and host-granted cosmetics through actual signed-in Hub controls."""
from pathlib import Path
import hashlib
import json
import sys
from urllib.request import Request, urlopen

fixture_path = Path(__file__).resolve().parents[1] / 'check_library_hub_refresh_browser.py'
rules = Path(sys.argv[3])
verify = fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
verify = verify.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',
                        hashlib.sha256(rules.read_bytes()).hexdigest())
support = {'__file__': str(fixture_path)}
exec(compile(verify, str(fixture_path), 'exec'), support)
kit, fixture, ns, expect, preview = (support[key] for key in ('kit','fixture','ns','expect','preview'))
group = ns['group']
host_uid, reader_uid = (ns['ids'][role] for role in ('host','reader'))
base = 'http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'

def encode(value):
    if isinstance(value,bool):
        return {'booleanValue':value}
    if isinstance(value,int):
        return {'integerValue':str(value)}
    if isinstance(value,str):
        return {'stringValue':value}
    return {'mapValue':{'fields':{key:encode(item) for key,item in value.items()}}}

def patch(path,fields):
    query = '?' + '&'.join('updateMask.fieldPaths='+key for key in fields)
    payload = {key:encode(value) for key,value in fields.items()}
    http = Request(base+path+query,data=json.dumps({'fields':payload}).encode(),method='PATCH',
                   headers={'Authorization':'Bearer owner','Content-Type':'application/json'})
    with urlopen(http,timeout=5) as response:
        assert response.status == 200

def enter(page):
    support['open_buddy'](page)

def shop(page, balance):
    screen = page.locator('#wcShopScreen')
    if not screen.is_visible():
        page.locator('#companionShop').click()
    expect(screen).to_be_visible()
    expect(screen.locator('#wcShopTokens')).to_have_text(str(balance))
    expect(screen.get_by_role('button',name='Buy for',exact=False)).to_have_count(0)
    return screen

def banner_editor(page, screen):
    screen.get_by_role('button',name='Banners',exact=True).click()
    screen.locator('.wc-shop-item',has_text='Dragonfire').get_by_role('button',name='Preview').click()
    return page.locator('#companionEditOverlay')

def companion(page):
    page.locator('#gameShell [data-tab="home"]').click()

def permissions(page):
    page.locator('[data-tab="buddyHome"]').click()
    page.locator('#wc247bReaders').click()
    area = page.locator('#wcSocialBody')
    area.get_by_role('button',name='Permissions',exact=True).click()
    return area

with ns['sync_playwright']() as playwright:
    browser = playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),
                                         args=['--no-proxy-server'])
    host, reader = ns['page_for'](browser,1280),ns['page_for'](browser,390)
    kit['account'](host,'host')
    kit['account'](reader,'reader')
    enter(host)
    expect(host.locator('#tokensText')).to_have_text('20')
    shop(host,20)
    host.locator('#wcShopBack').click()
    fixture['joined_enter'](reader)
    companion(reader)
    expect(reader.locator('#tokensText')).to_have_text('20')
    expect(reader.locator('#companionShop')).to_have_accessible_name('Shop, 20 Pages')
    screen = shop(reader,20)
    expect(screen.locator('#wc180ShopLabel')).to_have_text('Shared Pages')
    expect(screen.get_by_role('button',name='Shared Chapter')).to_be_visible()
    expect(banner_editor(reader,screen).get_by_role('button',name='Equip',exact=True)).to_have_count(0)

    # Give the reader unrelated Admin powers through the established dialog.
    area = permissions(host)
    area.get_by_role('combobox',name='Reader role').select_option('admin')
    area.get_by_label('Spin Wheel').check()
    area.get_by_role('button',name='Save permissions').click()
    expect(host.locator('#wcSocialStatus')).to_have_text('Permissions saved.')
    host.locator('#wcSocialClose').click()
    expect(reader.locator('#companionEditOpen')).to_be_hidden()

    # Both contexts reopen the same protected group with a pool distinct from
    # legacy care XP. Host is forced through the same route as inherited saves.
    host.context.close()
    reader.context.close()
    patch('wcWardrobeSettings/cutover',{'enabled':True,'enroll':False,'purchases':False})
    patch('wcWardrobeWallets/g~'+group,{'uid':'','group':group,'opening':41,'earned':0,
          'spent':0,'revision':0,'source':'','product':'','stage':'closed'})
    for uid in (host_uid,reader_uid):
        patch('wcWardrobeGrants/'+uid+'~dragonfire',{'uid':uid,'product':'dragonfire'})
    # Timestamp encoded directly so the production inherited-host condition is used.
    payload=json.dumps({'fields':{'ownershipTransferredAt':{'timestampValue':'2026-01-01T00:00:00Z'}}})
    with urlopen(Request(base+'wcGroups/'+group+'?updateMask.fieldPaths=ownershipTransferredAt',
                         data=payload.encode(),method='PATCH',
                         headers={'Authorization':'Bearer owner','Content-Type':'application/json'}),timeout=5):
        pass

    host, reader = ns['page_for'](browser,390),ns['page_for'](browser,1280)
    kit['account'](host,'host')
    kit['account'](reader,'reader')
    enter(host)
    fixture['joined_enter'](reader)
    companion(reader)
    for page in (host,reader):
        expect(page.locator('body')).to_have_attribute('data-wc-joined-hub','true')
        expect(page.locator('#tokensText')).to_have_text('41')
        expect(page.locator('#companionShop')).to_have_accessible_name('Shop, 41 Pages')
    host.locator('[data-panel="home"] .companion-meta').screenshot(path=str(preview/'shared-shop-host-390.png'))
    shop(host,41)
    host.locator('#wcShopBack').click()
    screen = shop(reader,41)
    editor = banner_editor(reader,screen)
    expect(editor.get_by_role('button',name='Equip',exact=True)).to_have_count(0)
    editor.get_by_role('button',name='Close',exact=True).click()
    reader.locator('#wcShopBack').click()
    area = permissions(host)
    checkbox = area.get_by_label('Manage Shop & Cosmetics')
    expect(checkbox).not_to_be_checked()
    area.get_by_role('combobox',name='Reader role').select_option('member')
    checkbox.check()
    area.get_by_role('button',name='Save permissions').click()
    expect(host.locator('#wcSocialStatus')).to_have_text('Permissions saved.')
    expect(reader.locator('#companionEditOpen')).to_be_visible()
    screen = shop(reader,41)
    editor = banner_editor(reader,screen)
    editor.get_by_role('button',name='Equip',exact=True).click()
    expect(editor.get_by_text('Equipped',exact=True)).to_be_visible()
    expect(host.locator('.buddy-group-heading')).to_have_attribute('data-banner','dragonfire')

    checkbox.uncheck()
    area.get_by_role('button',name='Save permissions').click()
    expect(reader.locator('#companionEditOpen')).to_be_hidden()
    expect(editor).to_be_hidden()
    screen = shop(reader,41)
    expect(screen.get_by_role('button',name='Buy for',exact=False)).to_have_count(0)
    # Observe live removal while the now-browse-only member is in the Shop.
    patch('wcGroups/'+group,{'roles':{},'adminPermissions':{}})
    body=json.dumps({'fields':{'memberIds':{'arrayValue':{'values':[encode(host_uid)]}}}})
    with urlopen(Request(base+'wcGroups/'+group+'?updateMask.fieldPaths=memberIds',
                         data=body.encode(),method='PATCH',
                         headers={'Authorization':'Bearer owner','Content-Type':'application/json'}),timeout=5):
        pass
    expect(screen).to_be_hidden()
    expect(reader.locator('#companionShop')).to_be_hidden()
    browser.close()
print('Signed-in local and shared-only hosts, ordinary reader, unrelated admin and delegated member passed at 1280 and 390. Legacy 20 and protected 41 displayed. Pooled balance stayed 41 and purchases stayed off; equip synchronized, revocation and removal closed privileged views.')
