"""Paired emulator checks for the visual-only Library Hub refresh."""
from pathlib import Path
import json
import re
import sys
from urllib.request import Request, urlopen

source = Path(__file__).with_name('check_library_home_browser.py')
rules = Path(sys.argv[3]).read_bytes()
import hashlib
digest = hashlib.sha256(rules).hexdigest()
assert digest == '453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90'
code = source.read_text().split("with namespace['sync_playwright']() as playwright:")[0]
code = code.replace('e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6',digest)
for value in ["runner.read_text()", "(root/'tools/seed_shared_reading_emulators.cjs').read_text()"]:
    assert code.count(value) == 1
    code = code.replace(value,value+".replace('8787','8795').replace('9099','9105').replace('demo-wheel-child-287','demo-wheel-child-297')")
code = code.replace("seed=seed.replace(", """seed=seed.replace('xp:60,level:1,happiness:0','xp:97,level:1,happiness:80,tokens:20')
prefix=prefix.replace('xp=60,tokens=0','xp=97,tokens=20')
seed=seed.replace(""", 1)
request = Request('http://127.0.0.1:9105/emulator/v1/projects/demo-wheel-child-297/accounts',method='DELETE')
with urlopen(request,timeout=10) as result:
    assert result.status == 200
kit = {'__file__':str(source)}
exec(compile(code,str(source),'exec'),kit)
ns, fixture, expect, preview = (kit[key] for key in ('namespace','fixture','expect','preview'))

def background(page,selector,asset,pseudo=None):
    node=page.locator(selector)
    expect(node).to_be_visible()
    page.wait_for_function('''([selector,asset,pseudo])=>{
      const e=document.querySelector(selector);
      return e && getComputedStyle(e,pseudo).backgroundImage.includes('/'+asset);
    }''',arg=[selector,asset,pseudo],timeout=10000)
    # Prove the URL in the actual painted layer decodes, independently of the selector string.
    assert node.evaluate(r'''async (node,pseudo)=>{
      const urls=getComputedStyle(node,pseudo).backgroundImage.match(/url\("([^"]+)"\)/g);
      const img=new Image();
      img.src=urls.at(-1).slice(5,-2);
      await img.decode();
      return img.naturalWidth>0;
    }''',pseudo),(selector,asset)

def routes(page,width):
    room_type='mobile' if width<700 else 'desktop'
    page.locator('#showStartReading').click()
    background(page,'#companionMenu','library-tall.webp' if width<700 else 'library-wide.webp')
    solo=page.locator('#startSoloAdventure')
    buddy=page.locator('#startBuddyAdventure')
    background(page,'#startSoloAdventure','solo-study-desktop.webp')
    background(page,'#startBuddyAdventure','buddy-lounge-desktop.webp')
    a,b=solo.bounding_box(),buddy.bounding_box()
    assert (b['y']>a['y']+a['height']-1 if width<680 else abs(a['y']-b['y'])<2),(width,a,b)
    if width in (1280,390):
        page.screenshot(path=str(preview/f'hub-refresh-start-{width}.png'),animations='disabled')
    solo.focus()
    solo.press('Enter')
    background(page,'#createPanel',f'solo-study-{room_type}.webp','::before')
    page.locator('#cancelCreate').click()
    page.locator('#showStartReading').click()
    buddy.click()
    background(page,'#createPanel',f'buddy-lounge-{room_type}.webp','::before')
    page.locator('#cancelCreate').click()
    page.locator('#showExisting').click()
    background(page,'#companionMenu','library-tall.webp' if width<700 else 'library-wide.webp')
    background(page,'#showSoloSaves','solo-study-desktop.webp')
    background(page,'#showBuddySaves','buddy-lounge-desktop.webp')
    page.locator('#showSoloSaves').click()
    background(page,'#existingPanel',f'solo-study-{room_type}.webp','::before')
    page.locator('#backToAdventures').click()
    page.locator('#showBuddySaves').click()
    background(page,'#existingPanel',f'buddy-lounge-{room_type}.webp','::before')
    page.locator('#backToAdventures').click()
    page.locator('#adventuresPanel [data-menu-back]').click()
    assert page.evaluate("document.documentElement.scrollWidth===innerWidth"),width

