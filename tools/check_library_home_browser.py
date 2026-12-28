"""Review the signed-in Library Home at desktop and phone widths with local Firebase."""
from pathlib import Path
import sys
import tempfile

if len(sys.argv)!=5:
    raise SystemExit('Usage: python tools/check_library_home_browser.py BROWSER_KIT NODE_MODULES COMPLETE_292_RULES PREVIEWS')
runner, modules, rules, preview = (Path(arg).resolve() for arg in sys.argv[1:])
root=Path(__file__).resolve().parents[1]
prefix, boundary, _ = runner.read_text().partition('with sync_playwright() as p:')
assert boundary
prefix=prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                      'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6')
seed=(root/'tools/seed_shared_reading_emulators.cjs').read_text()
seed=seed.replace("      await setDoc(doc(db,'wcGroups',id,'companion','current'),", """      const inviteGroup=ids.host+'_notice';
      await setDoc(doc(db,'wcGroups',inviteGroup),{name:'Library Club',hostId:ids.host,memberIds:[ids.host]});
      await setDoc(doc(db,'wcBuddyInvites',inviteGroup+'_'+ids.reader),{groupId:inviteGroup,groupName:'Library Club',
        fromId:ids.host,toId:ids.reader,status:'pending',createdAt:Timestamp.now()});
      await setDoc(doc(db,'wcGroups',id,'companion','current'),""",1)
with tempfile.TemporaryDirectory(prefix='wc-library-home-seed-') as temp:
    seed_path=Path(temp)/'seed.cjs'
    seed_path.write_text(seed)
    source='seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")'
    prefix=prefix.replace(source,f'seed_script=Path({str(seed_path)!r})')
    namespace={'__file__':str(runner)}
    sys.argv=[str(runner),str(root),str(modules),str(rules)]
    exec(compile(prefix,str(runner),'exec'),namespace)

expect, fixture = namespace['expect'], namespace['ns']
expect.set_options(timeout=25000)
preview.mkdir(parents=True,exist_ok=True)

def account(page, user):
    page.set_default_timeout(30000)
    page.wait_for_function('Boolean(window.wcFirebase?.auth)')
    page.locator('#wcAuthEmail').fill(user+'@fixture.test')
    page.locator('#wcAuthPassword').fill('fixture-password')
    page.locator('#wcAuthSubmit').click()
    expect(page.locator('#wcAccountGate')).to_be_hidden(timeout=30000)
    expect(page.locator('#wcSignedInAs')).to_have_text('Signed in as: '+user)
    if page.locator('#returnMenu').is_visible():
        page.locator('#returnMenu').click()
    expect(page.locator('#menuLanding')).to_be_visible()

def click_target(page, selector):
    control=page.locator(selector)
    expect(control).to_be_visible()
    assert control.evaluate('''element => {
        const r = element.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return r.width>0 && r.height>0 && element.contains(hit);
    }'''),selector

def assert_landing(page,width):
    image='library-tall.webp' if width<600 else 'library-wide.webp'
    assert page.locator('#menuLanding').evaluate('(el) => getComputedStyle(el).backgroundImage').endswith(image+'")')
    assert page.locator('#menuLanding .menu-brand').evaluate(
        "(el) => getComputedStyle(el,'::before').backgroundImage").endswith('library-compass.svg")')
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    for control in ('#showStartReading','#showExisting','#wcMusicToggle'):
        click_target(page,control)
    expect(page.locator('#showJoin')).to_be_disabled()
    main=page.locator('#showExisting').bounding_box()
    dock=page.locator('#wcSignedInAs').bounding_box()
    assert main['y']+main['height']<dock['y'],(main,dock)

def profile(page):
    page.locator('#wcMusicToggle').click()
    page.locator('#wcSettingsProfile').click()
    expect(page.locator('#wcProfileOverlay')).to_be_visible()

with namespace['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    for width,height in ((1280,900),(390,844)):
        page=namespace['page_for'](browser,width)
        page.set_viewport_size({'width':width,'height':height})
        account(page,'reader')
        assert_landing(page,width)
        # Restore the synthetic unread badge for each isolated context.
        click_target(page,'#wc291InviteDock')
        expect(page.locator('#wc291InviteDock .wc291-invite-count')).to_have_text('1')
        page.screenshot(path=str(preview/f'library-home-{width}.png'),animations='disabled')
        page.locator('#wc291InviteDock').click()
        expect(page.locator('#wcSocialHeading')).to_have_text('Buddy Read Invites')
        expect(page.locator('#wc291InviteList')).to_contain_text('Library Club')
        page.locator('#wcSocialBody').get_by_role('button',name='← Back',exact=True).click()
        expect(page.locator('#menuLanding')).to_be_visible()
        profile(page)
        page.locator('#wc225Solo').click()
        expect(page.locator('#adventureListTitle')).to_have_text('Your Solo Adventures')
        expect(page.get_by_text('No saved adventures yet',exact=True)).to_be_visible()
        page.get_by_role('button',name='← Back to Profile',exact=True).click()
        expect(page.locator('#wc225Solo')).to_be_focused()
        page.locator('#wc225Buddy').click()
        expect(page.locator('#adventureListTitle')).to_have_text('Your Buddy Reads')
        page.get_by_role('button',name='← Back to Profile',exact=True).click()
        expect(page.locator('#wc225Buddy')).to_be_focused()
        page.locator('#wcProfileClose').click()
        if page.locator('#existingPanel').is_visible():
            page.locator('#backToAdventures').click()
        if page.locator('#adventuresPanel').is_visible():
            page.locator('#adventuresPanel [data-menu-back]').click()
        fixture['joined_enter'](page)
        expect(page.locator('#companionName')).to_have_text('Princess Donut')
        page.locator('#gameShell [data-tab="wheel"]').click()
        expect(page.locator('#gameShell [data-panel="wheel"]')).to_be_visible()
        page.locator('#returnMenu').click()
        assert_landing(page,width)
        page.locator('#wcMusicToggle').click()
        page.locator('#wcSettingsSignOut').click()
        with page.expect_navigation(wait_until='load'):
            page.locator('#wc244Dialog').get_by_role('button',name='Continue',exact=True).click()
        expect(page.locator('#wcAccountGate')).to_be_visible()
        account(page,'host')
        expect(page.locator('#wc291InviteDock')).to_be_hidden()
        assert_landing(page,width)
        fixture['loaded_hub'](page,'Solo')
        page.locator('#gameShell [data-tab="home"]').click()
        expect(page.locator('#speciesDisplay')).to_contain_text('Tide Otter')
        page.locator('#returnMenu').click()
        page.locator('#showStartReading').click()
        expect(page.locator('#startSoloAdventure')).to_be_visible()
        expect(page.locator('#startBuddyAdventure')).to_be_visible()
        page.locator('#startAdventurePanel [data-menu-back]').click()
        assert_landing(page,width)
        page.context.close()
        assert not namespace['page_errors'],namespace['page_errors']
        print(f'Library Home {width}x{height}: art and dock render; invite, profile back routes, Joined Buddy Hub, '
              'Solo Hub, Start Adventure, and account switch passed.',flush=True)
    browser.close()
