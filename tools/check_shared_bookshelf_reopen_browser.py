"""Continue the seeded parity flow and verify archival restore and viewer changes."""
from pathlib import Path
import sys

if len(sys.argv)!=4:
    raise SystemExit('Usage: python tools/check_shared_bookshelf_reopen_browser.py RUNNER NODE_MODULES COMBINED_RULES')
runner,modules,rules=(Path(arg).resolve() for arg in sys.argv[1:])
root=Path(__file__).resolve().parents[1]
prefix=runner.read_text().split('with sync_playwright() as p:')[0]
prefix=prefix.replace('8787','8791').replace('9099','9101')
prefix=prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                      '2442d0188b2194499da632f6cb0f1cc3fb5c8e4b3cd7ac391f35dcbfe1cc103e')
before=prefix.index('with tempfile.TemporaryDirectory')
after=prefix.index('group = ids',before)
# This runner continues the previous test's signed-in data without reseeding.
# The prefix's group variable is unused here; the app resolves the live fixture
# group from each signed-in account's roster.
prefix=prefix[:before]+"ids={'host':'unused'}\n"+prefix[after:]
namespace={'__file__':str(runner)}
sys.argv=[str(runner),str(root),str(modules),str(rules)]
exec(compile(prefix,str(runner),'exec'),namespace)
expect,fixture=namespace['expect'],namespace['ns']
expect.set_options(timeout=30000)

def account(page,name):
    page.wait_for_function('Boolean(window.wcFirebase?.auth)')
    page.locator('#wcAuthEmail').fill(name+'@fixture.test')
    page.locator('#wcAuthPassword').fill('fixture-password')
    page.locator('#wcAuthSubmit').click()
    expect(page.locator('#wcAccountGate')).to_be_hidden(timeout=30000)
    expect(page.locator('#showExisting').or_(page.locator('#returnMenu')).filter(visible=True)).to_be_visible()
    if page.locator('#returnMenu').is_visible():
        page.locator('#returnMenu').click()
    expect(page.locator('#showExisting')).to_be_visible()

def bookshelf(page):
    page.locator('#gameShell [data-tab="library"]').click()
    panel=page.locator('#gameShell [data-panel="library"] .wc292-reading:not(.wc292-reading-status)')
    expect(panel).to_be_visible()
    return panel

def bars(page,own,other,name):
    panel=bookshelf(page)
    rows=panel.get_by_role('list',name='Reader progress').get_by_role('progressbar')
    expect(rows.nth(0)).to_have_attribute('aria-label','Your progress')
    expect(rows.nth(1)).to_have_attribute('aria-label',name+' progress')
    assert abs(float(rows.nth(0).get_attribute('aria-valuenow'))-own)<.07
    assert abs(float(rows.nth(1).get_attribute('aria-valuenow'))-other)<.07

with namespace['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host=namespace['page_for'](browser,1280)
    mobile=namespace['page_for'](browser,390)
    account(host,'host')
    account(mobile,'reader')
    fixture['loaded_hub'](host,'Buddy')
    panel=bookshelf(host)
    panel.locator('.wc183-read-summary').get_by_role('button',name='Manage Independent Manual Read').click()
    host.get_by_role('button',name='Archive shared book',exact=True).click()
    expect(panel.get_by_text('There is no current shared book.')).to_be_visible()
    removed=panel.get_by_role('list',name='Removed books')
    earlier=removed.locator('li strong').first.inner_text()
    removed.get_by_role('button',name='Manage '+earlier).click()
    host.get_by_role('button',name='Restore book',exact=True).click()
    unfinished=panel.get_by_role('list',name='Unfinished Reads')
    unfinished.get_by_role('button',name='Manage '+earlier).click()
    host.get_by_role('button',name='Restore shared book',exact=True).click()
    bars(host,56.2,18.5,'reader')
    fixture['joined_enter'](mobile)
    bars(mobile,18.5,56.2,'host')
    mobile.reload(wait_until='load')
    expect(mobile.locator('#showExisting')).to_be_visible()
    fixture['joined_enter'](mobile)
    bars(mobile,18.5,56.2,'host')
    mobile.locator('#returnMenu').click()
    mobile.locator('#wcMusicToggle').click()
    mobile.locator('#wcSettingsSignOut').click()
    with mobile.expect_navigation(wait_until='load'):
        mobile.locator('#wc244Dialog').get_by_role('button',name='Continue',exact=True).click()
    account(mobile,'host')
    fixture['loaded_hub'](mobile,'Buddy')
    bars(mobile,56.2,18.5,'reader')
    assert not namespace['page_errors'],namespace['page_errors']
    print('Archived and restored over the same book ID; a full reload retained 18.5% / 56.2%, and switching the phone to the host put 56.2% first.',flush=True)
    browser.close()