def open_buddy(page):
    fixture['open_list'](page,'Buddy')
    card=page.locator('#companionList .wc-save-card',has_text='Fixture Buddy Read')
    card.click()
    enter=page.locator('#enterCompanion').or_(card.locator('..').locator('.wc247g-joined-preview button',has_text='Enter')).filter(visible=True)
    enter.click()
    try:
        expect(page.locator('#gameShell')).to_be_visible(timeout=25000)
    except AssertionError:
        print('Hub entry diagnostic:', page.locator('#wc244Dialog').all_inner_texts(), ns['page_errors'],flush=True)
        raise
    page.locator('#gameShell [data-tab="home"]').click()
    expect(page.locator('#pet')).to_be_enabled()

def verify_panel(page,room,token):
    width=page.viewport_size['width']
    background(page,'body',room+('-mobile.webp' if width<700 else '-desktop.webp'))
    pair=page.locator('#companionShop')
    if pair.is_visible():
        expect(pair).to_have_accessible_name(f'Shop, {token} tokens')
    expect(page.locator('#tokensText')).to_have_text(str(token))
    expect(page.locator('#tokensText')).to_be_visible()
    assert page.locator('#tokensText').evaluate('el=>el.getBoundingClientRect().top<innerHeight')
    expect(page.locator('#wcHubCareStatus')).not_to_have_attribute('open',re.compile('.*'))
    expect(page.locator('.wc-care-actions .wc-care-reward')).to_have_count(0)
    assert page.locator('[data-panel=home] .wc-care-actions').evaluate('''row=>{
      const img=document.querySelector('[data-panel=home] .stage').getBoundingClientRect();
      const controls=row.getBoundingClientRect();
      const buttons=[...row.querySelectorAll('button')].map(e=>e.getBoundingClientRect());
      return Math.abs(img.bottom-controls.top)<2 && buttons.every(b=>b.height>=44 && b.width>=44) &&
        buttons.every(b=>Math.abs(b.top-buttons[0].top)<2);
    }''')

def expand(page):
    status=page.locator('#wcHubCareStatus summary')
    status.focus()
    status.press('Enter')
    expect(page.locator('#wc-care-status-pet')).to_be_visible()
    expect(page.locator('#wc-care-status-pet')).to_contain_text('+5 XP')
    assert page.locator('#wc-care-status-pet').evaluate('''row=>[...row.querySelectorAll('td')].every(cell=>cell.getBoundingClientRect().width>80)''')
    return status

def care_events(page):
    return page.evaluate('window.fixtureCareEvents.length')

