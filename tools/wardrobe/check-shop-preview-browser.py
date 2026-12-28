"""Paired Auth/Firestore emulator coverage for stage-safe Shop previews."""
from pathlib import Path
import hashlib
import json
import os
import sys
from urllib.request import Request,urlopen

root=Path(__file__).resolve().parents[2]
fixture_path=root/'tools/check_library_hub_refresh_browser.py'
rules=Path(sys.argv[3])
prefix=fixture_path.read_text().split("with ns['sync_playwright']() as playwright:")[0]
prefix=prefix.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',hashlib.sha256(rules.read_bytes()).hexdigest())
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
from urllib.error import HTTPError
from PIL import Image

stage_counts=dict(cat=3,otter=3,wolf=3,griffin=3,dragon=4,phoenix=4,leviathan=5,behemoth=5)
poses=['idle','blink','pet','play','feed']
manifests=[json.loads((root/'assets/Costumes'/name).read_text())
    for name in ('manifest.json','manifest-collection-ii.json')]
for catalog in manifests:
    for species, set_item in catalog['sets'].items():
        assert set(map(int,set_item['stages']))==set(range(1,stage_counts[species]+1))
        for stage, frames in set_item['stages'].items():
            for pose in poses:
                path=frames[pose]
                assert path==f'assets/Costumes/{species}/{set_item["id"]}/stage-{stage}/{pose}.png'
                data=(root/path).read_bytes()
                assert data[:16]==b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'
                assert data[16:24]==b'\x00\x00\x02\x00\x00\x00\x02\x00'
                with Image.open(root/path) as asset:
                    assert asset.mode=='RGBA'
                    asset.verify()

# Real account hydration and owned-adventure registry on the emulator only.
def seed_solo(owner,species,stage,token_count,title,all_forms=False):
    ref='users/'+owner+'/adventures/main'
    payload=document(ref)
    snapshot=payload['snapshot']['mapValue']['fields']
    registry=json.loads(snapshot['wheel-child-companions-v01']['stringValue'])
    record=next((entry for entry in registry if entry.get('id')=='solo'),None)
    if record is None:
        record={'id':'solo','mode':'solo','group':'Fixture Solo','name':'Reader','species':species,'data':{}}
        registry.append(record)
    record['species']=species
    record['group']=title
    state=json.loads(record['data'].get('wheel-child-prototype-v01','{}'))
    state.update(tokens=token_count,happinessEvolutionUnlocked=stage-1,
        activeCreatureId='otter' if species=='otter' else 'cat',companionName='Fixture Companion',
        books=12,eligibleReads=15,actualBooks=15,otterEvolvedStage=stage-1 if species=='otter' else 0)
    state['creatures']=[{'id':state['activeCreatureId'],'species':species,'name':'Fixture Companion'}]
    if all_forms:
        state['creatures']+= [
            {'id':'after-'+kind,'species':kind,'happinessEvolutionUnlocked':count-1}
            for kind,count in stage_counts.items() if kind!=species
        ]
    record['data']['wheel-child-prototype-v01']=json.dumps(state)
    snapshot['wheel-child-companions-v01']={'stringValue':json.dumps(registry)}
    payload['snapshot']={'mapValue':{'fields':snapshot}}
    body=json.dumps({'fields':payload}).encode()
    with urlopen(Request(base+ref,data=body,method='PATCH',headers={'Authorization':'Bearer owner','Content-Type':'application/json'}),timeout=5) as response:
        assert response.status==200

reader_id=ns['ids']['reader']
seed_solo(uid,'otter',3,20,'River Stage Fixture',True)
seed_solo(reader_id,'cat',1,7,'Locked Stage Fixture')
document('wcWardrobeSettings/cutover',{'enabled':False,'enroll':False,'purchases':False})

def enter(page,user,title):
    kit['account'](page,user)
    fixture['open_list'](page,'Solo')
    page.locator('#companionList .wc-save-card',has_text=title).click()
    page.locator('#enterCompanion').click()

