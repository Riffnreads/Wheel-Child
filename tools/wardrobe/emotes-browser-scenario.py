import json
import re
from urllib.request import Request, urlopen

def go_scene(page):
    page.locator('#gameShell [data-tab="home"]').click()
    scene = page.locator('[data-panel="home"] .stage')
    scene.scroll_into_view_if_needed()
    expect(page.locator('#wcCompanionEmotes')).to_be_visible()
    return scene

def use(page, label):
    page.locator('#wcCompanionEmotes').click()
    chooser = page.get_by_role('dialog',name='Emotes',exact=True)
    chooser.get_by_role('button',name=label,exact=True).click()
    expect(chooser).to_be_hidden()

def plain_stats(page):
    return [page.locator('#'+key).inner_text() for key in ('xpText','happyText','tokensText','booksText')]

def latest(group):
    uri = 'http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/wcWardrobeSceneEmotes/'+group
    req = Request(uri, headers={'Authorization':'Bearer owner'})
    with urlopen(req,timeout=5) as response:
        return json.load(response)['fields']

with namespace['sync_playwright']() as playwright:
    browser = playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host, reader = namespace['page_for'](browser,1280), namespace['page_for'](browser,390)
    host.emulate_media(reduced_motion='no-preference')
    reader.emulate_media(reduced_motion='reduce')
    for page, user in ((host,'host'),(reader,'reader')):
        account(page,user)
        page.wait_for_function("localStorage.getItem('wc-protected-wallets')==='v1'")
    fixture['open_list'](host,'Buddy')
    target = host.locator('#companionList .wc-save-card',has_text='Fixture Buddy Read')
    target.click()
    host.locator('#enterCompanion').or_(target.locator('..').locator('.wc247g-joined-preview button',has_text='Enter')).filter(visible=True).click()
    fixture['joined_enter'](reader)
    for page in host,reader:
        go_scene(page)
        expect(page.locator('#pet')).to_be_enabled()
        page.evaluate('''() => {
          window.emoteFrames = [];
          new MutationObserver(records => records.forEach(record => [...record.addedNodes].forEach(node => {
            if(node.classList?.contains('wc-emote-scene'))window.emoteFrames.push(node.dataset.emote);
          }))).observe(document.querySelector('[data-panel="home"] .stage'),{childList:true});
        }''')
    reader.locator('#wcCompanionEmotes').click()
    reader.get_by_role('button',name='Browse Shop emotes').click()
    reader_shop = reader.locator('#wcShopScreen')
    expect(reader_shop.locator('.wc-shop-item')).to_have_count(12)
    expect(reader_shop.get_by_role('button',name=re.compile(r'^Buy'))).to_have_count(0)
    expect(reader_shop.get_by_role('button',name='Costumes',exact=True)).to_have_count(0)
    reader.locator('#wcShopBack').click()
    expect(reader.locator('#wcCompanionEmotes')).to_be_focused()
    host.locator('#wcCompanionEmotes').click()
    host.get_by_role('button',name='Browse Shop emotes').click()
    shop = host.locator('#wcShopScreen')
    expect(shop.get_by_role('heading',name='Basic',exact=True)).to_be_visible()
    expect(shop.get_by_role('heading',name='Magical',exact=True)).to_be_visible()
    expect(shop.locator('.wc-shop-item')).to_have_count(12)
    love = shop.locator('.wc-shop-item',has=host.get_by_role('heading',name='Love',exact=True))
    wish = shop.locator('.wc-shop-item',has=host.get_by_role('heading',name='Make a Wish',exact=True))
    love.get_by_role('button',name='Preview').click()
    expect(host.get_by_role('dialog',name='Love')).to_be_visible()
    expect(host.locator('.wc-emote-preview img')).to_have_attribute('src','./assets/Emotes/love.png')
    host.keyboard.press('Escape')
    expect(host.get_by_role('dialog',name='Love')).to_be_hidden()
    expect(shop.locator('#wcShopTokens')).to_have_text('650')
    love.get_by_role('button',name='Buy for 100 tokens').click()
    expect(love.get_by_text('Owned',exact=True)).to_be_visible()
    expect(shop.locator('#wcShopTokens')).to_have_text('550')
    wish.get_by_role('button',name='Buy for 150 tokens').click()
    expect(wish.get_by_text('Owned',exact=True)).to_be_visible()
    expect(shop.locator('#wcShopTokens')).to_have_text('400')
    shop.get_by_role('button',name='Costumes',exact=True).click()
    costume = shop.locator('.wc-shop-item',has_text='Royal Archivist')
    costume.get_by_role('button',name='Buy for 300 tokens').click()
    expect(costume.get_by_text('Owned',exact=True)).to_be_visible()
    expect(shop.locator('#wcShopTokens')).to_have_text('100')
    host.locator('#wcShopBack').click()
    go_scene(host)
    host.locator('#companionEditOpen').click()
    editor = host.locator('#companionEditOverlay')
    editor.get_by_role('button',name='Royal Archivist',exact=True).click()
    editor.get_by_role('button',name='Equip',exact=True).click()
    expect(editor.get_by_text('Equipped',exact=True)).to_be_visible()
    editor.get_by_role('button',name='Close',exact=True).click()
    for page in host,reader:
        expect(page.locator('#petPlaceholder img')).to_have_attribute('srcset',re.compile('royal-archivist'))
    baseline = [plain_stats(page) for page in (host,reader)]

    group = host.evaluate('window.wcWardrobeStore.currentScope().group')
    use(host,'Make a Wish')
    for page in host,reader:
        layer = page.locator('.wc-emote-scene[data-emote="make-a-wish"]')
        expect(layer).to_be_visible()
        assert layer.evaluate("""layer => {
          const rect = layer.getBoundingClientRect(), parent = layer.parentElement.getBoundingClientRect();
          const button = layer.parentElement.querySelector('#wcCompanionEmotes').getBoundingClientRect();
          return rect.left >= parent.left && rect.right <= parent.right && rect.bottom <= parent.bottom &&
            rect.top >= button.bottom && getComputedStyle(layer).pointerEvents === 'none';
        }""")
        assert layer.locator('i').count() <= 8
    assert reader.locator('.wc-emote-scene i').count() == 0
    assert host.locator('.wc-emote-scene i').count() > 0
    assert host.evaluate('window.emoteFrames') == ['make-a-wish']
    assert reader.evaluate('window.emoteFrames') == ['make-a-wish']
    for page,filename in ((reader,'emote-phone-reduced.png'),(host,'emote-desktop-active.png')):
        layer = page.locator('.wc-emote-scene[data-emote="make-a-wish"]')
        layer.evaluate('''async node => {
          await node.querySelector('img').decode();
          for (const animation of node.getAnimations({subtree:true})) {
            animation.pause();
            animation.currentTime = 800;
          }
        }''')
        layer.locator('..').screenshot(path=str(preview/filename),animations='allow')
        layer.evaluate("node=>node.getAnimations({subtree:true}).forEach(animation=>animation.play())")
    assert latest(group)['product']['stringValue'] == 'make-a-wish'
    for page, stats in zip((host,reader),baseline):
        assert plain_stats(page)==stats
    for page in host,reader:
        expect(page.locator('.wc-emote-scene')).to_have_count(0)

    use(reader,'Love')
    expect(host.locator('.wc-emote-scene[data-emote="love"]')).to_be_visible()
    expect(reader.locator('.wc-emote-scene[data-emote="love"]')).to_be_visible()
    assert host.evaluate('window.emoteFrames') == ['make-a-wish','love']
    assert reader.evaluate('window.emoteFrames') == ['make-a-wish','love']
    reader.locator('#gameShell [data-tab="library"]').click()
    expect(reader.locator('.wc-emote-scene')).to_have_count(0)
    expect(reader.locator('#wcCompanionEmotes')).to_be_hidden()
    host.wait_for_timeout(1100)
    use(host,'Love')
    expect(host.locator('.wc-emote-scene[data-emote="love"]')).to_be_visible()
    go_scene(reader)
    expect(reader.locator('.wc-emote-scene')).to_have_count(0)
    assert reader.evaluate('window.emoteFrames') == ['make-a-wish','love']

    host.locator('#returnMenu').click()
    host.locator('#showStartReading').click()
    host.locator('#startSoloAdventure').click()
    host.locator('#newPetName').fill('Solo Emotes')
    host.locator('#createCompanion').click()
    go_scene(host)
    saved_event = latest(group)['id']
    solo = plain_stats(host)
    use(host,'Love')
    expect(host.locator('.wc-emote-scene[data-emote="love"]')).to_be_visible()
    assert latest(group)['id'] == saved_event
    assert plain_stats(host)==solo
    for width in (320,375,414):
        host.set_viewport_size({'width':width,'height':830})
        go_scene(host)
        host.locator('#wcCompanionEmotes').click()
        dialog = host.get_by_role('dialog',name='Emotes',exact=True)
        expect(dialog.get_by_role('button',name='Love',exact=True)).to_be_visible()
        assert dialog.evaluate("element=>element.getBoundingClientRect().width<=innerWidth")
        host.keyboard.press('Escape')
        expect(dialog).to_be_hidden()
    assert not namespace['page_errors'],namespace['page_errors']
    print('Paired 1280/390 actual app: preview; 100/150 Shop purchases; equipped 300-token costume; both emote directions; sender once; no away replay; Solo own grants without shared write or reward. Picker passed 320/375/414 and Escape.',flush=True)
    browser.close()
