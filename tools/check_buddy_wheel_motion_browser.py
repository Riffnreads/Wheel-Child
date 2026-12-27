"""Exercise the real Solo and Buddy Wheels with isolated Auth and Firestore."""
import hashlib
from pathlib import Path
import sys
import urllib.request

if len(sys.argv) != 5:
    raise SystemExit("Usage: check_buddy_wheel_motion_browser.py BROWSER_KIT NODE_MODULES RULES OUTPUT")
runner, modules, rules, output = map(lambda arg: Path(arg).resolve(), sys.argv[1:])
root = Path(__file__).resolve().parents[1]
parity = root / 'tools/check_shared_bookshelf_parity_browser.py'
prefix, stop, _ = parity.read_text().partition("    with scope['sync_playwright']() as playwright:")
assert stop
assert hashlib.sha256(rules.read_bytes()).hexdigest() == '1599e38faab50eb210fca1233946f83d0c4370a35e830a0374946d0db3c44795'
prefix = prefix.replace('2442d0188b2194499da632f6cb0f1cc3fb5c8e4b3cd7ac391f35dcbfe1cc103e',
                        hashlib.sha256(rules.read_bytes()).hexdigest())
req = urllib.request.Request('http://127.0.0.1:9101/emulator/v1/projects/demo-wheel-child-287/accounts', method='DELETE')
urllib.request.urlopen(req, timeout=10).close()
sys.argv = [str(parity), str(runner), str(modules), str(rules), str(output)]
scenario = r'''
    def winner_dialog(page):
        return page.get_by_role('dialog',name='Wheel result')

    def assert_readonly(dialog):
        expect(dialog.get_by_role('button',name='Spin Again',exact=True)).to_have_count(0)
        expect(dialog.get_by_role('button',name='Start Buddy Read',exact=True)).to_have_count(0)

    def close_result(page):
        winner_dialog(page).get_by_role('button',name='Close wheel result').click()
        expect(winner_dialog(page)).to_be_hidden()

    def set_roles(page, flags):
        page.evaluate("""async ({sdk,group,reader,flags})=>{
            const f=await import(sdk),{db}=window.wcFirebase;
            const ref=f.doc(db,'wcGroups',group);
            return f.runTransaction(db,async tx=>{
                await tx.get(ref);
                tx.update(ref,{roles:{[reader]:'admin'},adminPermissions:{[reader]:flags}});
            });
        }""",{'sdk':scope['sdk']+'firestore.js','group':group,'reader':ids['reader'],'flags':flags})

    def edit_details(page,panel,old,new,author,denied=False):
        panel.get_by_role('button',name='Manage '+old,exact=True).click()
        page.get_by_role('dialog',name=old,exact=True).get_by_role('button',name='Edit Book Details',exact=True).click()
        dialog=page.get_by_role('dialog',name='Edit Book Details',exact=True)
        dialog.get_by_label('Book title',exact=True).fill(new)
        dialog.get_by_label('Author (optional)',exact=True).fill(author)
        dialog.get_by_role('button',name='Save',exact=True).click()
        if denied:
            expect(dialog.get_by_role('alert')).to_contain_text('This title is already on the Wheel List.')
            dialog.get_by_role('button',name='Cancel',exact=True).click()
        else:
            expect(dialog).to_be_hidden()
            expect(panel.get_by_role('list',name='Wheel List')).to_contain_text(new)

    def start_switch(page, pages, total=None):
        dialog=page.get_by_role('dialog',name='How far are you?')
        expect(dialog).to_contain_text('will move to Unfinished Reads')
        start_at(page,pages,total)

    def capture_motion(panel, page, label):
        face=panel.locator('.wheel-face:visible')
        expect(panel.locator('.wheel-result:visible')).to_have_text('The wheel is choosing…')
        expect(winner_dialog(page)).to_be_hidden()
        frame=face.locator('..')
        frame.scroll_into_view_if_needed()
        values=[]
        times={}
        observed=page.evaluate('()=>performance.now()')
        for number in range(4):
            values.append(face.evaluate('(node)=>getComputedStyle(node).transform'))
            if number in (0,2):
                times[number]=round(page.evaluate('()=>performance.now()')-observed)
                frame.screenshot(path=str(previews/f'{label}-motion-{number}.png'),animations='allow')
            page.wait_for_timeout(140)
        assert len(set(values))>=3, values
        (previews/f'{label}-timing.json').write_text(json.dumps(times))
        expect(frame).to_have_class(__import__('re').compile('wc209-spinning'))

    def verify_landing(page, container, titles, title):
        landing = container.locator('.wheel-face:visible').evaluate("""node=>{
          const m=new DOMMatrix(getComputedStyle(node).transform);
          return (Math.atan2(m.b,m.a)*180/Math.PI+360)%360;
        }""")
        center=(titles.index(title)+.5)*360/len(titles)
        assert abs(((landing+center+180)%360)-180)<.05,(landing,center)

    with scope['sync_playwright']() as playwright:
        browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
        host,reader=scope['page_for'](browser,1280),scope['page_for'](browser,390)
        for page, who in [(host,'host'),(reader,'reader')]:
            page.emulate_media(reduced_motion='no-preference')
            account(page,who)
        fixture['loaded_hub'](host,'Buddy')
        fixture['joined_enter'](reader)
        wheel,other=tab(host,'wheel'),tab(reader,'wheel')
        expect(wheel.get_by_role('button',name='Spin the wheel',exact=True)).to_be_disabled()
        expect(other.get_by_role('button',name='Spin the wheel',exact=True)).to_have_count(0)

        library=tab(host,'library')
        library.get_by_role('button',name='+ Add book',exact=True).click()
        add=host.get_by_role('dialog',name='Add Book',exact=True)
        add.get_by_label('Book title').fill('Existing shared read')
        add.get_by_label('Total pages').fill('100')
        add.get_by_role('button',name='Add shared book').click()
        start_at(host,10)
        previous=current_doc(host,['readingState','current'])['current']
        wheel=tab(host,'wheel')
        titles=['11/22/63','Shared Lantern','The hunger of the Gods',*[f'Fixture title {i:02d}' for i in range(1,8)]]
        legacy_title='Legacy picker-linked read'
        legacy_id='legacy-picker-fixture'
        for i,title in enumerate(titles):
            wheel.get_by_label('Add a book',exact=True).fill(title)
            wheel.get_by_label('Author (optional)',exact=True).fill('Fixture Author')
            wheel.get_by_role('button',name='Add +',exact=True).click()
            expect(other.get_by_role('list',name='Wheel List')).to_contain_text(title)
            if i==0:expect(wheel.get_by_role('button',name='Spin the wheel',exact=True)).to_be_disabled()

        # Seed exactly the old picker-linked shape using the host's authorized fixture SDK.
        host.evaluate("""async ({sdk,group,id,title})=>{
            const f=await import(sdk),{db}=window.wcFirebase;
            const root=['wcGroups',group];
            const book=f.doc(db,...root,'readingBooks',id),state=f.doc(db,...root,'readingState','current');
            await f.runTransaction(db,async tx=>{
                tx.set(book,{title,author:'Legacy author',pages:200,startedAt:null,archivedAt:null,rewardEligible:true});
            });
            await f.runTransaction(db,async tx=>{
                const before=(await tx.get(state)).data();
                tx.update(state,{wheel:[...before.wheel,id],revision:before.revision+1});
            });
        }""",{'sdk':scope['sdk']+'firestore.js','group':group,'id':legacy_id,'title':legacy_title})
        expect(other.get_by_role('list',name='Wheel List')).to_contain_text(legacy_title)
        titles.append(legacy_title)
        expected_order=current_doc(host,['readingState','current'])['wheel']
        edit_details(host,wheel,'The hunger of the Gods','The Hunger of the Gods','Fixture Author')
        edit_details(host,wheel,'The Hunger of the Gods','The Hunger of the Gods','Edited author')
        edit_details(host,wheel,'The Hunger of the Gods','  SHARED lantern  ','Edited author',denied=True)
        assert current_doc(host,['readingState','current'])['wheel']==expected_order
        expect(other.get_by_role('list',name='Wheel List')).to_contain_text('Edited author')
        expect(other.get_by_role('button',name='Manage The Hunger of the Gods',exact=True)).to_have_count(0)
        edit_details(host,wheel,legacy_title,legacy_title,'Wheel alias author')
        assert current_doc(host,['readingBooks',legacy_id])['author']=='Legacy author'
        assert current_doc(host,['readingState','current'])['wheel']==expected_order
        titles[2]='The Hunger of the Gods'
        print('Exact case correction, author edits, duplicate rejection, authorized role boundary and linked ID preservation passed.',flush=True)
        # Deterministic synthetic test draw. Every mutation still uses the public controls.
        host.evaluate('()=>{Math.random=()=>0}')
        before=current_doc(host,['readingState','current'])
        wheel.get_by_role('button',name='Spin the wheel',exact=True).click()
        capture_motion(wheel,host,'desktop')
        capture_motion(other,reader,'phone')
        expect(winner_dialog(host)).to_contain_text('11/22/63')
        expect(winner_dialog(reader)).to_contain_text('11/22/63')
        assert_readonly(winner_dialog(reader))
        verify_landing(host,wheel,titles,'11/22/63')
        verify_landing(reader,other,titles,'11/22/63')
        host.screenshot(path=str(previews/'desktop-winner.png'))
        reader.screenshot(path=str(previews/'phone-winner.png'))
        result=current_doc(host,['readingState','current'])
        assert result['revision']==before['revision']+1 and result['current']==previous
        assert result['wheel']==expected_order and result['winner']==expected_order[0]
        print('11 slices at 1280 and 390: both wheels visibly rotated, landed under the pointer, and showed the same modal winner.',flush=True)

        close_result(reader)
        close_result(host)
        edit_details(host,wheel,'11/22/63','11/22/63','New selected author')
        assert current_doc(host,['readingState','current'])['winner']==expected_order[0]
        result=current_doc(host,['readingState','current'])
        wheel.get_by_role('button',name='View result',exact=True).click()
        expect(winner_dialog(host)).to_contain_text('New selected author')
        # A failed commit must leave the old winner, book and wheel untouched.
        host.route('**/documents:commit*',lambda route:route.fulfill(
            status=403,content_type='application/json',
            body='{"error":{"code":403,"status":"PERMISSION_DENIED","message":"Synthetic commit denial"}}'),
            times=1)
        winner_dialog(host).get_by_role('button',name='Spin Again',exact=True).click()
        expect(host.locator('[data-panel="wheel"] .wc292-reading-status')).to_contain_text('denied')
        expect(wheel.locator('.wheel-result')).to_have_text('Your next read: 11/22/63')
        assert current_doc(host,['readingState','current'])==result
        wheel.get_by_role('button',name='View result',exact=True).click()
        winner_dialog(host).get_by_role('button',name='Spin Again',exact=True).click()
        expect(wheel.locator('.wheel-result')).to_have_text('The wheel is choosing…')
        expect(winner_dialog(host)).to_contain_text('Shared Lantern')
        expect(winner_dialog(reader)).to_contain_text('Shared Lantern')
        verify_landing(host,wheel,titles,'Shared Lantern')
        assert current_doc(host,['readingState','current'])=={**result,'revision':result['revision']+1,'winner':expected_order[1]}
        close_result(reader)
        winner_dialog(host).get_by_role('button',name='Start Buddy Read',exact=True).click()
        expect(host.get_by_role('dialog',name='How far are you?')).to_contain_text('Shared Lantern')
        start_switch(host,113,276)
        expect(host.locator('[data-panel="library"]')).to_be_visible()
        current=current_doc(host,['readingState','current'])
        assert current['current']==expected_order[1] and current['winner']==''
        assert current['wheel']==[id for id in expected_order if id!=expected_order[1]]
        old=current_doc(host,['readingBooks',previous])
        assert old['archivedAt'] and current_doc(host,['readingProgress',previous+'_'+ids['host']])['value']==10
        host_books=tab(host,'library')
        reader_books=tab(reader,'library')
        expect(reader_books.get_by_role('progressbar',name='host progress')).to_have_attribute('aria-valuenow',__import__('re').compile(r'^40\.9'))
        reader_books.get_by_role('button',name='Begin my read',exact=True).click()
        start_at(reader,51)
        expect(host_books.get_by_role('progressbar',name='reader progress')).to_have_attribute('aria-valuenow',__import__('re').compile(r'^18\.4'))
        assert current_doc(host,['readingRewards','cat']) is None
        lounge(host,'Shared Lantern')
        lounge(reader,'Shared Lantern')
        print('Spin Again replaced only the winner. Start archived the prior book, removed the new winner once, saved independent 113/276 and 51/276, and matched the Lounge.',flush=True)

        set_roles(host,{'wheel':True})
        wheel,other=tab(host,'wheel'),tab(reader,'wheel')
        for page in (host,reader):page.emulate_media(reduced_motion='reduce')
        expect(other.get_by_role('button',name='Spin the wheel',exact=True)).to_be_enabled()
        reader.evaluate('()=>{Math.random=()=>0}')
        other.get_by_role('button',name='Spin the wheel',exact=True).click()
        expect(winner_dialog(reader)).to_contain_text('11/22/63')
        expect(winner_dialog(reader).get_by_role('button',name='Spin Again',exact=True)).to_be_visible()
        expect(winner_dialog(reader).get_by_role('button',name='Start Buddy Read',exact=True)).to_have_count(0)
        assert not other.locator('.wc209-spinning').count()
        close_result(reader)
        close_result(host)
        set_roles(host,{'books':True})
        expect(other.get_by_role('button',name='Spin the wheel',exact=True)).to_have_count(0)
        expect(other.get_by_role('button',name='Start Buddy Read',exact=True)).to_be_visible()
        reader.locator('#returnMenu').click()
        fixture['joined_enter'](reader)
        other=tab(reader,'wheel')
        expect(other.locator('.wheel-result')).to_have_text('Your next read: 11/22/63')
        expect(winner_dialog(reader)).to_be_hidden()
        other.get_by_role('button',name='View result',exact=True).click()
        expect(winner_dialog(reader).get_by_role('button',name='Spin Again',exact=True)).to_have_count(0)
        expect(winner_dialog(reader).get_by_role('button',name='Start Buddy Read',exact=True)).to_be_visible()
        close_result(reader)
        wheel.get_by_role('button',name='View result',exact=True).click()
        host.evaluate('()=>{Math.random=()=>0.999}')
        winner_dialog(host).get_by_role('button',name='Spin Again',exact=True).click()
        expect(winner_dialog(host)).to_contain_text(legacy_title)
        expect(winner_dialog(reader)).to_contain_text('Wheel alias author')
        winner_dialog(reader).get_by_role('button',name='Start Buddy Read',exact=True).click()
        resume=reader.get_by_role('dialog',name='How far are you?')
        expect(resume).to_contain_text('200 pages')
        expect(resume.get_by_label('Total pages')).to_have_count(0)
        start_switch(reader,0)
        assert current_doc(host,['readingState','current'])['current']==legacy_id
        assert current_doc(host,['readingBooks',legacy_id])['author']=='Legacy author'
        assert current_doc(host,['readingProgress',current['current']+'_'+ids['host']])['value']==113
        close_result(host) if winner_dialog(host).is_visible() else None
        print('Reduced motion, split wheel/books roles, reconnect without a repeated popup, and starting the unchanged legacy book ID passed.',flush=True)

        # Fill a synthetic list without spending 30 separate browser mutation round trips.
        cap_seed=Path(scratch)/'cap.cjs'
        cap_seed.write_text("""
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc}=require('firebase/firestore');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8791');
(async()=>{
  const [group,rules]=process.argv.slice(2);
  const env=await initializeTestEnvironment({projectId:'demo-wheel-child-287',firestore:{
    host:'127.0.0.1',port:8791,rules:fs.readFileSync(rules,'utf8')
  }});
  try {
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore(), root=['wcGroups',group];
      const ids=Array.from({length:30},(_,i)=>'limit-'+i);
      await Promise.all(ids.map((id,i)=>setDoc(doc(db,...root,'readingWheelEntries',id),{
        title:'A long Wheel List title for the crowded slice '+(i+1),author:'Fixture Author'
      })));
      await updateDoc(doc(db,...root,'readingState','current'),{wheel:ids,winner:''});
    });
  } finally { await env.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1});
""")
        subprocess.run(['node',str(cap_seed),group,str(rules)],env={**os.environ,'NODE_PATH':str(modules),
            'FIRESTORE_EMULATOR_HOST':'127.0.0.1:8791'},check=True)
        wheel=tab(host,'wheel')
        for width in (1280,390):
            host.set_viewport_size({'width':width,'height':900})
            expect(wheel.get_by_role('heading',name='WHEEL LIST (30/30)')).to_be_visible()
            expect(wheel.get_by_role('button',name='Add +',exact=True)).to_be_disabled()
            labels=wheel.locator('.wheel-face .wheel-label')
            expect(labels).to_have_count(30)
            assert labels.first.inner_text().endswith('…')
        host.set_viewport_size({'width':1280,'height':900})
        print('Empty, one-title, and capped 30-title controls passed. Crowded labels ellipsize at both widths.',flush=True)

        # The Solo result uses the original rotation and the existing starting-position modal.
        host.locator('#returnMenu').click()
        fixture['loaded_hub'](host,'Solo')
        host.emulate_media(reduced_motion='no-preference')
        solo=host.locator('#gameShell [data-panel="wheel"]')
        host.locator('#gameShell [data-tab="wheel"]').click()
        for title in ['Solo memoir','Solo mystery']:
            solo.locator('#newBook').fill(title)
            solo.locator('#addBookButton').click()
        solo.locator('#spinWheel').click()
        capture_motion(solo,host,'solo')
        solo_result=winner_dialog(host)
        expect(solo_result.locator('p')).to_have_text(__import__('re').compile(r'^Solo (memoir|mystery)$'))
        host.set_viewport_size({'width':390,'height':900})
        solo_result.get_by_role('button',name='Spin Again',exact=True).click()
        capture_motion(solo,host,'solo-phone')
        expect(solo_result.locator('p')).to_have_text(__import__('re').compile(r'^Solo (memoir|mystery)$'))
        solo_title=solo_result.locator('p').inner_text()
        winner_dialog(host).get_by_role('button',name='Start Read',exact=True).click()
        modal=host.locator('#wcBookStartDialog')
        expect(modal).to_be_visible()
        modal.locator('#wcStartTotal').fill('110')
        modal.locator('#wcStartPage').fill('20')
        modal.locator('#wcStartConfirm').click()
        expect(host.locator('#wc183Title')).to_have_text(solo_title)
        print('Solo timed desktop spin and phone Spin Again passed; Start Read opened the existing page-count and starting-position modal.',flush=True)
        assert not scope['page_errors'], scope['page_errors']
        browser.close()
'''
exec(compile(prefix + scenario, str(__file__), 'exec'), {'__file__': str(parity)})