def open_shop(page):
    page.locator('#companionShop').click()
    shop=page.locator('#wcShopScreen')
    expect(shop).to_be_visible()
    return shop

def card(shop,name):
    return shop.locator('.wc-shop-item').filter(has_text=name)

def source(image,file):
    expect(image).to_have_attribute('src','./'+file)
    assert image.evaluate("async image=>{await image.decode();return image.naturalWidth===512&&image.naturalHeight===512}")

def actions_in_preview(page,editor,item,stage):
    image=editor.locator('#wcWardrobePreview img')
    for pose in ('idle','pet','play','feed'):
        if pose!='idle':
            editor.get_by_role('button',name='Preview '+pose.capitalize()).click()
        source(image,item['stages'][str(stage)][pose])
    # Blink timing is intentionally randomized and tested for the River cases.
    return image

def assert_banner(page,shop,width):
    shop.get_by_role('button',name='Banners',exact=True).click()
    banner=card(shop,'Dragonfire')
    expect(banner).to_be_visible()
    art=banner.locator('img')
    dimensions=art.evaluate("async image=>{await image.decode();const rect=image.getBoundingClientRect();return [rect.width,rect.height,image.naturalWidth,image.naturalHeight]}")
    assert dimensions[0]>200 and abs(dimensions[0]/dimensions[1]-dimensions[2]/dimensions[3])<.05,dimensions
    grid=shop.locator('#wcShopGrid')
    columns=grid.evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length")
    assert columns==(2 if width>=540 else 1),columns
    banner.get_by_role('button',name='Preview',exact=True).click()
    editor=page.locator('#companionEditOverlay')
    expect(editor.locator('.wc-banner-preview-name')).to_have_text('River Stage Fixture')
    geometry=editor.locator('#wcWardrobePreview').evaluate("""async stage=>{
      const art=stage.querySelector('img');await art.decode();
      const image=art.getBoundingClientRect(),scene=stage.getBoundingClientRect();
      const title=stage.querySelector('.wc-banner-preview-name').getBoundingClientRect();
      return [image.width/scene.width,image.width/image.height,art.naturalWidth/art.naturalHeight,
        Math.abs((title.left+title.right-image.left-image.right)/2),scene.height/image.height];
    }""")
    assert .88<=geometry[0]<=.92 and abs(geometry[1]-geometry[2])<.05 and geometry[3]<2 and geometry[4]<1.2,geometry
    expect(editor.get_by_role('button',name='Equip',exact=True)).to_have_count(0)
    editor.screenshot(path=str(preview/f'shop-banner-{width}.png'))
    editor.get_by_role('button',name='Close',exact=True).click()

