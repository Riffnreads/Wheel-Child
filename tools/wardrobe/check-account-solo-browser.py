"""Paired Auth/Firestore emulator UI coverage for two Solo adventures in one account."""
from pathlib import Path
import hashlib
import json
import sys
import time
from urllib.request import Request,urlopen

root=Path(__file__).resolve().parents[2]
fixture_path=root/'tools/check_library_hub_refresh_browser.py'
rules=Path(sys.argv[3])
prefix=fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
prefix=prefix.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',hashlib.sha256(rules.read_bytes()).hexdigest())
second='saves[1]["data"][ns["KEY"]]=json.dumps({**json.loads(saves[1]["data"][ns["KEY"]]),"books":4})\nsaves.append({**saves[1],"id":"solo-second","group":"Second Solo"})\nsaves[0].update('
injection=f"prefix=prefix.replace('saves[0].update(',{second!r})\nseed=seed.replace("
prefix=prefix.replace('request = Request(',f"code=code.replace('seed=seed.replace(',{injection!r},1)\nrequest = Request(",1)
test={'__file__':str(fixture_path)}
exec(compile(prefix,str(fixture_path),'exec'),test)
ns,kit,fixture,expect,preview=(test[key] for key in ('ns','kit','fixture','expect','preview'))
uid=ns['ids']['host']
base='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
wallet='wcWardrobeWallets/s~'+uid
def encode(value):
    if isinstance(value,bool):return {'booleanValue':value}
    if isinstance(value,int):return {'integerValue':str(value)}
    if isinstance(value,str):return {'stringValue':value}
    return {'mapValue':{'fields':{key:encode(item) for key,item in value.items()}}}
def document(path,fields=None):
    body=json.dumps({'fields':{key:encode(value) for key,value in fields.items()}}).encode() if fields is not None else None
    with urlopen(Request(base+path,data=body,method='PATCH' if body else 'GET',
        headers={'Authorization':'Bearer owner','Content-Type':'application/json'}),timeout=5) as response:
        return json.load(response)['fields']
document('wcWardrobeSettings/cutover',{'enabled':True,'enroll':False,'purchases':False})
document(wallet,{'uid':uid,'group':'','opening':20,'earned':0,'spent':0,'revision':0,'source':'','product':'','stage':'closed'})
for adventure in ('solo','solo-second'):
    document(wallet+'/soloAdventures/'+adventure,{'creature':'otter','stage':'active','provenance':'grandfathered'})
    document(wallet+'/sources/'+adventure+'~otter',{'xp':97,'species':'otter','care':{'pet':0,'play':0,'feed':0},'action':'','book':''})
group=ns['group']
document('wcWardrobeWallets/g~'+group,{'uid':'','group':group,'opening':8,'earned':0,'spent':0,'revision':0,'source':'','product':'','stage':'closed'})

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    desktop,phone=ns['page_for'](browser,1280),ns['page_for'](browser,390)
    for page,name in ((desktop,'Fixture Solo'),(phone,'Second Solo')):
        kit['account'](page,'host')
        fixture['open_list'](page,'Solo')
        page.locator('#companionList .wc-save-card',has_text=name).click()
        page.locator('#enterCompanion').click()
        expect(page.locator('#tokensText')).to_have_text('20')
    desktop.locator('#pet').click()
    expect(desktop.locator('#tokensText')).to_have_text('30')
    expect(phone.locator('#tokensText')).to_have_text('30')
    phone.locator('#pet').click()
    expect(phone.locator('#tokensText')).to_have_text('40')
    expect(desktop.locator('#tokensText')).to_have_text('40')
    for page in (desktop,phone):
        page.locator('#companionShop').click()
        expect(page.locator('#wcShopTokens')).to_have_text('40')
        daily=page.locator('.wc-daily-wheel-card')
        daily.locator('summary').click()
        expect(daily.get_by_role('button',name='Spin')).to_be_disabled()
        expect(daily.get_by_role('img',name='Eight token sectors, clockwise: 5, 10, 5, 15, 10, 20, 5, 30')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert document(wallet)['earned']['integerValue']=='20'
    assert document('wcWardrobeWallets/g~'+group)['earned']['integerValue']=='0'
    assert not ns['page_errors'],ns['page_errors']
    preview.mkdir(parents=True,exist_ok=True)
    phone.screenshot(path=str(preview/'daily-wheel-disabled-phone.png'))
    desktop.context.close()
    phone.locator('#wcShopBack').click()
    phone.emulate_media(reduced_motion='no-preference')
    expect(phone.locator('#speciesDisplay')).to_have_text('Tide Otter · Stage 2')
    phone.locator('#wcOtterEvolveButton').click()
    expect(phone.locator('[data-wc-evolution-transition="otter-2-to-3"]')).to_be_visible()
    expect(phone.locator('#speciesDisplay')).to_have_text('Tide Otter · Stage 2')
    for _ in range(20):
        cloud=document('users/'+uid+'/adventures/main')['snapshot']['mapValue']['fields']
        creature=json.loads(cloud['wheel-child-prototype-v01']['stringValue'])
        if creature.get('otterEvolvedStage')==2:break
        time.sleep(.1)
    else: raise AssertionError('Solo attained form was not persisted before the cinematic ended.')
    phone.reload()
    expect(phone.locator('#wcAccountGate')).to_be_hidden()
    phone.locator('#gameShell [data-tab="home"]').click()
    expect(phone.locator('#speciesDisplay')).to_have_text('River Guardian · Stage 3')
    expect(phone.locator('[data-wc-evolution-transition]')).to_have_count(0)
    expect(phone.locator('#tokensText')).to_have_text('40')
    assert document(wallet)['earned']['integerValue']=='20'
    print('Desktop/mobile real entry: two Solo adventures display 20→30→40 together, Shop matches, daily controls disabled, Buddy balance stayed separate. Solo evolution persisted through an interrupted animation and reload without a reward or replay.')
    browser.close()
