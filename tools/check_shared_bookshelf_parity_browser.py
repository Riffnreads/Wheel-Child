"""Actual Buddy Wheel, Bookshelf and Lounge flow with isolated Firebase."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

if len(sys.argv)!=5:
    raise SystemExit('Usage: python tools/check_shared_bookshelf_parity_browser.py RUNNER NODE_MODULES RULES PREVIEWS')
runner, modules, rules, previews = (Path(arg).resolve() for arg in sys.argv[1:])
root=Path(__file__).resolve().parents[1]
prefix, boundary, _=runner.read_text().partition('with sync_playwright() as p:')
assert boundary
prefix=prefix.replace('8787','8791').replace('9099','9101')
prefix=prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                      '2442d0188b2194499da632f6cb0f1cc3fb5c8e4b3cd7ac391f35dcbfe1cc103e')
seed=(root/'tools/seed_shared_reading_emulators.cjs').read_text().replace('8787','8791').replace('9099','9101')
scope={'__file__':str(runner)}
sys.argv=[str(runner),str(root),str(modules),str(rules)]
with tempfile.TemporaryDirectory(prefix='wc-shared-bookshelf-') as scratch:
    seed_path=Path(scratch)/'seed.cjs'
    seed_path.write_text(seed)
    prefix=prefix.replace('seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")',
                          f'seed_script = Path({str(seed_path)!r})')
    exec(compile(prefix,str(runner),'exec'),scope)
    expect, fixture, group, ids=(scope[key] for key in ('expect','ns','group','ids'))
    expect.set_options(timeout=25000)
    previews.mkdir(parents=True,exist_ok=True)

    def account(page,user):
        page.set_default_timeout(30000)
        fixture['signin'](page,user)

    def tab(page,name):
        page.locator(f'#gameShell [data-tab="{name}"]').click()
        panel=page.locator(f'#gameShell [data-panel="{name}"]')
        expect(panel).to_be_visible()
        return panel if name in ('lounge','home') else panel.locator('.wc292-reading:not(.wc292-reading-status)')

    def current_doc(page,path):
        return page.evaluate('''async ({sdk,path})=>{
            const f=await import(sdk),{db}=window.wcFirebase;
            return (await f.getDocFromServer(f.doc(db,...path))).data();
        }''',{'sdk':scope['sdk']+'firestore.js','path':['wcGroups',group,*path]})

    def start_at(page,pages,choose_total=None):
        dialog=page.get_by_role('dialog',name='How far are you?')
        expect(dialog).to_be_visible()
        if choose_total is not None:
            dialog.get_by_label('Total pages').fill(str(choose_total))
        dialog.get_by_label('Pages read',exact=True).fill(str(pages))
        dialog.get_by_role('button',name='Start Reading').click()
        expect(dialog).to_be_hidden()

    def lounge(page,title):
        panel=tab(page,'lounge')
        selector=panel.locator('#loungeBook:visible, .wc292-reading select:visible')
        expect(selector).to_be_visible()
        assert title in selector.locator('option').all_text_contents()
        assert selector.input_value().endswith(current_doc(page,['readingState','current'])['current'])

    def bars(panel, own, other):
        rows=panel.get_by_role('list',name='Reader progress').get_by_role('progressbar')
        expect(rows).to_have_count(2)
        expect(rows.nth(0)).to_have_attribute('aria-label','Your progress')
        for node, expected in zip((rows.nth(0),rows.nth(1)),(own,other),strict=True):
            percent=float(node.get_attribute('aria-valuenow'))
            assert abs(percent-expected)<.07,(percent,expected)

    def direct(page,operation,book):
        return page.evaluate('''async ({sdk,group,book,operation})=>{
          const f=await import(sdk),{db,auth}=window.wcFirebase;
          const prefix=['wcGroups',group],id=auth.currentUser.uid;
          try{
            await f.runTransaction(db,async tx=>{
              if(operation==='edit-baseline'){
                const ref=f.doc(db,...prefix,'readingProgress',book+'_'+id);
                const old=(await tx.get(ref)).data();
                tx.update(ref,{revision:old.revision+1,start:0});
              }else if(operation==='remove'){
                tx.update(f.doc(db,...prefix,'readingBooks',book),{removedAt:f.serverTimestamp()});
              }else{
                tx.set(f.doc(db,...prefix,'readingParticipation',book+'_'+operation),{book,uid:operation,active:false});
              }
            });
            return 'allowed';
          }catch(error){return error.code;}
        }''',{'sdk':scope['sdk']+'firestore.js','group':group,'book':book,'operation':operation})

    with scope['sync_playwright']() as playwright:
        browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
        host,reader=scope['page_for'](browser,1280),scope['page_for'](browser,390)
        account(host,'host')
        account(reader,'reader')
        fixture['loaded_hub'](host,'Buddy')
        fixture['joined_enter'](reader)
        wheel=tab(host,'wheel')
        guest_wheel=tab(reader,'wheel')
        expect(guest_wheel.get_by_role('button',name='Add +',exact=True)).to_have_count(0)
        expect(wheel.get_by_text('Add from the shared bookshelf')).to_have_count(0)
        expect(wheel.get_by_role('button',name='Open previous local wheel')).to_have_count(0)
        expect(wheel.get_by_role('checkbox',name='Remove selected book when starting a read')).to_be_checked()
        wheel.get_by_role('checkbox',name='Remove selected book when starting a read').uncheck()
        for name in ('Blacktail','The Silver Shelf'):
            wheel.get_by_label('Add a book',exact=True).fill(name)
            wheel.get_by_label('Author (optional)',exact=True).fill('Scott Hawkings')
            wheel.get_by_role('button',name='Add +',exact=True).click()
            expect(guest_wheel.get_by_role('list',name='Wheel List')).to_contain_text(name)
        assert current_doc(host,['readingState','current'])['current']==''
        def capture(section, name, prepare=None):
            for page,role in [(host,'host'),(reader,'guest')]:
                original=page.viewport_size
                panel=tab(page,section)
                if prepare:prepare(panel)
                for width in (1280,390):
                    page.set_viewport_size({'width':width,'height':900})
                    panel.screenshot(path=str(previews/f'{name}-{role}-{width}.png'),animations='disabled')
                page.set_viewport_size(original)

        heading=wheel.get_by_role('heading',name='WHEEL LIST')
        assert 'Cinzel' in heading.evaluate('(node)=>getComputedStyle(node).fontFamily')
        checkbox=wheel.get_by_role('checkbox',name='Remove selected book when starting a read')
        checkbox.check()
        dots=wheel.get_by_role('button',name='Manage Blacktail')
        expect(dots).to_have_css('background-color','rgba(0, 0, 0, 0)')
        expect(dots).to_have_css('border-top-width','0px')
        assert checkbox.evaluate("(input)=>getComputedStyle(input.parentElement).display")=='flex'
        capture('wheel','wheel')
        checkbox.uncheck()
        wheel.get_by_role('button',name='Manage Blacktail').click()
        host.get_by_role('dialog',name='Blacktail').screenshot(path=str(previews/'wheel-menu-host.png'))
        host.get_by_role('dialog',name='Blacktail').get_by_role('button',name='Cancel').click()
        wheel.get_by_role('button',name='Spin the wheel',exact=True).click()
        expect(wheel.locator('.wheel-result')).to_contain_text('Your next read:')
        winner=wheel.locator('.wheel-result').inner_text().removeprefix('Your next read: ')
        assert winner in ('Blacktail','The Silver Shelf')
        reader_result=reader.get_by_role('dialog',name='Wheel result')
        expect(reader_result).to_contain_text(winner)
        reader_result.get_by_role('button',name='Close wheel result').click()
        host.get_by_role('dialog',name='Wheel result').get_by_role('button',name='Start Buddy Read').click()
        host.screenshot(path=str(previews/'shared-wheel-start.png'),animations='disabled')
        start_at(host,113,276)
        book=current_doc(host,['readingState','current'])['current']
        assert book
        host_library, guest_library=tab(host,'library'),tab(reader,'library')
        expect(host_library.locator('.wc183-read-summary').get_by_text(winner,exact=True)).to_be_visible()
        guest_library.get_by_role('button',name='Begin my read',exact=True).click()
        start_at(reader,51)
        bars(host_library,100*113/276,100*51/276)
        bars(guest_library,100*51/276,100*113/276)
        expect(host_library.get_by_role('progressbar',name='reader progress')).to_be_visible()
        expect(guest_library.get_by_role('progressbar',name='host progress')).to_be_visible()
        assert current_doc(host,['readingRewards','cat']) is None
        assert current_doc(host,['readingProgress',book+'_'+ids['host']])['start']==113000
        print('Direct Wheel titles, single start, and independent 40.9% / 18.5% baselines passed.',flush=True)

        def edit(page,panel):
            expect(panel.get_by_role('spinbutton')).to_have_count(0)
            panel.get_by_role('button',name='Edit reading',exact=True).click()
            dialog=page.get_by_role('dialog',name='Edit reading')
            expect(dialog).to_be_visible()
            return dialog

        dialog=edit(host,host_library)
        expect(dialog.get_by_role('spinbutton',name='Pages read')).to_have_value('113')
        dialog.get_by_role('spinbutton',name='Pages read').fill('151')
        dialog.get_by_role('button',name='Save reading progress').click()
        expect(dialog.get_by_role('status')).to_contain_text('ahead of the reading-time limit')
        host.screenshot(path=str(previews/'edit-reading-pace-host-1280.png'),animations='disabled')
        dialog.get_by_role('button',name='Cancel').click()
        bars(host_library,100*113/276,100*51/276)
        dialog=edit(reader,guest_library)
        expect(dialog.get_by_role('spinbutton',name='Pages read')).to_have_value('51')
        dialog.get_by_role('button',name='Use percentage').click()
        expect(dialog.get_by_role('spinbutton',name='Percentage complete')).to_have_value('18.5')
        pages_toggle=dialog.get_by_role('button',name='Use pages')
        percent_toggle=dialog.get_by_role('button',name='Use percentage')
        expect(percent_toggle).to_have_attribute('aria-pressed','true')
        assert abs(pages_toggle.bounding_box()['y']-percent_toggle.bounding_box()['y'])<1
        assert abs(pages_toggle.bounding_box()['height']-percent_toggle.bounding_box()['height'])<1
        reader.screenshot(path=str(previews/'edit-reading-guest-390.png'),animations='disabled')
        dialog.get_by_role('button',name='Cancel').click()
        assert direct(reader,'edit-baseline',book)=='permission-denied'
        assert direct(reader,'remove',book)=='permission-denied'
        assert direct(reader,ids['host'],book)=='permission-denied'
        lounge(host,winner)
        lounge(reader,winner)
        capture('lounge','lounge')
        host_library, guest_library=tab(host,'library'),tab(reader,'library')
        assert guest_library.get_by_text('Prototype testing: completion timer').count()==0
        expect(host_library.get_by_text('Prototype testing: completion timer')).to_be_visible()
        host_library.get_by_text('Prototype testing: completion timer').click()
        expect(host_library.get_by_role('button',name='Make current book eligible to finish')).to_be_disabled()

        subprocess.run(['node',str(seed_path),'-',str(rules),group,book,ids['host'],ids['reader']],
                       env={**os.environ,'NODE_PATH':str(modules),'FIRESTORE_EMULATOR_HOST':'127.0.0.1:8791'},check=True)
        dialog=edit(host,host_library)
        dialog.get_by_role('spinbutton',name='Pages read').fill('155')
        dialog.get_by_role('button',name='Save reading progress').click()
        expect(dialog).to_be_hidden()
        expect(host_library.locator('.wc292-progress-status')).to_contain_text('Progress saved · 56.2%')
        bars(host_library,56.2,100*51/276)
        bars(guest_library,100*51/276,56.2)
        assert current_doc(host,['readingRewards','cat'])['xp']==25
        edit(host,host_library).get_by_role('button',name='Save reading progress').click()
        expect(host_library.locator('.wc292-progress-status')).to_contain_text('Progress saved')
        assert current_doc(host,['readingRewards','cat'])['xp']==25
        host_library.get_by_text('Reading Partners',exact=True).click()
        host_library.get_by_role('button',name='Remove reader',exact=True).click()
        expect(guest_library.get_by_text('You are sitting out this book.')).to_be_visible()
        expect(host_library.get_by_role('list',name='Reader progress').get_by_role('progressbar')).to_have_count(1)
        host_library.get_by_role('button',name='Add reader',exact=True).click()
        bars(guest_library,100*51/276,56.2)
        assert current_doc(host,['readingProgress',book+'_'+ids['reader']])['value']==51
        print('Pacing denial visible, eligible advance awarded once, and sit-out restored stored progress.',flush=True)
        host_companion=tab(host,'home')
        ledger_before=current_doc(host,['companionCare','cat'])
        host_companion.locator('#pet').click()
        expect(host_companion.locator('#message')).to_contain_text('+5 XP')
        ledger_after=current_doc(host,['companionCare','cat'])
        assert ledger_after['earned']==ledger_before['earned']+5
        host_companion.locator('#pet').click()
        expect(host_companion.locator('#message')).to_contain_text('animation only')
        assert current_doc(host,['companionCare','cat'])==ledger_after
        host_library=tab(host,'library')

        def open_partners(panel):
            partners=panel.locator('.wc292-partners')
            if not partners.evaluate('(node)=>node.open'):
                partners.locator('summary').click()
            expect(panel.get_by_role('spinbutton')).to_have_count(0)
        capture('library','bookshelf',open_partners)
        host_library.locator('.wc183-read-summary').get_by_role('button',name='Manage '+winner,exact=True).click()
        host.get_by_role('button',name='Remove Book',exact=True).click()
        host.locator('#wc244Dialog').get_by_role('button',name='Continue',exact=True).click()
        expect(guest_library.get_by_text('There is no current shared book.')).to_be_visible()
        assert current_doc(host,['readingBooks',book])['removedAt']
        assert current_doc(host,['readingRewards','cat'])['xp']==25
        assert current_doc(host,['readingProgress',book+'_'+ids['host']])['value']==155
        expect(tab(reader,'lounge').get_by_role('option',name=winner,exact=True)).to_have_count(0)

        host_library=tab(host,'library')
        host_library.get_by_role('button',name='+ Add book',exact=True).click()
        add=host.get_by_role('dialog',name='Add Book',exact=True)
        add.get_by_label('Book title').fill('Independent Manual Read')
        add.get_by_label('Author',exact=True).fill('Manual Author')
        add.get_by_label('Total pages').fill('180')
        add.get_by_role('button',name='Add shared book').click()
        start_at(host,0)
        manual=current_doc(host,['readingState','current'])
        assert manual['current'] not in manual['wheel']
        lounge(host,'Independent Manual Read')
        lounge(reader,'Independent Manual Read')
        reader.locator('#returnMenu').click()
        fixture['joined_enter'](reader)
        lounge(reader,'Independent Manual Read')
        print('Authorized removal preserved historical rewards, manual add stayed off the Wheel, and both Lounge selections reopened.',flush=True)
        assert not scope['page_errors'],scope['page_errors']
        browser.close()
