"""Signed-in Solo gameplay at both standard widths, against the exact 292 rules."""
from datetime import datetime, timezone
from pathlib import Path
import os
import sys

if len(sys.argv) != 5:
    raise SystemExit('Usage: python tools/check_solo_adventure_browser.py REPO BROWSER_KIT NODE_MODULES COMPLETE_292_RULES')
root, runner, modules, rules = (Path(arg).resolve() for arg in sys.argv[1:])
tools = Path(__file__).resolve().parent
prefix, boundary, _ = runner.read_text().partition('with sync_playwright() as p:')
assert boundary
prefix = prefix.replace('seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")',
                        f'seed_script = Path({str(tools / "seed_shared_reading_emulators.cjs")!r})')
prefix = prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                        'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6')
scope = {'__file__': str(runner)}
sys.argv = [str(runner), str(root), str(modules), str(rules)]
exec(compile(prefix, str(runner), 'exec'), scope)
fixture, expect = scope['ns'], scope['expect']

def account(page, reader):
    page.set_default_timeout(30000)
    page.locator('#wcAuthEmail').fill(reader + '@fixture.test')
    page.locator('#wcAuthPassword').fill('fixture-password')
    page.locator('#wcAuthSubmit').click()
    expect(page.locator('#wcAccountGate')).to_be_hidden(timeout=30000)
    expect(page.locator('#wcSignedInAs')).to_have_text('Signed in as: ' + reader)
    # Cold sign-in may resume the current adventure from the cloud.
    expect(page.locator('#showExisting').or_(page.locator('#returnMenu')).filter(visible=True)).to_be_visible()
    if page.locator('#returnMenu').is_visible():
        page.locator('#returnMenu').click()
    expect(page.locator('#showExisting')).to_be_visible()

expect.set_options(timeout=20000)

def tab(page, name):
    page.locator(f'#gameShell [data-tab="{name}"]').click()
    expect(page.locator(f'#gameShell [data-panel="{name}"]')).to_be_visible()

def saved(page, name):
    fixture['open_list'](page, 'Solo')
    page.locator('#companionList .wc-save-card', has_text=name).click()
    page.locator('#enterCompanion').click()
    page.wait_for_function("document.body?.dataset.wcSolo === 'true' && document.body.dataset.wcScreen === 'game'")

def state(page):
    return fixture['state'](page)

def show_editor(page):
    if not page.locator('#wc183Editor').is_visible():
        page.locator('#wc183Edit').click()
    expect(page.locator('#wc183Editor')).to_be_visible()

def cloud_saves(page):
    return page.evaluate('''async sdk => {
      const f = await import(sdk), {auth, db} = window.wcFirebase;
      const save = await f.getDocFromServer(f.doc(db,'users',auth.currentUser.uid,'adventures','main'));
      return JSON.parse(save.data()?.snapshot['wheel-child-companions-v01'] || '[]');
    }''', scope['sdk'] + 'firestore.js')

