"""Check visible profile and adventure UI using the actual entry and loopback emulators."""
import os
from pathlib import Path
import sys

if len(sys.argv) != 4:
    raise SystemExit("Usage: python tools/check_profile_stats_browser.py BROWSER_KIT NODE_MODULES COMPLETE_292_RULES")
runner, modules, rules = (Path(arg).resolve() for arg in sys.argv[1:])
candidate = Path(__file__).resolve().parents[1]
baseline = os.environ.get("WC_PROFILE_BASELINE")
root = Path(baseline) if baseline else candidate
prefix, boundary, _ = runner.read_text().partition("with sync_playwright() as p:")
assert boundary
prefix = prefix.replace("page.set_default_timeout(8500)", "page.set_default_timeout(30000)")
prefix = prefix.replace('seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")',
                        f'seed_script = Path({str(candidate/"tools/seed_shared_reading_emulators.cjs")!r})')
prefix = prefix.replace("group = ids", f'''subprocess.run(
 ["node",{str(candidate/"tools/seed_profile_stats_emulators.cjs")!r},str(candidate),json.dumps(ids)],
 env=env,check=True)
group = ids''')
prefix = prefix.replace("3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d",
                        "e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6")
ns = {"__file__":str(runner)}
sys.argv = [str(runner),str(root),str(modules),str(rules)]
exec(compile(prefix,str(runner),"exec"),ns)
expect = ns["expect"]
ids = ns["ids"]
profile_values = ("Solo","Buddy","Companions","Books")

def open_profile(page):
    page.locator("#wcMusicToggle").click()
    page.locator("#wcSettingsProfile").click()
    expect(page.locator("#wcProfileOverlay")).to_be_visible()

def expect_counts(page, own):
    for field,value in zip(profile_values,own,strict=True):
        expect(page.locator("#wcProfile"+field)).to_have_text(str(value),timeout=12000)

def list_cards(page,count):
    expect(page.locator("#companionList .wc-save-card")).to_have_count(count)
    expect(page.locator("#companionList").get_by_text("My Hosted Book Club",exact=True)).to_have_count(2)
    expect(page.locator("#companionList")).not_to_contain_text("Book club pending")
    expect(page.locator("#companionList")).not_to_contain_text("Book club removed")
    expect(page.locator("#companionList")).not_to_contain_text("Old local placeholder")

def host_edit(host,action):
    host.evaluate("""async ({sdk,group,ids,action})=>{
      const f=await import(sdk),{db}=window.wcFirebase;
      if(action==='publish') {
        await f.setDoc(f.doc(db,'wcGroups',ids.host+'_extra4','companion','current'),{
          species:'cat',name:'Newly published Kitten',stage:0,xp:0,level:1,happiness:80
        });
      }else if(action==='remove'){
        await f.updateDoc(f.doc(db,'wcGroups',group),{memberIds:[ids.host]});
      }else{
        await f.setDoc(f.doc(db,'wcBuddyInvites',group+'_'+ids.reader),{
          groupId:group,groupName:'Fixture Buddy Read',fromId:ids.host,toId:ids.reader,
          status:'pending',createdAt:f.serverTimestamp()
        });
      }
    }""",{"sdk":ns["sdk"]+"firestore.js","group":ns["group"],"ids":ids,"action":action})

