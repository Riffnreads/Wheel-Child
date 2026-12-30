from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import shutil,os
from copy import deepcopy
root=Path(__file__).resolve().parents[1];fx=root/'tools/check_shared_care_browser.py'
source=fx.read_text().split('with sync_playwright() as playwright:')[0]
source=source.replace('(ROOT / path).read_text()', '(ROOT / path.split("?",1)[0]).read_text()')
source=source.replace('url.startswith(BASE_URL + "assets/")','url.startswith(tuple(BASE_URL + folder for folder in ("assets/","scripts/","styles/")))')
source=source.replace('unquote(url[len(BASE_URL):])','unquote(url[len(BASE_URL):].split("?",1)[0])')
source=source.replace('asset.is_relative_to(ROOT / "assets")','any(asset.is_relative_to(ROOT / folder) for folder in ("assets","scripts","styles"))')
source=source.replace('STUB = (ROOT / "tools/fixtures/shared-care-browser.mjs").read_text()', '''STUB = (ROOT / "tools/fixtures/shared-care-browser.mjs").read_text().replace("let last, stopped = false;","let last = Symbol(), stopped = false;")''')
fixture={'__file__':str(fx)};exec(compile(source,str(fx),'exec'),fixture)
docs=fixture['docs']; group=fixture['GROUP']; ref='wcWardrobeGroupIcons/'+group
docs['wcWardrobeSettings/cutover']={'enabled':True,'enroll':False,'purchases':False}
initial=deepcopy(docs)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-proxy-server'])
 for width in tuple(map(int,os.environ.get('WIDTHS','1280,390,320').split(','))):
  docs.clear();docs.update(deepcopy(initial));fixture['versions'].clear();fixture['writes'].clear()
  docs.pop(ref,None)
  docs.pop('wcWardrobeGrants/host~cat-emblem',None)
  page,errors=fixture['page_for'](browser,width,True);fixture['signin'](page,'host')
  fixture['loaded_hub'](page,'Buddy')
  page.wait_for_function("window.wcWardrobeStore?.protectedActive() && window.wcWardrobeStore.currentScope()?.group")
  print('SCOPE',width,page.evaluate('window.wcWardrobeStore.currentScope()'),flush=True)
  page.locator('[data-tab="buddyHome"]').click();page.locator('#wc247bReaders').click()
  page.locator('#wcSocialBody').get_by_role('button',name='Permissions',exact=True).click()
  control=page.locator('#wcWardrobeGroupIcon')
  expect(control).to_be_visible();control.click()
  dialog=page.locator('dialog[data-wc-group-icon]');expect(dialog).to_be_visible()
  expect(dialog.get_by_text('Buddy Read emblem',exact=True)).to_be_visible()
  expect(dialog.get_by_text('No alternate emblems available.',exact=False)).to_be_visible()
  default=dialog.get_by_role('button',name='Default (no custom emblem) · In use',exact=True)
  expect(default).to_be_disabled();expect(default).to_have_attribute('aria-pressed','true')
  assert ref not in docs
  assert dialog.evaluate("(d)=>{const r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&d.scrollWidth<=d.clientWidth+1}")
  assert default.evaluate("(b)=>getComputedStyle(b).backgroundColor!=='rgb(215, 181, 121)'")
  dialog.get_by_role('button',name='Close').click()
  docs['wcWardrobeGrants/host~cat-emblem']={'uid':'host','product':'cat-emblem'}
  control.click();cat=dialog.get_by_role('button',name='Crescent Paw',exact=True);expect(cat).to_be_enabled();cat.click()
  expect(dialog).to_be_hidden();assert docs[ref]['product']=='cat-emblem'
  page.wait_for_function("window.WheelChildIconSelection().group==='cat-emblem'")
  control.click();chosen=dialog.get_by_role('button',name='Crescent Paw · In use',exact=True);expect(chosen).to_be_disabled()
  default=dialog.get_by_role('button',name='Default (no custom emblem)',exact=True);expect(default).to_be_enabled();default.click()
  expect(dialog).to_be_hidden();assert docs[ref]['product']==''
  page.wait_for_function("window.WheelChildIconSelection().group===''");
  # Stale group/account closes a ready dialog without another write.
  control.click();expect(dialog).to_be_visible()
  revision=len([x for x in fixture['writes'] if x==ref])
  page.evaluate("""() => {const store=window.wcWardrobeStore,old=store.currentScope;
    store.currentScope=()=>({...old(),group:'different-group'});document.dispatchEvent(new Event('wc:wardrobe-scope'));
    store.currentScope=old;document.dispatchEvent(new Event('wc:wardrobe-scope'));}""")
  expect(dialog).to_be_hidden()
  assert revision==len([x for x in fixture['writes'] if x==ref])
  control.click();expect(dialog).to_be_visible()
  page.evaluate("""() => {const account=window.wcAccountActions,old=account.getUser;
    account.getUser=()=>({...old(),uid:'different-account'});window.dispatchEvent(new Event('wheelchild:account-hydrated'));
    account.getUser=old;window.dispatchEvent(new Event('wheelchild:account-hydrated'));}""")
  expect(dialog).to_be_hidden()
  assert revision==len([x for x in fixture['writes'] if x==ref])
  # Existing access guard remains: ordinary member cannot get manage control.
  assert page.evaluate("""window.wcWardrobeGroupIconControl({id:'host_buddy',hostId:'other',memberIds:['host'],adminPermissions:{}})===null""")
  # Callback supports prior one-argument consumers; no profile write or reads added by picker.
  assert not any(path.startswith('wcWardrobeProfileIcons/') for path in fixture['writes'])
  assert not errors,errors
  print('PASS',width,'default / owned select / selected state / default reset / member guard',flush=True)
  page.context.close()
 browser.close()
