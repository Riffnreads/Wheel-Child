"""Run actual paired, signed-in Chromium sessions with official local Firebase emulators."""
import os
from pathlib import Path
import sys

if len(sys.argv)!=4:
    raise SystemExit("Usage: python tools/check_shared_reading_browser.py 290_BROWSER_RUNNER NODE_MODULES COMPLETE_292_RULES")
runner, modules, rules = (Path(arg).resolve() for arg in sys.argv[1:])
root=Path(__file__).resolve().parents[1]
prefix, boundary, _=runner.read_text().partition("with sync_playwright() as p:")
assert boundary
source='seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")'
assert prefix.count(source)==1
prefix=prefix.replace(source,'''saves[0]["data"]["wheel-child-tbr-v02"]=json.dumps(["Private legacy title"])
saves[0]["data"]["wc179-wheel-authors"]=json.dumps({"Private legacy title":"Legacy author"})
seed["host"][ns["REG"]]=json.dumps(saves)
seed_script=root/"tools/seed_shared_reading_emulators.cjs"''')
prefix=prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                      '2de10c925e656032ca9ea3a4ea48f8d9c35c5f41df6b5e29266716ad6f6bfac9')
namespace={"__file__":str(runner)}
original=sys.argv
try:
    sys.argv=[str(runner),str(root),str(modules),str(rules)]
    exec(compile(prefix,str(runner),"exec"),namespace)
finally:
    sys.argv=original
expect=namespace["expect"]
preview=os.environ.get("WC_SHARED_READING_SCREENSHOTS")


def tab(page, name):
    page.locator(f'#gameShell [data-tab="{name}"]').click()
    panel=page.locator(f'#gameShell [data-panel="{name}"]')
    expect(panel).to_be_visible()
    return panel.locator(".wc292-reading").last


def button(panel, name):
    return panel.get_by_role("button",name=name,exact=True)


def add_book(panel, title):
    panel.get_by_label("Book title").fill(title)
    panel.get_by_label("Author").fill("Fixture author")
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
    host_shelf=tab(host,"library")
    reader_shelf=tab(reader,"library")
    expect(reader_shelf.get_by_text("Private legacy title",exact=False)).to_have_count(0)
    host_shelf.get_by_label("Copy details from your previous local wheel").select_option("0")
    expect(host_shelf.get_by_label("Book title")).to_have_value("Private legacy title")
    expect(reader_shelf.get_by_text("Private legacy title",exact=False)).to_have_count(0)
    add_book(host_shelf,"The Clockwork Library")
    add_book(host_shelf,"The Midnight Train")
    for title in ("The Clockwork Library","The Midnight Train"):
        expect(catalogue_slot(reader_shelf,title)).to_be_visible()
        expect(button(catalogue_slot(reader_shelf,title),"Add to wheel")).to_have_count(0)
        button(catalogue_slot(host_shelf,title),"Add to wheel").click()
    expect(button(reader_shelf,"Add shared book")).to_have_count(0)

    host_wheel=tab(host,"wheel")
    reader_wheel=tab(reader,"wheel")
    expect(reader_wheel.get_by_role("list",name="Wheel List").locator("li")).to_have_count(2)
    expect(button(reader_wheel,"Spin the wheel")).to_have_count(0)
    button(host_wheel,"Spin the wheel").click()
    result=host_wheel.get_by_text("Selected: ",exact=False)
    expect(result).to_be_visible()
    selected=result.inner_text().removeprefix("Selected: ")
    expect(reader_wheel.get_by_text("Selected: "+selected,exact=True)).to_be_visible()
    if preview:
        host.screenshot(path=str(Path(preview)/"shared-wheel-desktop.png"),animations="disabled")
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
    if preview:
        reader.screenshot(path=str(Path(preview)/"shared-progress-mobile.png"),animations="disabled")
    for shelf in (host_shelf,reader_shelf):
        button(shelf,"Finish my read").click()
        expect(shelf.get_by_text("You finished this book.")).to_be_visible()
        expect(button(shelf,"Finish my read")).to_have_count(0)

    button(host_shelf,"Archive shared book").click()
    expect(reader_shelf.get_by_text("There is no current shared book.")).to_be_visible()
    expect(catalogue_slot(reader_shelf,selected)).to_contain_text("Archived · Finished by you")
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
        expect(page.locator("#xpText")).to_contain_text("60 / 100 XP")
    assert namespace["seen"]=={"127.0.0.1:9099","127.0.0.1:8787"}
    assert not namespace["page_errors"],namespace["page_errors"]
    print("Paired official Auth + Firestore Chromium: private legacy hydration, wheel, authoritative winner, pages/percent, pacing, finish once, archive, restore, reopen, live granular role boundaries, account isolation and unchanged XP passed.")
    browser.close()
