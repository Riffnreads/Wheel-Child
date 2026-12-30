"""Exercise index(1).html in isolated Chromium contexts with routed Firebase fixtures."""
import json
import os
import mimetypes
from copy import deepcopy
from urllib.parse import unquote
from pathlib import Path
import re
import shutil
import subprocess
import time

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENTRY = "http://127.0.0.1/Wheel-Child/index%281%29.html"
BASE_URL = ENTRY.rsplit("/", 1)[0] + "/"
SDK = "https://www.gstatic.com/firebasejs/11.10.0/firebase-"
KEY = "wheel-child-prototype-v01"
ACTIVE = "wheel-child-active-companion-v01"
REG = "wheel-child-companions-v01"
GROUP = "host_buddy"
GROUP_REF = f"wcGroups/{GROUP}"
CURRENT = GROUP_REF + "/companion/current"
POINTER = GROUP_REF + "/companionCare/_current"
LEDGER = GROUP_REF + "/companionCare/otter"
NOW = int(time.time() * 1000)

HTML = (ROOT / "index(1).html").read_text()
STUB = (ROOT / "tools/fixtures/shared-care-browser.mjs").read_text()
LOCAL = {}
SCRIPTS = 0
for attributes, body in re.findall(r"<script\b([^>]*)>(.*?)</script>", HTML, re.S):
    src = re.search(r' src="([^"]+)"', attributes)
    if src:
        path = src[1]
        assert path.startswith("scripts/")
        body = (ROOT / path.split("?", 1)[0]).read_text()
        LOCAL[path] = (body, "text/javascript")
    mode = "module" if 'type="module"' in attributes else "commonjs"
    subprocess.run(["node", "--check", "--input-type=" + mode], input=body, text=True, check=True)
    SCRIPTS += 1
for path in re.findall(r'rel="stylesheet" href="(styles/[^"]+)"', HTML):
    LOCAL[path] = ((ROOT / path.split("?",1)[0]).read_text(), "text/css")

creature = {"id": "otter", "name": "Tide", "species": "otter", "otterEvolvedStage": 1,
            "happinessEvolutionUnlocked": 1, "books": 2, "actualBooks": 3, "eligibleReads": 2, "happiness": 100,
            "happinessUpdated": NOW - 60_480_000, "xp": 97, "tokens": 7}
original = {**creature, "activeCreatureId": "otter", "companionName": "Tide", "title": "Fixture book",
            "page": 18, "total": 150, "creatures": [creature, {"id": "cat", "name": "Una",
            "species": "cat", "happiness": 80}], "rewardCycle": 0, "care": {}, "careHappiness": {}}
buddy = {"id": "buddy", "mode": "buddy", "group": "Fixture Buddy Read", "name": "Tide", "species": "otter",
         "data": {KEY: json.dumps(original)}}
solo = {**buddy, "id": "solo", "mode": "solo", "group": "Fixture Solo",
        "data": {KEY: json.dumps({**original, "happiness": 80, "happinessUpdated": NOW})}}
docs = {
    "users/host": {"username": "host"},
    "users/reader": {"username": "reader"},
    "users/host/adventures/main": {"snapshot": {REG: json.dumps([buddy, solo]), ACTIVE: None, KEY: None}},
    "users/reader/adventures/main": {"snapshot": {REG: "[]", ACTIVE: None, KEY: None}},
    GROUP_REF: {"hostId": "host", "name": "Fixture Buddy Read", "memberIds": ["host", "reader", "admin"], "roles": {"admin": "admin"},
                "adminPermissions": {"admin": {"invite": True}}},
    f"wcBuddyInvites/{GROUP}_reader": {"groupId": GROUP, "fromId": "admin", "toId": "reader", "status": "accepted"},
    CURRENT: {"species": "otter", "stage": 1, "name": "Tide", "xp": 97, "level": 1, "happiness": 100}
}
versions = {}
baseline = deepcopy(docs)
writes = []
care_commits = 0
care_reads = 0
reject_next_care = False


def put(ref, data, merge=False):
    docs[ref] = {**docs.get(ref, {}), **data} if merge else data
    versions[ref] = versions.get(ref, 0) + 1
    writes.append(ref)