with ns["sync_playwright"]() as playwright:
    browser = playwright.chromium.launch(executable_path=ns["ns"]["shutil"].which("chromium"),
                                         args=["--no-proxy-server"])
    reader = ns["page_for"](browser,390)
    ns["account"](reader,"reader")
    open_profile(reader)
    if baseline:
        expect_counts(reader,(0,1,3,1))
        reader.locator("#wc225Buddy").click()
        list_cards(reader,6)
        print("Baseline 291 rendered 1 Buddy Read and 3 companion entries against a 6-card Buddy list.",flush=True)
    else:
        host = ns["page_for"](browser,1280)
        ns["account"](host,"host")
        expect_counts(reader,(0,6,6,1))
        host_edit(host,"publish")
        expect_counts(reader,(0,6,7,1))
        expect(reader.locator("#wc247gIncoming")).to_be_visible()
        if shot:=os.environ.get("WC_PROFILE_PREVIEW"):
            reader.locator("#wcProfileOverlay .wc-profile-card").screenshot(path=shot,animations="disabled")
        reader.locator("#wc225Solo").click()
        expect(reader.locator("#adventureListTitle")).to_have_text("Your Solo Adventures")
        expect(reader.get_by_text("No saved adventures yet",exact=True)).to_be_visible()
        expect(reader.locator("#backToAdventures")).to_have_text("← Back to Profile")
        reader.locator("#backToAdventures").click()
        expect(reader.locator("#wcProfileOverlay")).to_be_visible()
        expect(reader.locator("#wc225Solo")).to_be_focused()
        reader.locator("#wc225Buddy").click()
        expect(reader.locator("#adventureListTitle")).to_have_text("Your Buddy Reads")
        list_cards(reader,6)
        expect(reader.locator("#companionList")).to_contain_text("Newly published Kitten")
        expect(reader.locator("#backToAdventures")).to_have_text("← Back to Profile")
        reader.locator("#backToAdventures").click()
        expect(reader.locator("#wc225Buddy")).to_be_focused()
        reader.locator("#wcProfileClose").click()
        for tab in ("showSoloSaves","showBuddySaves"):
            reader.locator("#"+tab).click()
            expect(reader.locator("#backToAdventures")).to_have_text("← My Adventures")
            reader.locator("#backToAdventures").click()
            expect(reader.locator("#adventuresPanel")).to_be_visible()
            expect(reader.locator("#wcProfileOverlay")).to_be_hidden()
        open_profile(reader)

        ns["ns"]["loaded_hub"](host,"Buddy")
        ns["open_readers"](host)
        host.locator('#wcSocialBody [role="button"][aria-label="View reader profile"]').filter(has_text="reader").click()
        stats=host.locator("#wc234Reader .wc234-grid")
        expect(stats.locator(".wc-profile-stat").filter(has_text="Buddy Reads").locator("strong")).to_have_text("6",timeout=15000)
        expect(stats.locator(".wc-profile-stat").filter(has_text="Companions").locator("strong")).to_have_text("7")
        host.evaluate("""() => {
          const dialog=document.querySelector('#wc234Reader');
          window.fixtureBuddyTotals=[];
          new MutationObserver(()=>{
            const field=[...dialog.querySelectorAll('.wc-profile-stat')].find(row=>row.textContent.includes('Buddy Reads'));
            if(field)window.fixtureBuddyTotals.push(Number(field.querySelector('strong').textContent));
          }).observe(dialog,{childList:true,subtree:true,characterData:true});
        }""")
        host_edit(host,"remove")
        expect_counts(reader,(0,5,6,1))
        expect(stats.locator(".wc-profile-stat").filter(has_text="Buddy Reads").locator("strong")).to_have_text("5",timeout=15000)
        host_edit(host,"invite")
        expect_counts(reader,(0,5,6,1))
        reader.locator("#wc247gIncoming").click()
        row = reader.locator("#wcSocialBody .wc-row").filter(has_text="Fixture Buddy Read")
        row.get_by_role("button",name="Accept",exact=True).click()
        expect(row).to_have_count(0)
        reader.locator("#wcSocialClose").click()
        expect(reader.locator("#wcProfileOverlay")).to_be_visible()
        expect_counts(reader,(0,6,7,1))
        expect(stats.locator(".wc-profile-stat").filter(has_text="Buddy Reads").locator("strong")).to_have_text("6",timeout=15000)
        assert set(host.evaluate("window.fixtureBuddyTotals"))=={5,6}
        reader.locator("#wc225Buddy").click()
        list_cards(reader,6)
        reader.reload()
        expect(reader.locator("#showExisting")).to_be_visible(timeout=20000)
        open_profile(reader)
        expect_counts(reader,(0,6,7,1))
        reader.locator("#wc225Buddy").click()
        list_cards(reader,6)
        reader.locator("#companionList .wc-save-card",has_text="Fixture Buddy Read").click()
        reader.locator(".wc247g-joined-preview button",has_text="Enter").click()
        expect(reader.locator("body[data-wc-joined-hub] #gameShell")).to_be_visible()
        host.locator("#wc234Reader").get_by_role("button",name="← Back",exact=True).click()
        host.locator("#wcSocialClose").click()
        for page in (host,reader):
            page.locator('#gameShell [data-tab="home"]').click()
            expect(page.locator("#speciesDisplay")).to_have_text("Kitten · Stage 1")
            expect(page.locator("#pet")).to_be_enabled()
            page.wait_for_function("""() => performance.getEntriesByType('resource')
                .some(entry => entry.name.endsWith('/Kitten-Pet.png') && entry.responseEnd > 0)""")
        frame=ns["ns"]["expect_kitten_pet_frame"]
        events=ns["ns"]["care_events"]
        frame(host)
        expect(host.locator("#message")).to_contain_text("+5 XP")
        expect(reader.locator("#xpText")).to_contain_text("65 / 100 XP")
        assert events(host)==["pet"] and not events(reader)
        expect(host.locator("#petPlaceholder img")).to_have_attribute("data-pose","idle")
        frame(host)
        expect(host.locator("#message")).to_contain_text("animation only")
        expect(reader.locator("#xpText")).to_contain_text("65 / 100 XP")
        assert events(host)==["pet","pet"] and not events(reader)
        frame(reader)
        expect(reader.locator("#message")).to_contain_text("happiness")
        assert events(reader)==["pet"] and events(host)==["pet","pet"]
        host.locator("#returnMenu").click()
        ns["ns"]["loaded_hub"](host,"Solo")
        host.locator('#gameShell [data-tab="home"]').click()
        expect(host.locator("#speciesDisplay")).to_contain_text("Tide Otter")
        host.locator("#pet").click()
        expect(host.locator("#speciesDisplay")).to_contain_text("Tide Otter")
        solo=ns["ns"]["state"](host)
        assert [solo["xp"],solo["tokens"],solo["books"]]==[2,17,2],solo
        reader.locator("#returnMenu").click()
        ns["ns"]["open_list"](reader,"Buddy")
        expect(reader.locator("#backToAdventures")).to_have_text("← My Adventures")
        reader.locator("#backToAdventures").click()
        open_profile(reader)
        reader.locator("#wc225Buddy").click()
        reader.evaluate("() => window.wcFirebase.auth.signOut()")
        expect(reader.locator("#wcAccountGate")).to_be_visible()
        ns["account"](reader,"outsider")
        open_profile(reader)
        expect_counts(reader,(0,0,0,0))
        reader.locator("#wcProfileClose").click()
        ns["ns"]["open_list"](reader,"Buddy")
        expect(reader.locator("#backToAdventures")).to_have_text("← My Adventures")
        assert not ns["page_errors"],ns["page_errors"]
        print("292 rendered 0 Solo, 6 Buddy, 7 companions, 1 completed; live publication, mutual friend stats, removal and rejoin, both back routes, refresh and other account passed. Official emulator pairing also confirmed actual Kitten pet and cooldown preview frames, actor-only events, and Solo Tide Otter care and stage preservation.",flush=True)
    browser.close()
