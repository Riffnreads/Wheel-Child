"""Run actual paired, signed-in Chromium sessions with official local Firebase emulators."""
import os
from pathlib import Path
import sys

if len(sys.argv)!=4:
    raise SystemExit("Usage: python tools/check_shared_reading_browser.py 290_BROWSER_RUNNER NODE_MODULES COMPLETE_292_RULES")
runner, modules, rules = (Path(arg).resolve() for arg in sys.argv[1:])
root=Path(__file__).resolve().parents[1]
parity=root/'tools/check_shared_bookshelf_parity_browser.py'
if parity.exists():
    # The historical 292 flow selected existing titles from a bookshelf.
    # The restored acceptance path starts at an empty Wheel List.
    import runpy
    import tempfile
    with tempfile.TemporaryDirectory(prefix='wc-shared-reading-previews-') as scratch:
        previews=os.environ.get('WC_SHARED_READING_SCREENSHOTS',scratch)
        sys.argv=[str(parity),str(runner),str(modules),str(rules),previews]
        runpy.run_path(str(parity),run_name='__main__')
    raise SystemExit(0)
prefix, boundary, _=runner.read_text().partition("with sync_playwright() as p:")
assert boundary
prefix=prefix.replace("page.set_default_timeout(8500)","page.set_default_timeout(30000)")
source='seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")'
assert prefix.count(source)==1
prefix=prefix.replace(source,'''saved_buddy=json.loads(saves[0]["data"][ns["KEY"]])
saved_buddy["happiness"]=97
saved_buddy["creatures"][0]["happiness"]=97
saves[0]["data"][ns["KEY"]]=json.dumps(saved_buddy)
saves[0]["data"]["wheel-child-tbr-v02"]=json.dumps(["Private legacy title"])
saves[0]["data"]["wc179-wheel-authors"]=json.dumps({"Private legacy title":"Legacy author"})
seed["host"][ns["REG"]]=json.dumps(saves)
seed_script=root/"tools/seed_shared_reading_emulators.cjs"''')
prefix=prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                      'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6')
namespace={"__file__":str(runner)}
original=sys.argv
try:
    sys.argv=[str(runner),str(root),str(modules),str(rules)]
    exec(compile(prefix,str(runner),"exec"),namespace)
finally:
    sys.argv=original
expect=namespace["expect"]
expect.set_options(timeout=15000)
preview=os.environ.get("WC_SHARED_READING_SCREENSHOTS")


def tab(page, name):
    page.locator(f'#gameShell [data-tab="{name}"]').click()
    panel=page.locator(f'#gameShell [data-panel="{name}"]')
    expect(panel).to_be_visible()
    return panel.locator(".wc292-reading").last


def button(panel, name):
    return panel.get_by_role("button",name=name,exact=True)



def expect_hub_button(control, disabled=False):
    control.page.mouse.move(0,0)
    expect(control).to_be_visible()
    expect(control).to_have_css("background-color", "rgb(57, 42, 70)")
    expect(control).to_have_css("background-image", "none")
    expect(control).to_have_css("border-top-color", "rgb(168, 138, 101)")
    expect(control).to_have_css("color", "rgb(240, 214, 172)")
    expect(control).to_have_css("font-weight", "500")
    expect(control).to_have_css("box-shadow", "none")
    if disabled:
        expect(control).to_be_disabled()
        expect(control).to_have_css("opacity", "0.45")
    else:
        expect(control).to_be_enabled()

def add_book(panel, title):
    panel.get_by_label("Book title").fill(title)
    panel.get_by_label("Author").fill("Fixture author")
    panel.get_by_label("Track only",exact=False).uncheck()
    panel.get_by_label("Total pages").fill("100")
    button(panel,"Add shared book").click()
    expect(panel.get_by_role("list",name="Shared catalogue and archive")).to_contain_text(title)


def catalogue_slot(panel, title):
    return panel.get_by_role("list",name="Shared catalogue and archive").locator("li",has_text=title)


def get_state(page):
    return page.evaluate("""async ({sdk,group})=>{
      const f=await import(sdk),{db}=window.wcFirebase;
      return (await f.getDocFromServer(f.doc(db,'wcGroups',group,'readingState','current'))).data();
    }""",{"sdk":namespace["sdk"]+"firestore.js","group":namespace["group"]})