def store(_source, operation, value):
    global reject_next_care, care_commits, care_reads
    if operation == "get":
        return docs.get(value)
    if operation == "read":
        ref, prior = value["ref"], value["prior"]
        # Only publishing reads the legacy presentation before reading the ledger.
        # Count action reads separately so a background publish cannot mask or mimic a click.
        if ref in (LEDGER, GROUP_REF + "/companionCare/cat") and CURRENT not in prior:
            care_reads += 1
        return {"data": docs.get(ref), "version": versions.get(ref, 0)}
    if operation == "query":
        ref = value if isinstance(value, str) else value["path"]
        conditions = [] if isinstance(value, str) else value["conditions"]
        results = [(key, data) for key, data in docs.items()
                   if key.rsplit("/", 1)[0] == ref]
        for terms in conditions:
            if not terms:
                continue
            field, comparison, target = terms
            if comparison == "==":
                results = [(key, data) for key, data in results if data.get(field) == target]
            elif comparison == "array-contains":
                results = [(key, data) for key, data in results if target in data.get(field, [])]
        return results
    if operation == "set":
        put(*value)
    elif operation == "commit":
        if any(change[0] in (LEDGER, GROUP_REF + "/companionCare/cat") for change in value["changes"]):
            care_commits += 1
        if reject_next_care and any(change[0] == LEDGER for change in value["changes"]):
            reject_next_care = False
            raise ValueError("Fixture rejected care.")
        if any(versions.get(path, 0) != version for path, version in value["reads"]):
            return False
        for change in value["changes"]:
            put(*change)
        return True
    else:
        raise AssertionError(operation)


def page_for(browser, width, fixture):
    context = browser.new_context(offline=True, service_workers="block", viewport={"width": width, "height": 900}, reduced_motion="reduce")
    loaded, errors = set(), []
    if fixture:
        context.expose_binding("fixtureStore", store)
        context.add_init_script("""localStorage.setItem('wc236TutorialEnabled','off');
            localStorage.setItem('wc240SoloTutorialDismissed','yes');
            window.fixtureCareEvents = [];
            document.addEventListener('wc:companion-care', event => window.fixtureCareEvents.push(event.detail));""")

    def route(request):
        url = request.request.url
        if url == ENTRY:
            content = (HTML, "text/html; charset=utf-8")
        elif url.startswith(BASE_URL) and url[len(BASE_URL):] in LOCAL:
            content = LOCAL[url[len(BASE_URL):]]
        elif fixture and url.startswith(tuple(BASE_URL + folder for folder in ("assets/", "scripts/", "styles/"))):
            asset = (ROOT / unquote(url[len(BASE_URL):].split("?",1)[0])).resolve()
            if any(asset.is_relative_to(ROOT / folder) for folder in ("assets","scripts","styles")) and asset.is_file():
                request.fulfill(path=asset, content_type=mimetypes.guess_type(asset.name)[0])
            else:
                request.abort()
            return
        elif fixture and url in {SDK + name + ".js" for name in ("app", "auth", "firestore")}:
            content = (STUB if url.endswith("firebase-app.js") else
                       'export * from "./firebase-app.js";', "text/javascript")
        else:
            request.abort()
            return
        loaded.add(url)
        request.fulfill(body=content[0], content_type=content[1], headers={"Access-Control-Allow-Origin": "*"})

    context.route("**/*", route)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(ENTRY, timeout=30000)
    assert {ENTRY, *(BASE_URL + path for path in LOCAL)} <= loaded
    return page, errors


def signin(page, user):
    page.locator("#wcAuthEmail").fill(user + "@fixture.test")
    page.locator("#wcAuthPassword").fill("fixture-password")
    page.locator("#wcAuthSubmit").click()
    page.locator("#wcAccountGate").wait_for(state="hidden")
    # Tutorials are not the target of the gameplay fixture.
    page.locator("#showExisting").wait_for(state="visible")


def click(page, selector):
    page.locator(selector).click(timeout=8000)


def expect_kitten_pet_frame(page):
    # Observe before clicking so a loaded browser can still verify a short pose
    # after the input and renderer have already returned to idle.
    page.evaluate("""() => {
      const holder = document.querySelector('#petPlaceholder');
      window.fixtureKittenFrame = false;
      const observer = new MutationObserver(() => {
        const image = holder.querySelector('img');
        if (image?.dataset.pose === 'pet' && image.srcset.endsWith('/cat/base/1/pet.png')) {
          window.fixtureKittenFrame = true;
          observer.disconnect();
        }
      });
      observer.observe(holder,{subtree:true,childList:true,attributes:true,attributeFilter:['data-pose','srcset']});
    }""")
    click(page, "#pet")
    page.wait_for_function("window.fixtureKittenFrame", timeout=6000)