if os.environ.get('WC_TEST_OWNED_ONLY')=='1':
    document('wcWardrobeSettings/cutover',{'enabled':True,'enroll':True,'purchases':False})
    document(wallet,{'uid':uid,'group':'','opening':20,'earned':0,'spent':0,'revision':0,'source':'','product':'','stage':'closed'})
    document(wallet+'/soloAdventures/solo',{'creature':'otter','stage':'active','provenance':'grandfathered'})
    document(wallet+'/sources/solo~otter',{'xp':97,'species':'otter','care':{'pet':0,'play':0,'feed':0}})
    document('wcWardrobeGrants/'+uid+'~river-court',{'uid':uid,'product':'river-court'})
    document('wcWardrobeGrants/'+uid+'~lilypond-haven',{'uid':uid,'product':'lilypond-haven'})
    document(wallet+'/appearance/solo~otter',{'species':'otter','costume':'','backdrop':'lilypond-haven'})
    with ns['sync_playwright']() as playwright:
        browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
        page=ns['page_for'](browser,390)
        enter(page,'host','River Stage Fixture')
        page.wait_for_function("localStorage.getItem('wc-protected-wallets')==='v1'")
        shop=open_shop(page)
        owned=card(shop,'River Court')
        expect(owned.get_by_text('Owned',exact=True)).to_be_visible()
        assert 'lilypond-haven.webp' in owned.locator('.wc-shop-art').evaluate('el=>getComputedStyle(el).backgroundImage')
        owned.get_by_role('button',name='Preview',exact=True).click()
        editor=page.locator('#companionEditOverlay')
        expect(editor.get_by_role('button',name='Equip',exact=True)).to_be_visible()
        assert 'lilypond-haven.webp' in editor.locator('#wcWardrobePreview').evaluate('el=>getComputedStyle(el).backgroundImage')
        editor.get_by_role('button',name='Equip',exact=True).click()
        expect(editor.get_by_text('Equipped',exact=True)).to_be_visible()
        assert document(wallet+'/appearance/solo~otter')['costume']['stringValue']=='river-court'
        editor.get_by_role('button',name='Close',exact=True).click()
        expect(shop.locator('#wcShopTokens')).to_have_text('20')
        expect(shop.get_by_role('button',name='Buy for',exact=False)).to_have_count(0)
        assert document(wallet)['earned']['integerValue']=='0' and document(wallet)['spent']['integerValue']=='0'
        page.locator('#wcShopBack').click()
        expect(page.locator('#petPlaceholder img')).to_have_attribute('srcset','./assets/Costumes/otter/river-court/stage-3/idle.png')
        page.locator('#companionEditOpen').click()
        source(editor.locator('#wcWardrobePreview img'),manifests[0]['sets']['otter']['stages']['3']['idle'])
        browser.close()
    print('Protected owned River Court equipped with compatible backdrop in actual app. Original wallet stayed closed at 20, no new reward, and purchases stayed off.',flush=True)
    sys.exit(0)

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    for width in (1280,390):
        page=ns['page_for'](browser,width)
        enter(page,'host','River Stage Fixture')
        expect(page.locator('#speciesDisplay')).to_have_text('River Guardian · Stage 3')
        shop=open_shop(page)
        expect(shop.locator('#wcShopTokens')).to_have_text('20')
        expect(shop.get_by_role('button',name='Stage 3',exact=True)).to_have_attribute('aria-pressed','true')
        for catalog in [] if os.environ.get('WC_SHOP_DEBUG') else manifests:
            item=catalog['sets']['otter']
            tile=card(shop,item['displayName'])
            source(tile.locator('img'),item['stages']['3']['idle'])
            tile.get_by_role('button',name='Preview',exact=True).click()
            editor=page.locator('#companionEditOverlay')
            source(editor.locator('#wcWardrobePreview img'),item['stages']['3']['idle'])
            if width==1280:
                blink=editor.locator('#wcWardrobePreview img')
                editor.locator('#wcWardrobePreview').evaluate('''scene=>{
                  window.fixturePreviewFrames=[];
                  new MutationObserver(()=>window.fixturePreviewFrames.push(scene.querySelector('img')?.getAttribute('src')))
                    .observe(scene,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
                }''')
                page.emulate_media(reduced_motion='no-preference')
                page.wait_for_function("(path)=>window.fixturePreviewFrames.includes(path)",
                    arg='./'+item['stages']['3']['blink'],timeout=9000)
                page.emulate_media(reduced_motion='reduce')
                expect(blink).to_have_attribute('src','./'+item['stages']['3']['idle'])
            actions_in_preview(page,editor,item,3)
            editor.screenshot(path=str(preview/f'shop-otter-{item["id"]}-{width}.png'))
            editor.get_by_role('button',name='Close',exact=True).click()
        for species,count in ({'cat':1} if os.environ.get('WC_SHOP_DEBUG') else stage_counts).items():
            shop.locator('#wcShopSpecies').select_option(species)
            for stage in range(1,count+1):
                shop.get_by_role('button',name=f'Stage {stage}',exact=True).click()
                for catalog in manifests:
                    item=catalog['sets'][species]
                    tile=card(shop,item['displayName'])
                    source(tile.locator('img'),item['stages'][str(stage)]['idle'])
                    if width==1280:
                        tile.get_by_role('button',name='Preview',exact=True).click()
                        editor=page.locator('#companionEditOverlay')
                        expect(editor).to_be_visible()
                        expect(editor.locator('#companionEditTitle')).to_have_text(item['displayName'])
                        try:
                            actions_in_preview(page,editor,item,stage)
                        except Exception:
                            print('Preview diagnostic:',ns['page_errors'],editor.locator('#companionEditTitle').text_content(),stage,item['id'], flush=True)
                            raise
                        editor.get_by_role('button',name='Close',exact=True).click()
                        expect(editor).not_to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if os.environ.get('WC_SHOP_DEBUG'):
            sys.exit(0)
        print(f'{width}px: both collections rendered cards at all 30 forms'+
            (' and all three active preview reactions.' if width==1280 else '.'),flush=True)
        shop.locator('#wcShopSpecies').select_option('cat')
        tile=card(shop,'Starlit Sorcerer')
        assert 'GroundedEnvironments/defaults/cat.webp' in tile.locator('.wc-shop-art').evaluate('el=>getComputedStyle(el).backgroundImage')
        tile.get_by_role('button',name='Preview',exact=True).click()
        editor=page.locator('#companionEditOverlay')
        scene=editor.locator('#wcWardrobePreview')
        assert 'GroundedEnvironments/defaults/cat.webp' in scene.evaluate('el=>getComputedStyle(el).backgroundImage')
        editor.get_by_role('button',name='Close',exact=True).click()
        assert_banner(page,shop,width)
        expect(shop.get_by_role('button',name='Buy for',exact=False)).to_have_count(0)
        shop.locator('#wcShopBack').click()
        page.locator('#companionEditOpen').click()
        editor=page.locator('#companionEditOverlay')
        expect(editor.get_by_role('button',name='Stage 3',exact=True)).to_have_attribute('aria-pressed','true')
        expect(editor.get_by_role('button',name='Effects',exact=True)).to_have_count(0)
        expect(editor.get_by_role('heading',name='Effects')).to_have_count(0)
        editor.get_by_role('button',name='Close',exact=True).click()
        expect(page.locator('#speciesDisplay')).to_have_text('River Guardian · Stage 3')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.context.close()

    guest=ns['page_for'](browser,390)
    enter(guest,'reader','Locked Stage Fixture')
    shop=open_shop(guest)
    shop.locator('#wcShopSpecies').select_option('otter')
    expect(shop.get_by_role('button',name='Stage 2 · Locked',exact=True)).to_be_disabled()
    expect(shop.get_by_role('button',name='Stage 3 · Locked',exact=True)).to_be_disabled()
    expect(shop.get_by_role('button',name='Stage 1',exact=True)).to_have_attribute('aria-pressed','true')
    tile=card(shop,'River Court')
    source(tile.locator('img'),manifests[0]['sets']['otter']['stages']['1']['idle'])
    tile.get_by_role('button',name='Preview',exact=True).click()
    editor=guest.locator('#companionEditOverlay')
    expect(editor.get_by_role('button',name='Stage 3 · Locked',exact=True)).to_be_disabled()
    assert not guest.locator('#wcShopScreen img[src*="otter/river-court/stage-3/"]').count()
    expect(guest.locator('#wcShopTokens')).to_have_text('7')
    assert not ns['page_errors'],ns['page_errors']
    for account in (uid,reader_id):
        try: document('wcWardrobeWallets/s~'+account)
        except HTTPError as error: assert error.code==404
        else: raise AssertionError('Play-only browsing created a wallet')
    browser.close()
print('Stage 3 River Court and Wayfarer real thumbnails/modal/care/blink; stage spoiler locks, banner geometry, compatible backgrounds, unchanged active form, no buys or new wallet records.',flush=True)