def get_care(page):
    return page.evaluate("""async ({sdk,group})=>{
      const f=await import(sdk),{db}=window.wcFirebase;
      const pointer=(await f.getDocFromServer(f.doc(db,'wcGroups',group,'companionCare','_current'))).data();
      return (await f.getDocFromServer(f.doc(db,'wcGroups',group,'companionCare',pointer.careId))).data();
    }""",{"sdk":namespace["sdk"]+"firestore.js","group":namespace["group"]})


with namespace["sync_playwright"]() as playwright:
    browser=playwright.chromium.launch(executable_path=namespace["ns"]["shutil"].which("chromium"),
                                      args=["--no-proxy-server"])
    host=namespace["page_for"](browser,1280)
    reader=namespace["page_for"](browser,390)
    account=namespace["account"]
    account(host,"host")
    account(reader,"reader")
    namespace["ns"]["loaded_hub"](host,"Buddy")
    namespace["ns"]["joined_enter"](reader)
    expect(host.locator("#xpText")).to_contain_text("60 / 100 XP")
    expect(reader.locator("#xpText")).to_contain_text("60 / 100 XP")
    empty_wheel=tab(host,"wheel")
    empty_reader_wheel=tab(reader,"wheel")
    expect(empty_wheel.get_by_text("Add books to your Wheel List to get started.",exact=True)).to_be_visible()
    expect(empty_wheel.locator(".wheel-frame .wheel-center svg")).to_be_visible()
    expect_hub_button(button(empty_wheel,"Spin the wheel"),disabled=True)
    expect_hub_button(button(empty_wheel,"Add +"),disabled=True)
    expect(button(empty_reader_wheel,"Add +")).to_have_count(0)
    host_shelf=tab(host,"library")
    reader_shelf=tab(reader,"library")
    expect_hub_button(button(host_shelf,"Add shared book"))
    expect(reader_shelf.get_by_text("Private legacy title",exact=False)).to_have_count(0)
    host_shelf.get_by_label("Copy details from your previous local wheel").select_option("0")
    expect(host_shelf.get_by_label("Book title")).to_have_value("Private legacy title")
    expect(host_shelf.get_by_label("Track only",exact=False)).to_be_checked()
    expect(reader_shelf.get_by_text("Private legacy title",exact=False)).to_have_count(0)
    add_book(host_shelf,"The Clockwork Library")
    add_book(host_shelf,"The Midnight Train")
    add_book(host_shelf,"The Ember Archive")
    for title in ("The Clockwork Library","The Midnight Train"):
        expect(catalogue_slot(reader_shelf,title)).to_be_visible()
        expect(button(catalogue_slot(reader_shelf,title),"Add to wheel")).to_have_count(0)
    expect(button(reader_shelf,"Add shared book")).to_have_count(0)

    host_wheel=tab(host,"wheel")
    reader_wheel=tab(reader,"wheel")
    picker=host_wheel.get_by_label("Add from the shared bookshelf")
    for title in ("The Clockwork Library","The Midnight Train"):
        picker.select_option(label=title+" · Fixture author")
        expect_hub_button(button(host_wheel,"Add +"))
        button(host_wheel,"Add +").click()
        expect(host_wheel.get_by_role("list",name="Wheel List")).to_contain_text(title)
    def set_reader_permissions(permissions, role="admin"):
        host.evaluate("""async ({sdk,group,reader,permissions,role})=>{
          const f=await import(sdk),{db}=window.wcFirebase;
          await f.updateDoc(f.doc(db,'wcGroups',group),{
            roles:role?{[reader]:role}:{},adminPermissions:role?{[reader]:permissions}:{}
          });
        }""",{"sdk":namespace["sdk"]+"firestore.js","group":namespace["group"],
              "reader":namespace["ids"]["reader"],"permissions":permissions,"role":role})

    def wheel_actions(expected):
        for action in ("Add +","Remove from wheel","Spin the wheel","Clear selection","Start selected book"):
            if action in expected:
                expect(button(reader_wheel,action).first).to_be_visible()
            else:
                expect(button(reader_wheel,action)).to_have_count(0)

    wheel_actions(set())
    if preview:
        reader_wheel.screenshot(path=str(Path(preview)/"292-member-wheel-read-only.png"),animations="disabled")
    assert reader.evaluate("""async ({sdk,group})=>{
      const f=await import(sdk),{db}=window.wcFirebase;
      const ref=f.doc(db,'wcGroups',group,'readingState','current');
      const state=(await f.getDocFromServer(ref)).data();
      const writes=[
        f.updateDoc(ref,{winner:state.wheel[0],revision:state.revision+1}),
        f.updateDoc(ref,{wheel:state.wheel.slice(1),revision:state.revision+1}),
        f.setDoc(f.doc(db,'wcGroups',group,'readingBooks','unauthorized'),{
          title:'Unauthorized',author:'Fixture',pages:100,startedAt:null,archivedAt:null,rewardEligible:true
        })
      ];
      return (await Promise.allSettled(writes)).map(result=>result.reason?.code);
    }""",{"sdk":namespace["sdk"]+"firestore.js","group":namespace["group"]})==["permission-denied"]*3
    set_reader_permissions({})
    wheel_actions(set())
    set_reader_permissions({"wheelList":True})
    wheel_actions({"Add +","Remove from wheel"})
    set_reader_permissions({"wheel":True})
    wheel_actions({"Spin the wheel"})
    set_reader_permissions({})
    wheel_actions(set())
    expect(reader_wheel.get_by_role("list",name="Wheel List").locator("li")).to_have_count(2)
    expect(button(reader_wheel,"Spin the wheel")).to_have_count(0)
    spin=button(host_wheel,"Spin the wheel")
    expect_hub_button(spin)
    spin.hover()
    expect(spin).to_have_css("background-color", "rgb(73, 53, 89)")
    spin.focus()
    host.keyboard.press("Tab")
    host.keyboard.press("Shift+Tab")
    expect(spin).to_be_focused()
    expect(spin).to_have_css("outline-color", "rgb(229, 193, 139)")
    expect(spin).to_have_css("outline-style", "solid")
    spin.click()
    result=host_wheel.get_by_text("Selected: ",exact=False)
    expect(result).to_be_visible()
    selected=result.inner_text().removeprefix("Selected: ")
    expect(reader_wheel.get_by_text("Selected: "+selected,exact=True)).to_be_visible()
    expect_hub_button(button(host_wheel,"Start selected book"))
    expect_hub_button(button(host_wheel,"Spin the wheel"),disabled=True)
    set_reader_permissions({"wheel":True})
    wheel_actions({"Spin the wheel","Clear selection"})
    set_reader_permissions({"books":True})
    wheel_actions({"Start selected book"})
    set_reader_permissions({},role=None)
    wheel_actions(set())
    if preview:
        picker.select_option(label="The Ember Archive · Fixture author")
        host.mouse.move(0,0)
        host_wheel.screenshot(path=str(Path(preview)/"shared-wheel-desktop.png"),animations="disabled")
    expect(button(reader_wheel,"Start selected book")).to_have_count(0)
    button(host_wheel,"Start selected book").click()
    for page in (host,reader):
        shelf=tab(page,"library")
        expect(shelf.get_by_role("heading",name=selected,exact=True)).to_be_visible()
        button(shelf,"Begin my read").click()
        expect(button(shelf,"Save shared progress")).to_be_enabled()
    reader_shelf.get_by_label("Pages read",exact=True).fill("50")
    button(reader_shelf,"Save shared progress").click()
    expect(reader.locator('[data-panel="library"] .wc292-reading-status')).to_contain_text("reading-time limit")
    state=get_state(host)
    ids=namespace["ids"]
    namespace["subprocess"].run(["node",str(root/"tools/seed_shared_reading_emulators.cjs"),"-",str(rules),
                                  namespace["group"],state["current"],ids["host"],ids["reader"]],
                                 env={**os.environ,"NODE_PATH":str(modules),"FIRESTORE_EMULATOR_HOST":"127.0.0.1:8787"},check=True)
    host_shelf.get_by_label("Progress format").select_option("percent")
    host_shelf.get_by_label("Percentage complete",exact=True).fill("25")
    button(host_shelf,"Save shared progress").click()
    button(reader_shelf,"Save shared progress").click()
    for shelf in (host_shelf,reader_shelf):
        expect(shelf.get_by_role("list",name="Reader progress")).to_contain_text("25.0%")
        expect(shelf.get_by_role("list",name="Reader progress")).to_contain_text("50.0%")
    expect_hub_button(button(reader_shelf,"Save shared progress"))
    expect_hub_button(button(reader_shelf,"Finish my read"))
    if preview:
        reader.evaluate("window.scrollTo(0,0)")
        reader.screenshot(path=str(Path(preview)/"shared-progress-mobile.png"),animations="disabled")
    # Recipient earns completion and evolution credit while the host is away.
    host.locator("#returnMenu").click()
    button(reader_shelf,"Finish my read").click()
    expect(reader_shelf.get_by_text("You finished this book.")).to_be_visible()
    expect(button(reader_shelf,"Finish my read")).to_have_count(0)
    reader.locator('#gameShell [data-tab="home"]').click()
    expect(reader.locator("#xpText")).to_contain_text("35 / 150 XP")
    expect(reader.locator("#tokensText")).to_have_text("25")
    expect(reader.locator("#booksText")).to_have_text("2 / 2")
    expect(reader.locator("#bookCountNote")).to_have_text("4 books completed · 3 reward-eligible")
    namespace["ns"]["loaded_hub"](host,"Buddy")
    expect(host.locator("#xpText")).to_contain_text("35 / 150 XP")
    expect(host.locator("#booksText")).to_have_text("2 / 4")
    expect(host.locator("#speciesDisplay")).to_contain_text("Stage 2")
    expect(reader.locator("#speciesDisplay")).to_contain_text("Stage 2",timeout=20000)
    for page in (host,reader):
        expect(page.locator("#petPlaceholder img")).to_have_attribute("src","./assets/Creature_models/cat/Mysticcat-idle.png")
        page.evaluate("""() => {
          window.evolvedCareFrames = [];
          let action = 0;
          document.addEventListener('wc:companion-care', event => {
            if (event.detail === 'pet') action++;
          });
          const holder = document.querySelector('#petPlaceholder');
          holder.addEventListener('load', event => {
            const img = event.target;
            if (img.dataset.pose === 'pet' && img.currentSrc.startsWith('blob:') &&
                !window.evolvedCareFrames.some(frame => frame.action === action))
              window.evolvedCareFrames.push({action, width:img.naturalWidth, height:img.naturalHeight});
          }, true);
        }""")
    host_shelf=tab(host,"library")
    reader.locator('#gameShell [data-tab="home"]').click()
    reader.evaluate("""() => {
      window.readingTestCareEvents = [];
      document.addEventListener('wc:companion-care', event => window.readingTestCareEvents.push(event.detail));
    }""")
    expect(reader.locator("#pet")).to_be_enabled()
    button(host_shelf,"Finish my read").evaluate("button => button.click()")
    reader.locator("#pet").click()
    expect(host_shelf.get_by_text("You finished this book.")).to_be_visible(timeout=25000)
    expect(button(host_shelf,"Finish my read")).to_have_count(0)
    expect(reader.locator("#xpText")).to_contain_text("40 / 175 XP")
    expect(reader.locator("#message")).to_contain_text("+5 XP")
    assert reader.evaluate("window.readingTestCareEvents") == ["pet"]
    ledger=get_care(reader)
    assert ledger["earned"] == 5
    reader.wait_for_function("evolvedCareFrames.length === 1")
    pet_asset = reader.locator("#petPlaceholder img")
    expect(pet_asset).to_have_attribute("data-pose","idle")
    reader.locator("#pet").click()
    expect(reader.locator("#message")).to_contain_text("animation only")
    assert get_care(reader) == ledger
    assert reader.evaluate("window.readingTestCareEvents") == ["pet","pet"]
    reader.wait_for_function("evolvedCareFrames.length === 2")
    assert reader.evaluate("evolvedCareFrames.every(({action,width,height}, index) => action === index + 1 && width === 512 && height === 512)")
    assert host.evaluate("evolvedCareFrames.length === 0")
    print("Joined Mystic Cat rendered real pet frames for earned care and cooldown preview; no remote pose.",flush=True)
    reader_shelf=tab(reader,"library")

    expect_hub_button(button(host_shelf,"Archive shared book"))
    button(host_shelf,"Archive shared book").click()
    expect(reader_shelf.get_by_text("There is no current shared book.")).to_be_visible()
    expect(catalogue_slot(reader_shelf,selected)).to_contain_text("Archived · Finished by you")
    expect_hub_button(button(catalogue_slot(host_shelf,selected),"Restore shared book"))
    button(catalogue_slot(host_shelf,selected),"Restore shared book").click()
    expect(reader_shelf.get_by_text("You finished this book.")).to_be_visible()
    reader.locator("#returnMenu").click()
    namespace["ns"]["joined_enter"](reader)
    reader_shelf=tab(reader,"library")
    expect(reader_shelf.get_by_text("You finished this book.")).to_be_visible()
    expect(reader_shelf.get_by_role("list",name="Reader progress")).to_contain_text("100.0% · Finished")

    # Delegated Wheel List controls appear and disappear with the live role.
    def delegate(enabled):
        host.evaluate("""async ({sdk,group,reader,enabled})=>{
          const f=await import(sdk),{db}=window.wcFirebase;
          return f.updateDoc(f.doc(db,'wcGroups',group),{
            roles:{[reader]:'admin'},adminPermissions:{[reader]:{wheelList:enabled}}
          });
        }""",{"sdk":namespace["sdk"]+"firestore.js","group":namespace["group"],"reader":ids["reader"],"enabled":enabled})
    delegate(True)
    expect(button(catalogue_slot(reader_shelf,selected),"Remove from wheel")).to_be_visible()
    expect(button(reader_shelf,"Add shared book")).to_have_count(0)
    delegate(False)
    expect(button(catalogue_slot(reader_shelf,selected),"Remove from wheel")).to_have_count(0)

    # Authentication change closes the old Hub and cannot render its catalogue for the outsider.
    reader.evaluate("() => window.wcFirebase.auth.signOut()")
    expect(reader.locator("#wcAccountGate")).to_be_visible()
    account(reader,"outsider")
    namespace["ns"]["open_list"](reader,"Buddy")
    expect(reader.locator("#companionList")).not_to_contain_text("Fixture Buddy Read")
    expect(reader.get_by_text(selected,exact=True)).to_have_count(0)
    reader.evaluate("() => window.wcFirebase.auth.signOut()")
    expect(reader.locator("#wcAccountGate")).to_be_visible()
    account(reader,"reader")
    namespace["ns"]["joined_enter"](reader)
    expect(tab(reader,"library").get_by_text("You finished this book.")).to_be_visible()
    for page in (host,reader):
        page.locator('#gameShell [data-tab="home"]').click()
        expect(page.locator("#xpText")).to_contain_text("40 / 175 XP")
        expect(page.locator("#tokensText")).to_have_text("50")
        expect(page.locator("#booksText")).to_have_text("2 / 4")
        expect(page.locator("#bookCountNote")).to_have_text("4 books completed · 3 reward-eligible")
    assert host.evaluate("""() => {
      const state=JSON.parse(localStorage.getItem('wheel-child-prototype-v01'));
      return [state.xp,state.tokens,state.books,state.actualBooks,state.eligibleReads,state.wc287CareXP];
    }""")==[65,0,1.5,3,2,5]
    assert namespace["seen"]=={"127.0.0.1:9099","127.0.0.1:8787"}
    assert not namespace["page_errors"],namespace["page_errors"]
    print("Paired official Auth + Firestore Chromium: private legacy hydration, wheel, authoritative winner, pages/percent, pacing, finish once, archive, restore, reopen, live granular role boundaries, account isolation, host-away rewards, two distinct XP awards, one evolution credit, token rollover, simultaneous care and completion, cooldown preview, host-authorized Stage 2 and untouched private reading counters passed. Dark wheel/bookshelf buttons, disabled/hover/keyboard focus, each granular wheel permission, role revocation, denied member writes and mobile reading controls passed.")
    browser.close()