with scope['sync_playwright']() as playwright:
    browser = playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),
                                          args=['--no-proxy-server'])
    for width in map(int, os.environ.get('WC_SOLO_WIDTHS', '1280,390').split(',')):
        page = scope['page_for'](browser,width)
        account(page,'host')
        page.set_default_timeout(20000)
        saved(page,'Tide')
        tab(page,'home')
        expect(page.locator('#speciesDisplay')).to_contain_text('Tide Otter')
        page.locator('#pet').click()
        previous = state(page)
        assert (previous['xp'],previous['tokens'],previous['books']) == (2,17,2), previous
        page.locator('#returnMenu').click()
        page.locator('#showStartReading').click()
        page.locator('#startSoloAdventure').click()
        name, book = f'Solo Cat {width}', f'Solo Wheel Book {width}'
        page.locator('#newPetName').fill(name)
        page.locator('#createCompanion').click()
        expect(page.locator('#companionName')).to_have_text(name)
        expect(page.locator('#speciesDisplay')).to_contain_text('Kitten')
        tab(page,'wheel')
        page.locator('#newBook').fill(book)
        page.locator('#wc179WheelAuthor').fill('Synthetic author')
        page.locator('#addBookButton').click()
        page.locator('#newBook').fill('Second synthetic title')
        page.locator('#addBookButton').click()
        page.locator('#spinWheel').click()
        expect(page.locator('#wheelResult')).to_contain_text('Your next read:', timeout=15000)
        winner = page.locator('#wheelResult').inner_text().removeprefix('Your next read: ')
        assert winner in (book,'Second synthetic title'), winner
        book = winner
        page.locator('#startWinningBook').click()
        page.locator('#wcWheelTotal').fill('800')
        page.locator('#wcWheelConfirm').click()
        print(f'{width}: Solo loaded and created, wheel selected {book}', flush=True)
        tab(page,'library')
        show_editor(page)
        expect(page.locator('#title')).to_have_value(book)
        page.locator('#progressInput').fill('25')
        page.locator('#saveBook').click()
        expect(page.locator('#wcSpeedReaderDialog')).to_be_visible()
        assert state(page)['xp'] == 0 and state(page)['progressPercent'] == 0
        page.locator('#wcSpeedClose').click()
        started = state(page)['startedAt']
        page.clock.set_fixed_time(datetime.fromtimestamp((started+3*3_600_000)/1000, timezone.utc))
        page.locator('#wc187MainToggle').get_by_role('button',name='Pages read').click()
        page.locator('#page').fill('200')
        page.locator('#saveBook').click()
        assert (state(page)['page'],state(page)['xp']) == (200,25), state(page)
        page.locator('#wc187MainToggle').get_by_role('button',name='Percentage complete').click()
        page.locator('#saveBook').click()
        assert state(page)['xp'] == 25
        page.clock.set_fixed_time(datetime.fromtimestamp((started+10*3_600_000)/1000, timezone.utc))
        page.locator('#wc187FinishLink').click()
        page.get_by_role('button',name='Finish and archive',exact=True).click()
        tab(page,'home')
        expect(page.locator('#speciesDisplay')).to_have_text('Mystic Cat · Stage 2')
        complete = state(page)
        assert (complete['xp'],complete['rewardCycle'],complete['tokens'],complete['books'],complete['actualBooks'],
                complete['eligibleReads'],complete['happinessEvolutionUnlocked']) == (25,3,50,2,1,1,1), complete
        assert any(item['title']==book and item['earned'] for item in complete['history']), complete
        print(f'{width}: reading pace, archive, rewards and evolution passed', flush=True)
        events_before = page.evaluate('fixtureCareEvents.length')
        page.locator('#pet').click()
        after_care = state(page)
        assert after_care['xp'] == 30 and after_care['tokens'] == 50
        page.locator('#pet').click()
        cooled = state(page)
        assert all(cooled[key] == after_care[key] for key in ['xp','tokens','happiness','happinessUpdated','care','careHappiness'])
        assert page.evaluate('(before) => fixtureCareEvents.slice(before)', events_before) == ['pet','pet']
        print(f'{width}: care and cooldown passed', flush=True)
        page.locator('#returnMenu').click()
        # Wait for actual backend persistence, then reopen in a clean browser context
        # so localStorage cannot hide a missing cloud save.
        page.evaluate('window.wcCloudSaveNow()')
        record = next(item for item in cloud_saves(page) if item['name']==name)
        saved_state = fixture['json'].loads(record['data'][fixture['KEY']])
        assert (saved_state['xp'],saved_state['tokens'],saved_state['happinessEvolutionUnlocked']) == (30,50,1)
        page.context.close()
        clean = scope['page_for'](browser,width)
        account(clean,'reader')
        fixture['open_list'](clean,'Solo')
        expect(clean.locator('#companionList')).not_to_contain_text(name)
        clean.evaluate('window.wcFirebase.auth.signOut()')
        expect(clean.locator('#wcAccountGate')).to_be_visible()
        account(clean,'host')
        saved(clean,name)
        tab(clean,'home')
        expect(clean.locator('#speciesDisplay')).to_have_text('Mystic Cat · Stage 2')
        reopened = state(clean)
        assert (reopened['xp'],reopened['tokens'],reopened['books'],reopened['actualBooks']) == (30,50,2,1)
        assert any(item['title']==book for item in reopened['history'])
        clean.context.close()
        assert not scope['page_errors'], scope['page_errors']
        print(f'{root.name} {width}px PASS: Tide Stage 2 retained; Cat created, wheel start, early denial, '
              'page/percent progress, archive, Mystic Cat Stage 2, XP 30/tokens 50, '
              'two local care events and one reward, cold reopen/account switch.', flush=True)
    browser.close()
