"""Exercise index(1).html in isolated Chromium contexts with routed Firebase fixtures."""
import json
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
        body = (ROOT / path).read_text()
        LOCAL[path] = (body, "text/javascript")
    mode = "module" if 'type="module"' in attributes else "commonjs"
    subprocess.run(["node", "--check", "--input-type=" + mode], input=body, text=True, check=True)
    SCRIPTS += 1
for path in re.findall(r'rel="stylesheet" href="(styles/[^"]+)"', HTML):
    LOCAL[path] = ((ROOT / path).read_text(), "text/css")

creature = {"id": "otter", "name": "Tide", "species": "otter", "otterEvolvedStage": 1,
            "happinessEvolutionUnlocked": 1, "books": 2, "happiness": 100,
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
writes = []
reject_next_care = False


def put(ref, data, merge=False):
    docs[ref] = {**docs.get(ref, {}), **data} if merge else data
    versions[ref] = versions.get(ref, 0) + 1
    writes.append(ref)


def store(_source, operation, value):
    global reject_next_care
    if operation == "get":
        return docs.get(value)
    if operation == "read":
        return {"data": docs.get(value), "version": versions.get(value, 0)}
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
    context = browser.new_context(offline=True, service_workers="block", viewport={"width": width, "height": 900})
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


def open_list(page, mode):
    click(page, "#showExisting")
    click(page, "#show" + mode + "Saves")


def joined_enter(page):
    open_list(page, "Buddy")
    page.locator("#companionList button.wc-save-card", has_text="Fixture Buddy Read").click()
    page.locator(".wc247g-joined-preview button", has_text="Enter").click()
    click(page, '[data-tab="home"]')
    page.locator(".wc247g-shared-content").wait_for(timeout=8000)


def loaded_hub(page, mode):
    open_list(page, mode)
    page.locator("#companionList button.wc-save-card").first.click()
    click(page, "#enterCompanion")
    page.wait_for_function("document.body?.dataset.wcScreen === 'game'", timeout=15000)
    if mode == "Buddy":
        click(page, '[data-tab="home"]')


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
    assert "100%" in reader.locator(".wc247g-shared-content").inner_text()
    signin(host, "host")
    loaded_hub(host, "Buddy")
    reader.wait_for_function("document.querySelector('.wc247g-shared-content').innerText.includes('93%')", timeout=25000)
    assert "97 / 100 XP" in host.locator("#xpText").inner_text()
    assert docs[POINTER]["careId"] == "otter"
    assert set(docs[CURRENT]) == {"species", "name", "stage", "xp", "level", "happiness"}
    put(CURRENT, {**docs[CURRENT], "happiness": 100})
    assert docs[POINTER]["careId"] == "otter"
    reject_next_care = True
    reader.locator(".wc247g-shared-content button", has_text="Feed").click()
    reader.locator(".wc247g-shared-content [role=status]", has_text="Fixture rejected care.").wait_for()
    assert care_events(reader) == [] and care_events(host) == []
    reader.locator(".wc247g-shared-content button", has_text="Pet").click()
    host.wait_for_function("document.querySelector('#xpText').textContent.includes('2 / 125 XP')")
    expect(reader.locator(".wc247g-shared-content")).to_contain_text("2 / 125 XP")
    assert state(host)["tokens"] == 17
    reader.wait_for_function("window.fixtureCareEvents.length === 1")
    assert care_events(reader) == ["pet"] and care_events(host) == []
    click(host, "#pet")
    host.wait_for_function("document.querySelector('#message').textContent.includes('Companion cared for')")
    assert care_events(host) == ["pet"] and care_events(reader) == ["pet"]
    assert docs[LEDGER]["earned"] == 5
    assert set(docs[LEDGER]["happyAt"]) == {"host", "reader"}
    assert reader.evaluate("(key) => localStorage.getItem(key)", ACTIVE) is None
    for action in ("Play", "Feed"):
        reader.locator(".wc247g-shared-content button", has_text=action).click()
        reader.wait_for_function("(action) => [...document.querySelectorAll('.wc247g-shared-content button')].some(b => b.textContent.startsWith(action) && b.disabled)", arg=action)
    host.wait_for_function("document.querySelector('#xpText').textContent.includes('27 / 125 XP')")
    reader.wait_for_function("window.fixtureCareEvents.length === 3")
    assert care_events(reader) == ["pet", "play", "feed"] and care_events(host) == ["pet"]
    assert state(host)["title"] == "Fixture book" and state(host)["page"] == 18
    assert state(host)["otterEvolvedStage"] == 1 and state(host)["books"] == 2
    assert state(host)["creatures"][1]["happiness"] == 80

    click(reader, "#returnMenu")
    joined_enter(reader)
    reader.wait_for_function("document.querySelector('.wc247g-shared-content').innerText.includes('27 / 125 XP')")
    put(GROUP_REF, {**docs[GROUP_REF], "memberIds": ["host"]})
    reader.locator(".wc247g-shared-content").wait_for(state="detached")
    assert reader.evaluate("(key) => localStorage.getItem(key)", ACTIVE) is None

    click(host, "#returnMenu")
    loaded_hub(host, "Buddy")
    host.wait_for_function("document.querySelector('#xpText').textContent.includes('27 / 125 XP')")
    assert state(host)["tokens"] == 17
    assert docs[LEDGER]["earned"] == 30
    click(host, "#returnMenu")
    loaded_hub(host, "Solo")
    assert care_events(host) == []
    click(host, "#pet")
    assert care_events(host) == ["pet"]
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
    browser.close()
print("Hosted and joined Hub entry, automatic happiness, all care actions, XP/tokens, reopen/removal and Solo Otter passed with Firebase fixtures.")
print("One upstream wc:companion-care event per successful local action in Solo, hosted Buddy and joined Buddy; no events for rejected care or remote sync.")
