"""Exercise personal reveals through the public entry and official loopback Auth/Firestore."""
from pathlib import Path
import hashlib
import json
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[2]
fixture_path = root/'tools/check_library_hub_refresh_browser.py'
rules = Path(sys.argv[3])
original = '453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90'
digest = hashlib.sha256(rules.read_bytes()).hexdigest()
boot = fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
boot = boot.replace(original,digest)
boot = boot.replace("prefix=prefix.replace('xp=60,tokens=0','xp=97,tokens=20')", """prefix=prefix.replace('xp=60,tokens=0','xp=97,tokens=20')
prefix=prefix.replace('species="cat"','species="otter"').replace('"species":"cat"','"species":"otter"')
prefix=prefix.replace('books=1.5','books=2').replace('"books":1.5','"books":2')
seed=seed.replace("species:'cat',stage:0","species:'otter',stage:0")""")
test={'__file__':str(fixture_path)}
exec(compile(boot,str(fixture_path),'exec'),test)
ns,kit,fixture,expect,previews=(test[name] for name in ('ns','kit','fixture','expect','preview'))
group,ids=ns['group'],ns['ids']
base='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
root_path=f'wcGroups/{group}'
pointer=root_path+'/companionCare/_current'
shared=root_path+'/companion/current'

def request(path,method='GET',fields=None,mask=None):
    url=base+path+('?'+'updateMask.fieldPaths='+mask if mask else '')
    body=json.dumps({'fields':fields}).encode() if fields is not None else None
    with urlopen(Request(url,data=body,method=method,headers={
        'Authorization':'Bearer owner','Content-Type':'application/json'
    }),timeout=5) as response:
        return json.load(response)['fields']

def number(fields,key):
    return int(fields[key]['integerValue'])

def receipt(uid,creature):
    return f'{root_path}/evolutionReveals/{uid}/companions/{creature}'

def not_created(path):
    try:
        request(path)
    except HTTPError as error:
        assert error.code==404
        return
    raise AssertionError('A private reveal receipt already exists')

def form(page,name,index):
    expect(page.locator('#speciesDisplay')).to_have_text(f'{name} · Stage {index}')
    expect(page.locator('#speciesDisplay')).to_be_visible()

def joined(page):
    fixture['joined_enter'](page)
    expect(page.locator('#pet')).to_be_enabled()

