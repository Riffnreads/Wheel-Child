from pathlib import Path
import json, re, io
from urllib.parse import urlparse,parse_qs,unquote
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
p=Path(__file__).resolve().parent/'check_shared_care_browser.py'
body=p.read_text().split('with sync_playwright() as playwright:')[0]
body=body.replace("(ROOT / path).read_text()", "(ROOT / path.split(chr(63),1)[0]).read_text()")
body=body.replace('    elif operation == "commit":','    elif operation == "delete":\n        docs.pop(value,None);writes.append(value)\n    elif operation == "commit":')
body=body.replace('        elif fixture and url.startswith(tuple(BASE_URL + folder for folder in ("assets/", "scripts/", "styles/"))):', '''        elif url.startswith(BASE_URL + 'scripts/'):
            path=(ROOT/unquote(url[len(BASE_URL):].split('?',1)[0])).resolve()
            if path.is_relative_to(ROOT/'scripts') and path.is_file(): request.fulfill(body=path.read_bytes(),content_type='text/javascript');return
            request.abort();return
        elif url.startswith('https://openlibrary.org/'):
            calls.append(url)
            q=parse_qs(urlparse(url).query); title=q.get('title',q.get('q',['']))[0]
            if urlparse(url).path.endswith('/editions.json'):
                response={'entries':[{'key':'/books/OL10M','title':'Headlights','publishers':['Trade Press'],'publish_date':'2025','covers':[555],'works':[{'key':'/works/OL42W'}]},{'key':'/books/OL11M','title':'Headlights','publishers':['Indie Press'],'publish_date':'2020','covers':[444]}]}
            else: response={'docs':[{'key':'/works/OL4W','title':'Different Title','author_name':['Unrelated Writer'],'cover_i':9},{'key':'/works/OL42W','title':'Headlights','author_name':['Example Writer'],'cover_i':444}]}
            request.fulfill(body=json.dumps(response),content_type='application/json',headers={'Access-Control-Allow-Origin':'*'});return
        elif url.startswith('https://covers.openlibrary.org/'):
            images.append(url);request.fulfill(body=coverbytes,content_type='image/jpeg',headers={'Access-Control-Allow-Origin':'*'});return
        elif fixture and url.startswith(tuple(BASE_URL + folder for folder in ("assets/", "scripts/", "styles/"))):''')
ns={'__file__':str(p)};exec(compile(body.replace('viewport={"width": width, "height": 900}', 'viewport={"width": width, "height": 900}, device_scale_factor=2 if width==390 else 1'),str(p),'exec'),ns)