def open_list(page, mode):
    click(page, "#showExisting")
    click(page, "#show" + mode + "Saves")


def open_companion_tab(page):
    # Buddy Hub initializes on Home after restoring the adventure.
    expect(page.locator('#gameShell [data-panel="buddyHome"]')).to_be_visible(timeout=15000)
    page.locator('#gameShell [data-tab="home"]').click(timeout=15000)
    expect(page.locator('#gameShell [data-panel="home"]')).to_be_visible()


def joined_enter(page):
    open_list(page, "Buddy")
    page.locator("#companionList button.wc-save-card", has_text="Fixture Buddy Read").click()
    page.locator(".wc247g-joined-preview button", has_text="Enter").click()
    open_companion_tab(page)
    page.locator("body[data-wc-joined-hub] #companionName").wait_for(timeout=8000)


def loaded_hub(page, mode):
    open_list(page, mode)
    page.locator("#companionList button.wc-save-card").first.click()
    click(page, "#enterCompanion")
    page.wait_for_function("document.body?.dataset.wcScreen === 'game'", timeout=15000)
    if mode == "Buddy":
        open_companion_tab(page)


def care_events(page):
    return page.evaluate("window.fixtureCareEvents")


def state(page):
    return page.evaluate("(key) => JSON.parse(localStorage.getItem(key))", KEY)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    for width in (1280, 390):
        page, errors = page_for(browser, width, False)
        page.locator("#wcAuthSubmit").wait_for()
        assert not errors, errors
        page.context.close()
    print(f"{SCRIPTS} scripts parse in declared modes. Offline desktop/mobile sign-in entry passed.")
    host, host_errors = page_for(browser, 1280, True)
    reader, reader_errors = page_for(browser, 390, True)
    signin(reader, "reader")
    joined_enter(reader)
    expect(reader.locator("#happyText")).to_have_text("100%")
    expect(reader.locator("#booksText")).to_have_text("— / 4")
    expect(reader.locator("#bookCountNote")).to_have_text("Book counts unavailable")
    private_before = state(reader)
    signin(host, "host")
    loaded_hub(host, "Buddy")
    expect(reader.locator("#happyText")).to_have_text("93%",timeout=25000)
    assert "97 / 100 XP" in host.locator("#xpText").inner_text()
    expect(reader.locator("#booksText")).to_have_text("2 / 4")
    expect(reader.locator("#bookCountNote")).to_have_text("3 books completed · 2 reward-eligible")
    assert docs[POINTER]["evolution"] == {"progress":2,"completed":3,"eligible":2}
    assert docs[POINTER]["careId"] == "otter"
    assert set(docs[CURRENT]) == {"species", "name", "stage", "xp", "level", "happiness"}
    put(CURRENT, {**docs[CURRENT], "happiness": 100})
    assert docs[POINTER]["careId"] == "otter"
    reject_next_care = True
    click(reader, "#feed")
    expect(reader.locator("#message")).to_contain_text("Fixture rejected care.")
    assert care_events(reader) == [] and care_events(host) == []
    click(reader, "#pet")
    host.wait_for_function("document.querySelector('#xpText').textContent.includes('2 / 125 XP')")
    expect(reader.locator("#xpText")).to_contain_text("2 / 125 XP")
    assert state(host)["tokens"] == 17
    reader.wait_for_function("window.fixtureCareEvents.length === 1")
    assert care_events(reader) == ["pet"] and care_events(host) == []
    click(host, "#pet")
    host.wait_for_function("document.querySelector('#message').textContent.includes('Companion cared for')")
    assert care_events(host) == ["pet"] and care_events(reader) == ["pet"]
    assert docs[LEDGER]["earned"] == 5
    assert set(docs[LEDGER]["happyAt"]) == {"host", "reader"}
    assert reader.evaluate("(key) => localStorage.getItem(key)", ACTIVE) is None
    # Both accounts have pet on both cooldowns. These are local animation previews.
    for page in (host, reader):
        assert "XP in " in page.locator("#wc-care-status-pet").inner_text()
        assert "Happiness in " in page.locator("#wc-care-status-pet").inner_text()
        before = deepcopy(docs[LEDGER]), care_reads, care_commits
        events = care_events(page)
        click(page, "#pet")
        expect(page.locator("#message")).to_have_text("Care animation only while rewards are on cooldown.")
        assert care_events(page) == events + ["pet"]
        assert (docs[LEDGER],care_reads,care_commits) == before
        page.locator("#pet").dispatch_event("click", {"detail": 2, "bubbles": True})
        assert care_events(page) == events + ["pet"]
    put(LEDGER, {**docs[LEDGER], "happiness": 60 * 8640000})
    expect(reader.locator("#happyText")).to_have_text("60%")
    click(host, "#play")
    expect(host.locator("#message")).to_contain_text("+10 XP")
    click(reader, "#play")
    expect(reader.locator("#message")).to_contain_text("+3 happiness")
    assert "+10 XP" not in reader.locator("#message").inner_text()
    assert docs[LEDGER]["earned"] == 15

    # A synthetic older shared stamp makes XP ready while this reader's feed
    # happiness remains on cooldown. The browser still goes through real app code.
    old = deepcopy(docs[LEDGER])
    old["xpAt"]["feed"] = NOW - 43_200_000
    old["happyAt"]["reader"]["feed"] = NOW
    put(LEDGER, old)
    expect(reader.locator("#wc-care-status-feed")).to_contain_text("XP ready")
    expect(reader.locator("#wc-care-status-feed")).to_contain_text("Happiness in")
    click(reader, "#feed")
    expect(reader.locator("#message")).to_contain_text("+15 XP")
    assert "happiness" not in reader.locator("#message").inner_text()
    assert docs[LEDGER]["happyAt"]["reader"]["feed"] == NOW
    expect(host.locator("#xpText")).to_contain_text("27 / 125 XP")
    assert care_events(reader) == ["pet", "pet", "play", "feed"]
    assert care_events(host) == ["pet", "pet", "play"]

    old = deepcopy(docs[LEDGER])
    old["xpAt"]["feed"] = NOW - 43_200_000
    old["happyAt"]["host"]["feed"] = NOW
    put(LEDGER, old)
    expect(host.locator("#wc-care-status-feed")).to_contain_text("XP ready")
    expect(host.locator("#wc-care-status-feed")).to_contain_text("Happiness in")
    reject_next_care = True
    click(host, "#feed")
    expect(host.locator("#message")).to_contain_text("Fixture rejected care.")
    assert care_events(host) == ["pet", "pet", "play"]
    click(host, "#feed")
    expect(host.locator("#message")).to_contain_text("+15 XP")
    assert "happiness" not in host.locator("#message").inner_text()
    assert docs[LEDGER]["happyAt"]["host"]["feed"] == NOW
    assert care_events(host) == ["pet", "pet", "play", "feed"]
    expect(reader.locator("#xpText")).to_contain_text("42 / 125 XP")
    assert state(reader) == private_before
    assert state(host)["title"] == "Fixture book" and state(host)["page"] == 18
    assert state(host)["otterEvolvedStage"] == 1 and state(host)["books"] == 2
    assert state(host)["creatures"][1]["happiness"] == 80

    click(reader, "#returnMenu")
    joined_enter(reader)
    expect(reader.locator("#xpText")).to_contain_text("42 / 125 XP")
    put(GROUP_REF, {**docs[GROUP_REF], "memberIds": ["host"]})
    reader.locator("body[data-wc-joined-hub]").wait_for(state="detached")
    events = care_events(reader)
    reader.locator("#pet").dispatch_event("click", {"bubbles": True})
    assert care_events(reader) == events
    assert reader.evaluate("(key) => localStorage.getItem(key)", ACTIVE) is None

    click(host, "#returnMenu")
    loaded_hub(host, "Buddy")
    expect(host.locator("#xpText")).to_contain_text("42 / 125 XP")
    assert state(host)["tokens"] == 17
    assert docs[LEDGER]["earned"] == 45
    click(host, "#returnMenu")
    loaded_hub(host, "Solo")
    assert care_events(host) == []
    click(host, "#pet")
    assert care_events(host) == ["pet"]
    earned = state(host)["xp"]
    click(host, "#pet")
    assert care_events(host) == ["pet", "pet"] and state(host)["xp"] == earned
    assert state(host)["otterEvolvedStage"] == 1 and state(host)["books"] == 2
    assert state(host)["tokens"] == 17
    click(host, "#selectGroupCreature")
    host.locator("#creatureChoiceList button", has_text="Una").click()
    click(host, "#selectGroupCreature")
    host.locator("#creatureChoiceList button", has_text="Tide").click()
    assert state(host)["otterEvolvedStage"] == 1 and state(host)["books"] == 2
    assert not host_errors and not reader_errors, (host_errors, reader_errors)
    host.context.close()
    reader.context.close()
    for width in (1280,390):
        docs.clear()
        docs.update(deepcopy(baseline))
        versions.clear()
        kitten = dict(original, species="cat", id="cat", activeCreatureId="cat",
                      name="Princess Donut", companionName="Princess Donut", xp=60, tokens=0,
                      happiness=0, happinessUpdated=NOW, happinessEvolutionUnlocked=0, books=1.5,
                      creatures=[{"id":"cat","species":"cat","name":"Princess Donut","happiness":0}])
        saves = json.loads(docs["users/host/adventures/main"]["snapshot"][REG])
        saves[0].update({"species":"cat","name":"Princess Donut","data":{KEY:json.dumps(kitten)}})
        docs["users/host/adventures/main"]["snapshot"][REG] = json.dumps(saves)
        docs[CURRENT] = dict(docs[CURRENT], species="cat",name="Princess Donut",stage=0,xp=60,
                             happiness=0)
        host, host_errors = page_for(browser,width,True)
        reader, reader_errors = page_for(browser,width,True)
        signin(host,"host")
        signin(reader,"reader")
        loaded_hub(host,"Buddy")
        joined_enter(reader)
        for page in (host,reader):
            expect(page.locator("#xpText")).to_contain_text("60 / 100 XP")
            expect(page.locator("#happyText")).to_have_text("0%")
            expect(page.locator("#tokensText")).to_have_text("0")
            expect(page.locator("#speciesDisplay")).to_have_text("Kitten · Stage 1")
            expect(page.locator("#pet")).to_be_enabled()
            page.wait_for_function("document.querySelector('#petPlaceholder img')?.naturalWidth > 0")
        for selector in ("#companionShop","#creatureCollectionControls","#companionEditOpen",
                         "#editCompanionName","#wcOtterEvolveButton","#wc184Developer"):
            expect(reader.locator(selector)).to_be_hidden()
        for page in (host, reader):
            expect(page.locator("#booksText")).to_have_text("1.5 / 2")
            expect(page.locator("#bookCountNote")).to_have_text("3 books completed · 2 reward-eligible")
            expect(page.locator("#evolution")).to_have_text("0.5 more evolution points needed to evolve Mystic Cat.")
            click(page, ".wc181-info summary")
            expect(page.locator(".wc181-info .hint")).to_contain_text("Evolution requires 90% happiness.")
            click(page, ".wc181-info summary")
        assert docs[POINTER]["evolution"] == {"progress":1.5,"completed":3,"eligible":2}
        for selector in (".stage","#petPlaceholder img","#booksText","#bookCountNote","#evolution","#pet","#play","#feed"):
            first,second=(page.locator(selector).bounding_box() for page in (host,reader))
            assert all(abs(first[axis]-second[axis])<1 for axis in ("width","height")), (width,selector,first,second)
        appearances=[page.locator(".stage").evaluate("e=>getComputedStyle(e).backgroundImage") for page in (host,reader)]
        assert appearances[0]==appearances[1] and "url(" in appearances[0], appearances
        if output := os.environ.get("WC_PARITY_SCREENSHOTS"):
            directory=Path(output)
            directory.mkdir(parents=True,exist_ok=True)
            for label,page in (("host",host),("joined",reader)):
                page.locator('#gameShell [data-panel="home"]').screenshot(path=directory/f"{label}-{width}.png")
        for page in (host, reader):
            sprite = page.locator("#petPlaceholder img.wc-cat-model")
            page.emulate_media(reduced_motion="no-preference")
            page.wait_for_function("""() => document.querySelector('#petPlaceholder img').getAnimations()
                .some(animation => animation.effect.getTiming().iterations === Infinity)""")
            page.emulate_media(reduced_motion="reduce")
            expect(sprite).to_have_attribute("data-pose", "idle")
        # Both roles use the same actual approved pose, then the same idle frame.
        for page, other in ((host, reader), (reader, host)):
            sprite = page.locator("#petPlaceholder img.wc-cat-model")
            other_sprite = other.locator("#petPlaceholder img.wc-cat-model")
            page.wait_for_function("""() => performance.getEntriesByType('resource')
                .some(entry => entry.name.endsWith('/cat/base/1/pet.png') && entry.responseEnd > 0)""")
            expect_kitten_pet_frame(page)
            expect(other_sprite).to_have_attribute("data-pose", "idle")
            expect(sprite).to_have_attribute("data-pose", "idle")
            expect(sprite).to_have_attribute("data-story-frame", "cat/base/1/idle.png")
        expect(host.locator("#happyText")).to_have_text("4%")
        expect(reader.locator("#happyText")).to_have_text("4%")
        for page, other in ((host, reader), (reader, host)):
            sprite = page.locator("#petPlaceholder img.wc-cat-model")
            before = (deepcopy(docs[LEDGER.replace('/otter','/cat')]), care_reads, care_commits)
            expect_kitten_pet_frame(page)
            expect(page.locator("#message")).to_have_text("Care animation only while rewards are on cooldown.")
            expect(other.locator("#petPlaceholder img")).to_have_attribute("data-pose", "idle")
            expect(sprite).to_have_attribute("data-pose", "idle")
            after = (docs[LEDGER.replace('/otter','/cat')], care_reads, care_commits)
            assert after == before, (width, before, after)
        assert all(care_events(page)==["pet","pet"] for page in (host,reader))

        cat_ledger = LEDGER.replace("/otter","/cat")
        put(cat_ledger, {**docs[cat_ledger], "happiness":95 * 8640000})
        expect(host.locator("#happyText")).to_have_text("95%")
        click(host, "#wc184Developer summary")
        host.locator("#debugBooks").fill("2")
        click(host, "#applyDebugBooks")
        expect(host.locator("#speciesDisplay")).to_have_text("Mystic Cat · Stage 2")
        expect(reader.locator("#speciesDisplay")).to_have_text("Mystic Cat · Stage 2",timeout=25000)
        assert docs[POINTER]["evolution"] == {"progress":2,"completed":3,"eligible":2}
        click(host, "#returnMenu")
        loaded_hub(host, "Buddy")
        click(reader, "#returnMenu")
        joined_enter(reader)
        for page in (host,reader):
            expect(page.locator("#speciesDisplay")).to_have_text("Mystic Cat · Stage 2")
            expect(page.locator("#booksText")).to_have_text("2 / 4")
            expect(page.locator("#bookCountNote")).to_have_text("3 books completed · 2 reward-eligible")
            expect(page.locator("#evolution")).to_have_text("2 more evolution points needed to evolve Nekomata.")
            expect(page.locator("#petPlaceholder img")).to_have_attribute("src",re.compile(r"Mysticcat-idle\.png$"))
        if width == 390:
            # Raw auth changes also occur across tabs without using the in-app sign-out button.
            sign_out = "async () => (await import(" + json.dumps(SDK + "auth.js") + ")).signOut()"
            before = care_events(reader)
            reader.evaluate(sign_out)
            expect(reader.locator("#wcAccountGate")).to_be_visible()
            expect(reader.locator("body[data-wc-joined-hub]")).to_have_count(0)
            reader.locator("#pet").dispatch_event("click", {"bubbles": True})
            assert care_events(reader) == before
            put("users/outsider", {"username": "outsider"})
            signin(reader, "outsider")
            open_list(reader, "Buddy")
            expect(reader.locator("#companionList .wc-save-card")).to_have_count(0)
            reader.evaluate(sign_out)
            expect(reader.locator("#wcAccountGate")).to_be_visible()
            signin(reader, "reader")
            joined_enter(reader)
            expect(reader.locator("#booksText")).to_have_text("2 / 4")
            assert care_events(reader) == []
        assert not host_errors and not reader_errors,(host_errors,reader_errors)
        host.context.close()
        reader.context.close()
    browser.close()
print("Hosted and joined Hub entry, automatic happiness, all care actions, XP/tokens, reopen/removal and Solo Otter passed with Firebase fixtures.")
print("One event per successful care or authorized cooldown preview; rejected, removed and remote interactions emitted none.")
print("Paired Kitten scene, care cards, idle breathing, real pet frame and cooldown-only frame passed at 1280px and 390px.")
print("Legacy evolution shows unknown; nonzero progress, counts, Stage 2, and both reopen paths matched at 1280px and 390px.")
print("Joined sign-out, outsider isolation, and returning reader account hydration passed.")