def go_back(page):
    page.locator('#returnMenu').click()
    expect(page.locator('#menuLanding')).to_be_visible()

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host,reader=ns['page_for'](browser,1280),ns['page_for'](browser,390)
    host.emulate_media(reduced_motion='no-preference')
    kit['account'](host,'host')
    kit['account'](reader,'reader')
    test['open_buddy'](host)
    joined(reader)
    button=host.locator('#wcBuddyHostReveal')
    guest_button=reader.locator('[data-wc-buddy-reveal]')
    expect(button).to_be_visible(timeout=35000)
    expect(guest_button).to_be_visible(timeout=35000)
    form(host,'Otter Pup',1)
    form(reader,'Otter Pup',1)
    expect(host.locator('#evolution')).not_to_contain_text('Tide Otter')
    expect(reader.locator('#evolution')).not_to_contain_text('Tide Otter')
    for page in (host,reader):
        page.evaluate('window.WheelChildArt.renderCurrent()')
        form(page,'Otter Pup',1)
    host.locator('#companionEditOpen').click()
    editor=host.locator('#companionEditOverlay')
    image=editor.get_by_role('img',name='Otter Pup · Stage 1',exact=True)
    expect(image).to_have_attribute('src',fixture['re'].compile('Baby_otter_idle',fixture['re'].I))
    host.keyboard.press('Escape')
    expect(editor).to_be_hidden()
    expect(reader.locator('#companionEditOpen')).to_be_hidden()
    original=request(pointer)
    creature=original['careId']['stringValue']
    assert number(original,'stage')==1
    care_path=f'{root_path}/companionCare/{creature}'
    care_before=request(care_path)
    not_created(receipt(ids['reader'],creature))
    button.click()
    expect(host.locator('[data-wc-evolution-transition="otter-1-to-2"]')).to_be_visible()
    form(host,'Otter Pup',1)
    form(reader,'Otter Pup',1)
    form(host,'Tide Otter',2)
    expect(host.locator('#petPlaceholder img')).to_have_attribute('src',fixture['re'].compile('Tide_otter_idle',fixture['re'].I))
    form(reader,'Otter Pup',1)
    expect(host.locator('[data-wc-evolution-transition="otter-1-to-2"]')).to_have_count(0)
    assert number(request(receipt(ids['host'],creature)),'stage')==1
    not_created(receipt(ids['reader'],creature))
    assert number(request(care_path),'earned')==number(care_before,'earned')
    assert number(request(pointer),'tokens')==number(original,'tokens')
    # Reopening either browser confirms persisted, viewer-specific card and preview art.
    go_back(host)
    go_back(reader)
    host.reload()
    reader.reload()
    for page, name in ((host,'Tide Otter'),(reader,'Otter Pup')):
        expect(page.locator('#menuLanding')).to_be_visible()
        fixture['open_list'](page,'Buddy')
        card=page.locator('#companionList .wc-save-card',has_text='Fixture Buddy Read')
        expect(card).to_contain_text(name)
        card.click()
        preview=page.locator('#existingPreview').or_(page.locator('.wc247g-joined-preview')).filter(visible=True)
        expect(preview.get_by_role('img',name=name,exact=True)).to_be_visible()
        preview.get_by_role('button',name='Enter').click()
        page.locator('#gameShell [data-tab="home"]').click()
        form(page,name,2 if page==host else 1)

    # Seed an already-awarded second reading milestone, then let the real host publish its unlock.
    original=request(pointer)
    reward_path=f'{root_path}/readingRewards/{creature}'
    request(reward_path,'PATCH',{'xp':{'integerValue':'0'},'units':{'integerValue':'4'},
        'completed':{'integerValue':'2'},'serial':{'integerValue':'2'},
        'baseline':{'mapValue':{'fields':original}}})
    expect(button).to_be_visible(timeout=35000)
    assert number(request(pointer),'stage')==2
    form(host,'Tide Otter',2)
    form(reader,'Otter Pup',1)
    reader.emulate_media(reduced_motion='reduce')
    guest_button.click()
    form(reader,'Tide Otter',2)
    assert number(request(receipt(ids['reader'],creature)),'stage')==1
    guest_button.click()
    form(reader,'River Guardian',3)
    expect(reader.locator('[data-wc-evolution-transition="otter-2-to-3"]')).to_have_count(0)
    assert number(request(receipt(ids['reader'],creature)),'stage')==2
    form(host,'Tide Otter',2)
    button.click()
    expect(host.locator('[data-wc-evolution-transition="otter-2-to-3"]')).to_be_visible()
    form(host,'Tide Otter',2)
    form(host,'River Guardian',3)
    expect(host.locator('[data-wc-evolution-transition="otter-2-to-3"]')).to_have_count(0)
    expect(guest_button).to_be_hidden()
    expect(button).to_be_hidden()
    assert number(request(care_path),'earned')==number(care_before,'earned')
    assert number(request(pointer),'tokens')==number(original,'tokens')
    assert number(request(reward_path),'completed')==2
    group_fields=request(root_path)
    group_fields.update(hostId={'stringValue':ids['reader']},memberIds={'arrayValue':{
        'values':[{'stringValue':ids['reader']}] }},
        ownershipTransferredAt={'timestampValue':'2026-12-28T04:00:00Z'})
    request(root_path,'PATCH',group_fields)
    expect(host.locator('#menuLanding')).to_be_visible()
    form(reader,'River Guardian',3)
    expect(guest_button).to_be_hidden()
    assert not ns['page_errors'],ns['page_errors']
    previews.mkdir(exist_ok=True,parents=True)
    reader.screenshot(path=str(previews/'buddy-reveal-reader-phone.png'))
    print('Browser: two private sequential reveals, no spoilers on saved cards or reopen, reused Tide and Guardian scenes with reduced-motion reader, equal shared token/care/reading credit; inherited host retains its receipt.',flush=True)
    browser.close()