ns.update(parse_qs=parse_qs,urlparse=urlparse)
# Inject synthetic catalog-only data in fixture, never reach real endpoints.
ns['calls']=[];ns['images']=[];buf=io.BytesIO();im=Image.new('RGB',(300,450),'#73452b');ImageDraw.Draw(im).rectangle((20,20,280,430),outline='#f0e7da',width=3);im.save(buf,format='JPEG');ns['coverbytes']=buf.getvalue()
docs=ns['docs'];storekey='users/host/adventures/main';snapshot=docs[storekey]['snapshot'];reg=json.loads(snapshot[ns['REG']]);solo=next(b for b in reg if b['mode']=='solo');state=json.loads(solo['data'][ns['KEY']]);state['history']=[{'title':'Headlights','author':'Example Write','date':'12/01/2026','wc179Id':'history-1','pages':276,'page':113}];solo['data'][ns['KEY']]=json.dumps(state);snapshot[ns['REG']]=json.dumps(reg)
docs['wcBookCatalogConfig/availability']={'enabled':True,'covers':True}
docs['users/host/profilePreferences/currentReading']={'books':[{'title':'Headlights','author':'Example Write'}],'revision':0,'shared':False}
docs['users/host/profilePreferences/upNext']={'books':[{'title':'Headlights','author':'Example Write'}],'revision':0,'shared':False}
with sync_playwright() as pl:
 b=pl.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--no-proxy-server','--disable-background-networking'])
 for width in (320,390,1280):
  page,errors=ns['page_for'](b,width,True);page.set_default_timeout(9000);ns['signin'](page,'host');page.locator('#wcMusicToggle').click();page.locator('#wcSettingsProfile').click();expect(page.locator('#wcProfileOverlay')).to_be_visible();expect(page.locator('#wc225Solo')).to_be_hidden();expect(page.locator('#wc225Buddy')).to_be_hidden()
  row=page.locator('#wcReaderBooks li',has_text='Headlights');expect(row).to_have_count(1);expect(page.locator('#currentList .wc-cover-dots')).to_have_count(1);expect(page.locator('#wcReaderNextList .wc-cover-dots')).to_have_count(1)
  old=page.evaluate("JSON.parse(localStorage.getItem('wheel-child-companions-v01'))")
  row.get_by_role('button',name='Cover options for Headlights').click();pop=row.locator('.wc-cover-popup');expect(pop).to_be_visible();expect(pop.get_by_role('button',name='Use default cover')).to_be_disabled();pop.get_by_role('button',name='Find cover').click();dialog=page.get_by_role('dialog',name='Find a book cover');expect(dialog).to_be_visible();dialog.locator('[name=author]').fill('Example Writer');dialog.get_by_role('button',name='Search Open Library').click();expect(dialog.get_by_role('button',name='Headlights · Example Writer',exact=True)).to_be_visible();assert dialog.get_by_role('button',name='Search Open Library').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(57, 48, 47)'
  dialog.get_by_role('button',name='Different Title · Unrelated Writer',exact=True).click();expect(dialog).to_contain_text('Catalog: Different Title · Unrelated Writer');dialog.get_by_role('button',name='Back to search results').click();assert not any(k.startswith('wcReaderBookCatalog/') for k in docs)
  dialog.get_by_role('button',name='Headlights · Example Writer',exact=True).click();expect(dialog).to_contain_text('Saved book: Headlights · Example Write');expect(dialog).to_contain_text('Catalog: Headlights · Example Writer');assert not any(k.startswith('wcReaderBookCatalog/') for k in docs);dialog.get_by_role('button',name='Choose edition').click();expect(dialog.get_by_role('button',name='Headlights · Trade Press · 2025 · OL10M')).to_be_visible();dialog.get_by_role('button',name='Headlights · Trade Press · 2025 · OL10M').click();expect(dialog.get_by_role('button',name='Use this cover only')).to_be_visible();dialog.get_by_role('button',name='Use this cover only').click();expect(dialog).to_be_hidden();matches=[v for k,v in docs.items() if k.startswith('wcReaderBookCatalog/host/books/')];assert len(matches)==1 and matches[0]=={'title':'Headlights','author':'Example Write','coverRef':{'kind':'id','id':555,'work':'OL42W','edition':'OL10M'}},matches;assert old==page.evaluate("JSON.parse(localStorage.getItem('wheel-child-companions-v01'))")
  thumbnail=page.locator('#currentList .wc-reader-cover-placeholder img');expect(thumbnail).to_have_attribute('src',re.compile('555-M.jpg'));expect(row.locator('img.wc-book-cover-image')).to_have_attribute('src',re.compile('555-M.jpg'));assert page.evaluate('window.devicePixelRatio')==(2 if width==390 else 1)
  history=row.locator('img.wc-book-cover-image')
  history.scroll_into_view_if_needed()
  assert history.evaluate('async i=>{await i.decode();return i.currentSrc.includes("555-M.jpg") && i.naturalWidth===300 && i.loading==="lazy"}')
  history.evaluate('i=>i.dispatchEvent(new Event("error"))')
  expect(row.locator('.wc-book-cover-fallback')).to_have_count(1)
  assert old==page.evaluate("JSON.parse(localStorage.getItem('wheel-child-companions-v01'))")
  print(width,'#wcReaderBooks M decoded, simulated error placeholder, unchanged identity')
  row.get_by_role('button',name='Cover options for Headlights').click();expect(pop.get_by_role('button',name='Use default cover')).to_be_enabled();pop.get_by_role('button',name='Use default cover').click();expect(pop).to_be_hidden();expect(row.locator('img.wc-book-cover-image')).to_have_count(0);assert not any(k.startswith('wcReaderBookCatalog/') for k in docs)
  assert not errors,errors
  print('ACTUAL ENTRYPOINT PASS',width,'cover owner state, corrected author confirmation, edition, M thumbnail, clear and hidden footer; page errors',errors[:5],flush=True)
  page.context.close()
 b.close()