def ledger(group):
    location='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
    for path in (f'wcGroups/{group}/companionCare/_current',):
        with urlopen(Request(location+path,headers={'Authorization':'Bearer owner'}),timeout=5) as response:
            pointer=json.load(response)['fields']['careId']['stringValue']
    with urlopen(Request(location+f'wcGroups/{group}/companionCare/{pointer}',headers={'Authorization':'Bearer owner'}),timeout=5) as response:
        return json.load(response)['fields']

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host,reader=ns['page_for'](browser,1280),ns['page_for'](browser,390)
    background(host,'#wcAccountGate','library-wide.webp')
    background(reader,'#wcAccountGate','library-tall.webp')
    reader.screenshot(path=str(preview/'hub-refresh-login-phone.png'),animations='disabled')
    kit['account'](host,'host')
    kit['account'](reader,'reader')
    for page,widths in ((host,(1280,1920)),(reader,(320,390,414))):
        for width in widths:
            page.set_viewport_size({'width':width,'height':900 if width>=680 else 844})
            kit['assert_landing'](page,width)
            routes(page,width)
        page.set_viewport_size({'width':widths[0] if page==host else 390,'height':900 if page==host else 844})

    open_buddy(host)
    fixture['joined_enter'](reader)
    expect(reader.locator('#pet')).to_be_enabled()
    verify_panel(host,'buddy-lounge',20)
    verify_panel(reader,'buddy-lounge',20)
    for page in (host,reader):
        expect(page.locator('#petPlaceholder img')).to_be_visible()
    host.locator('#pet').click()
    expect(host.locator('#tokensText')).to_have_text('30')
    expect(reader.locator('#tokensText')).to_have_text('30')
    expect(host.locator('#companionShop')).to_have_accessible_name('Shop, 30 tokens')
    expect(reader.locator('#companionShop')).to_be_hidden()
    status=expand(reader)
    expect(reader.locator('#wc-care-status-pet')).to_contain_text('XP refresh in')
    expect(reader.locator('#wc-care-status-pet')).to_contain_text('Happiness ready')
    reader.locator('#pet').click()
    expect(reader.locator('#message')).to_contain_text('happiness')
    expect(reader.locator('#wc-care-status-pet')).to_contain_text('Happiness refresh in')
    group=ns['group']
    before=ledger(group)
    count=care_events(reader)
    reader.locator('#pet').click()
    expect(reader.locator('#message')).to_contain_text('animation only')
    assert care_events(reader)==count+1
    expect(reader.locator('#petPlaceholder img')).to_have_attribute('data-pose','pet')
    assert ledger(group)==before
    expect(reader.locator('#tokensText')).to_have_text('30')
    for page,name in ((host,'host-desktop'),(reader,'reader-phone')):
        page.locator('[data-panel=home] .stage').scroll_into_view_if_needed()
        page.screenshot(path=str(preview/f'hub-refresh-{name}.png'),animations='disabled')
    reader.locator('.wc-hub-care-breakdown').evaluate("el=>el.scrollIntoView({block:'center'})")
    reader.locator('.wc-hub-care-breakdown').screenshot(path=str(preview/'hub-refresh-care-status-phone.png'))
    status.press('Enter')
    host.locator('#companionShop').click()
    expect(host.locator('#wcShopTokens')).to_have_text('30')
    host.locator('#wcShopBack').click()
    host.reload()
    host.wait_for_function('Boolean(window.wcFirebase?.auth?.currentUser)')
    if not host.locator('#returnMenu').is_visible():
        open_buddy(host)
    else:
        host.locator('#gameShell [data-tab="home"]').click()
    expect(host.locator('#tokensText')).to_have_text('30')
    reader.locator('#returnMenu').click()
    reader.locator('#wcMusicToggle').click()
    reader.locator('#wcSettingsSignOut').click()
    with reader.expect_navigation(wait_until='load'):
        reader.locator('#wc244Dialog').get_by_role('button',name='Continue',exact=True).click()
    kit['account'](reader,'host')
    fixture['loaded_hub'](reader,'Solo')
    reader.locator('#gameShell [data-tab="home"]').click()
    verify_panel(reader,'solo-study',7)
    reader.locator('#pet').click()
    expect(reader.locator('#tokensText')).to_have_text('17')
    status=expand(reader)
    expect(reader.locator('#wc-care-status-pet')).to_contain_text('XP refresh in')
    expect(reader.locator('#wc-care-status-pet')).to_contain_text('Happiness refresh in')
    count=care_events(reader)
    reader.locator('#pet').click()
    assert care_events(reader)==count+1
    expect(reader.locator('#tokensText')).to_have_text('17')
    reader.locator('#companionShop').click()
    expect(reader.locator('#wcShopTokens')).to_have_text('17')
    assert not ns['page_errors'],ns['page_errors']
    print('Library Hub: exact 298 rules; desktop/mobile login, landing and 4 selectors; paired shared 20→30, joined happiness-only and cooldown pose without write; reload 30; switched to Solo 7→17 with cooldown preview and Shop count.',flush=True)
    browser.close()
