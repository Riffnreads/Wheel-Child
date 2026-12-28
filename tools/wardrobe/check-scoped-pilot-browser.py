"""Verify the actual entry preserves a non-pilot Solo and Buddy balance on both widths."""
from pathlib import Path
import hashlib
import json
import sys
from urllib.error import HTTPError
from urllib.request import Request,urlopen

root=Path(__file__).resolve().parents[2]
fixture_path=root/'tools/check_library_hub_refresh_browser.py'
rules=Path(sys.argv[3])
prefix=fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
prefix=prefix.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',hashlib.sha256(rules.read_bytes()).hexdigest())
second='saves[1]["data"][ns["KEY"]]=json.dumps({**json.loads(saves[1]["data"][ns["KEY"]]),"tokens":20})\nsaves.append({**saves[1],"id":"solo-second","group":"Second Solo","data":{**saves[1]["data"],ns["KEY"]:json.dumps({**json.loads(saves[1]["data"][ns["KEY"]]),"books":4,"tokens":37})}})\nsaves[0].update('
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

document('wcWardrobeSettings/cutover',{'enabled':True,'enroll':True,'purchases':False})
group=ns['group']

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    desktop,phone=ns['page_for'](browser,1280),ns['page_for'](browser,390)
    for page,name,tokens in ((desktop,'Fixture Solo','20'),(phone,'Second Solo','37')):
        kit['account'](page,'host')
        fixture['open_list'](page,'Solo')
        page.locator('#companionList .wc-save-card',has_text=name).click()
        page.locator('#enterCompanion').click()
        expect(page.locator('#tokensText')).to_have_text(tokens)
        page.locator('#companionShop').click()
        expect(page.locator('#wcShopTokens')).to_have_text(tokens)
        expect(page.get_by_role('button',name='Buy for',exact=False)).to_have_count(0)
        page.locator('#wcShopBack').click()

    desktop.locator('#pet').click()
    expect(desktop.locator('#tokensText')).to_have_text('30')
    expect(phone.locator('#tokensText')).to_have_text('37')
    phone.wait_for_function('''() => {
      const store = window.wcWardrobeStore;
      return store.currentScope() && !store.protectedSolo(store.currentScope());
    }''')
    phone.context.set_offline(True)
    phone.locator('#pet').click()
    expect(phone.locator('#tokensText')).to_have_text('47')
    phone.context.close()

    host=ns['page_for'](browser,1280)
    kit['account'](host,'host')
    test['open_buddy'](host)
    expect(host.locator('#tokensText')).to_have_text('20')
    guest=ns['page_for'](browser,390)
    kit['account'](guest,'reader')
    fixture['joined_enter'](guest)
    expect(guest.locator('#tokensText')).to_have_text('20')
    guest.locator('#returnMenu').click()
    guest.reload()
    expect(guest.locator('#menuLanding')).to_be_visible()
    fixture['joined_enter'](guest)
    expect(guest.locator('#tokensText')).to_have_text('20')
    for path in (wallet,'wcWardrobeWallets/g~'+group):
        try:
            document(path)
        except HTTPError as error:
            assert error.code==404
        else:
            raise AssertionError('Unreviewed wallet exists')
    assert not ns['page_errors'],ns['page_errors']
    print('Actual entry 1280/390: unreviewed Solo balances 20 and 37 showed separately through Shop; Pet credited only the first (30/37), no Buy actions, offline Pet kept the second legacy balance at its earned 47, legacy Buddy reader saw 20 before/after reload, and no protected wallet documents were created.')
    browser.close()
