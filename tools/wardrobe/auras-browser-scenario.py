import json
import re
from urllib.request import Request, urlopen

def go_scene(page):
    page.locator('#gameShell [data-tab="home"]').click()
    scene=page.locator('[data-panel="home"] .stage')
    scene.scroll_into_view_if_needed()
    return scene

def equip(page,label):
    page.locator('#companionEditOpen').click()
    editor=page.locator('#companionEditOverlay')
    editor.get_by_role('button',name=label,exact=True).click()
    editor.get_by_role('button',name='Equip',exact=True).click()
    expect(editor.get_by_text('Equipped',exact=True)).to_be_visible()
    editor.get_by_role('button',name='Close',exact=True).click()

def buy(page,shop,label,amount,balance):
    row=shop.locator('.wc-shop-item',has=page.get_by_role('heading',name=label,exact=True))
    row.get_by_role('button',name=f'Buy for {amount} tokens').click()
    expect(row.get_by_text('Owned',exact=True)).to_be_visible()
    expect(shop.locator('#wcShopTokens')).to_have_text(str(balance))

with namespace['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host,reader=namespace['page_for'](browser,1280),namespace['page_for'](browser,390)
    host.emulate_media(reduced_motion='no-preference')
    for page,user in ((host,'host'),(reader,'reader')):
        account(page,user)
        page.wait_for_function("localStorage.getItem('wc-protected-wallets')==='v1'")
    fixture['open_list'](host,'Buddy')
    target=host.locator('#companionList .wc-save-card',has_text='Fixture Buddy Read')
    target.click()
    host.locator('#enterCompanion').or_(target.locator('..').locator('.wc247g-joined-preview button',has_text='Enter')).filter(visible=True).click()
    fixture['joined_enter'](reader)
    go_scene(host)
    go_scene(reader)
    host.wait_for_function('Boolean(window.wcWardrobeStore.currentScope()?.group)')
    group_id=host.evaluate('window.wcWardrobeStore.currentScope().group')
    title = 'Twenty Five Letters Here!'
    assert len(title) == 25
    host.locator('#editBuddyGroup').click()
    host.locator('#buddyGroupInput').fill(title)
    host.locator('#saveBuddyGroup').click()
    # The original locally owned title editor saves locally. Seed the matching
    # shared title in the emulator to compare the same accepted adventure.
    api='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
    group_request=Request(api+'wcGroups/'+group_id+'?updateMask.fieldPaths=name',method='PATCH',
        headers={'Authorization':'Bearer owner','Content-Type':'application/json'},
        data=json.dumps({'fields':{'name':{'stringValue':title}}}).encode())
    with urlopen(group_request,timeout=5) as response:
        assert response.status==200
    for page in (host,reader):
        expect(page.locator('#activeBuddyGroupName')).to_have_text(title)
    host_stage=go_scene(host)
    reader_stage=go_scene(reader)
    host.locator('#companionShop').click()
    shop=host.locator('#wcShopScreen')
    expect(shop.locator('#wcShopTokens')).to_have_text('1000')
    buy(host,shop,'Royal Archivist',300,700)
    shop.get_by_role('button',name='Backdrops',exact=True).click()
    buy(host,shop,'Moonlit Orangerie',200,500)
    shop.get_by_role('button',name='Emotes',exact=True).click()
    buy(host,shop,'Love',100,400)
    shop.get_by_role('button',name='Auras',exact=True).click()
    expect(shop.locator('.wc-shop-item')).to_have_count(9)
    buy(host,shop,'Arcane Violet',150,250)
    shop.get_by_role('button',name='Banners',exact=True).click()
    expect(shop.locator('.wc-shop-item')).to_have_count(9)
    assets=shop.locator('.wc-shop-item img')
    expect(assets).to_have_count(8)
    assets.evaluate_all('''async items => Promise.all(items.map(item=>item.decode())).then(()=>{
      if(items.some(item=>item.naturalWidth!==880||item.naturalHeight!==220))throw Error('Banner preview dimensions');
    })''')
    buy(host,shop,'Enchanted Library',150,100)
    host.locator('#wcShopBack').click()
    go_scene(host)
    for entry in ['Royal Archivist','Moonlit Orangerie','Arcane Violet']:
        equip(host,entry)
    anchors = [page.locator('#gameShell .tabbar').bounding_box()['y'] for page in (host,reader)]
    equip(host,'Enchanted Library')
    for page,anchor in zip((host,reader),anchors):
        heading=page.locator('#gameShell .buddy-group-heading')
        expect(heading).to_have_attribute('data-banner','enchanted-library')
        image_url=heading.evaluate('''el=>getComputedStyle(el,'::before').backgroundImage''')
        assert '/assets/Banners/enchanted-library.webp' in image_url and '/styles/assets/' not in image_url,image_url
        assert abs(page.locator('#gameShell .tabbar').bounding_box()['y']-anchor) <= 1
        expect(page.locator('#activeBuddyGroupName')).to_have_attribute('title',title)
        expect(page.locator('.stage [data-aura="arcane-violet"]')).to_be_visible()
        expect(page.locator('.stage[data-wc-fantasy-backdrop="moonlit-orangerie"]')).to_be_visible()
        expect(page.locator('#petPlaceholder img')).to_have_attribute('srcset',re.compile('royal-archivist'))
        assert page.locator('.stage .wc-aura-ring').evaluate('el=>getComputedStyle(el).pointerEvents==="none"')
    expect(reader_stage.locator('.wc-aura-ring')).to_have_attribute('data-running','false')
    expect(host_stage.locator('.wc-aura-ring')).to_have_attribute('data-running','true')
    host.locator('#wcCompanionEmotes').click()
    host.get_by_role('dialog',name='Emotes',exact=True).get_by_role('button',name='Love',exact=True).click()
    expect(reader_stage.locator('.wc-emote-scene[data-emote="love"]')).to_be_visible()
    reader.locator('#pet').click()
    expect(reader.locator('#petPlaceholder img')).to_have_attribute('srcset',re.compile('royal-archivist/stage-1/pet.png'))
    expect(reader_stage.locator('[data-aura="arcane-violet"]')).to_be_visible()
    host_stage.screenshot(path=str(preview/'aura-buddy-desktop.png'),animations='allow')
    reader_stage.screenshot(path=str(preview/'aura-buddy-phone.png'),animations='allow')
    for width in (320,390,414):
        reader.set_viewport_size({'width':width,'height':900})
        heading=reader.locator('#gameShell .buddy-group-heading')
        placement=heading.evaluate('''el => {
          const nodes=[...el.children].filter(node=>node.getClientRects().length);
          const boxes=nodes.map(node=>node.getBoundingClientRect());
          const r=el.getBoundingClientRect();
          const left=Math.min(...boxes.map(box=>box.left)), right=Math.max(...boxes.map(box=>box.right));
          return {left,right,containerLeft:r.left,containerRight:r.right,display:getComputedStyle(el).display,
            nodes:nodes.map(node=>[node.id,node.getBoundingClientRect().toJSON()])};
        }''')
        assert placement['left']>=placement['containerLeft']-1 and placement['right']<=placement['containerRight']+1,placement
        assert abs(placement['left']+placement['right']-placement['containerLeft']-placement['containerRight'])<=4,placement
    reader.set_viewport_size({'width':390,'height':900})
    reader.locator('#gameShell .buddy-group-heading').screenshot(path=str(preview/'banner-buddy-phone.png'))
    host.locator('#gameShell .buddy-group-heading').screenshot(path=str(preview/'banner-buddy-desktop.png'))
    host.locator('#gameShell [data-tab="library"]').click()
    expect(host_stage.locator('.wc-aura-ring')).to_have_attribute('data-running','false')
    go_scene(host)
    expect(host_stage.locator('.wc-aura-ring')).to_have_attribute('data-running','true')
    equip(host,'No Aura')
    expect(reader_stage.locator('.wc-aura-ring')).to_have_count(0)
    expect(reader.locator('#petPlaceholder img')).to_have_attribute('srcset',re.compile('royal-archivist'))
    expect(reader_stage).to_have_attribute('data-wc-fantasy-backdrop','moonlit-orangerie')
    equip(host,'Arcane Violet')
    reader.locator('#returnMenu').click()
    fixture['open_list'](reader,'Buddy')
    reader.locator('#companionList .wc-save-card',has_text=title).click()
    reader.locator('.wc247g-joined-preview .wc-joined-enterCompanion').click()
    go_scene(reader)
    expect(reader_stage.locator('[data-aura="arcane-violet"]')).to_be_visible()
    expect(reader.locator('#gameShell .buddy-group-heading')).to_have_attribute('data-banner','enchanted-library')
    host.locator('#returnMenu').click()
    host.locator('#showStartReading').click()
    host.locator('#startSoloAdventure').click()
    host.locator('#newPetName').fill('Solo without an aura')
    host.locator('#createCompanion').click()
    go_scene(host)
    host.wait_for_function("window.wcWardrobeVisibleBalance?.()===0")
    expect(host_stage.locator('.wc-aura-ring')).to_have_count(0)
    equip(host,'Arcane Violet')
    expect(host_stage.locator('[data-aura="arcane-violet"]')).to_be_visible()
    expect(host.locator('#tokensText')).to_have_text('0')
    expect(host.locator('#gameShell .buddy-group-heading')).not_to_have_attribute('data-banner','enchanted-library')
    # Seed a reviewed opening only inside the official loopback emulator, then
    # use the application UI and real rules for the separate Solo purchase.
    solo_id=host.evaluate('window.wcWardrobeStore.currentScope().id')
    api='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
    request=Request(api+'wcWardrobeWallets/'+solo_id+'?updateMask.fieldPaths=opening',method='PATCH',
        headers={'Authorization':'Bearer owner','Content-Type':'application/json'},
        data=json.dumps({'fields':{'opening':{'integerValue':'200'}}}).encode())
    with urlopen(request,timeout=5) as response:
        assert response.status==200
    expect(host.locator('#tokensText')).to_have_text('200')
    host.locator('#companionShop').click()
    host.locator('#wcShopScreen').get_by_role('button',name='Banners',exact=True).click()
    buy(host,host.locator('#wcShopScreen'),'Dragonfire',150,50)
    host.locator('#wcShopBack').click()
    go_scene(host)
    equip(host,'Dragonfire')
    expect(host.locator('#gameShell .buddy-group-heading')).to_have_attribute('data-banner','dragonfire')
    expect(reader.locator('#gameShell .buddy-group-heading')).to_have_attribute('data-banner','enchanted-library')
    equip(host,'Default Header')
    expect(host.locator('#gameShell .buddy-group-heading')).not_to_have_attribute('data-banner','dragonfire')
    equip(host,'No Aura')
    expect(host_stage.locator('.wc-aura-ring')).to_have_count(0)
    expect(reader_stage.locator('[data-aura="arcane-violet"]')).to_be_visible()
    assert not namespace['page_errors'],namespace['page_errors']
    print('Paired 1280/390: real 150-token aura and banner purchases, shared equip and reopen, independent Solo banner purchase/reset, 25-character title at 320/390/414, aura/costume/backdrop/emote/care overlap and offscreen/reduced-motion pause.',flush=True)
    browser.close()
