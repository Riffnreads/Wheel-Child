"""Verify the disabled Bingo preview with independent local Firebase sessions."""
from pathlib import Path
import json
import sys
from urllib.request import Request, urlopen

# Reuse the official Auth and Firestore browser harness with the exact live rules
# baseline. The owner transport below is restricted to its loopback fixture.
support_path = Path(__file__).with_name("check_library_hub_refresh_browser.py")
prefix = support_path.read_text().split("def background(")[0]
prefix = prefix.replace("453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90",
                        "8c8f625302a4390135a0cf27f48b7ac8a127f231d75b9b903e7dea94e0c1bedb")
support = {"__file__": str(support_path)}
exec(compile(prefix, str(support_path), "exec"), support)
ns, kit, fixture, expect, preview = (support[key] for key in ("ns", "kit", "fixture", "expect", "preview"))
theme = support_path.resolve().parents[1] / "styles/espresso-library.css"
ns["local"]["styles/espresso-library.css"] = (theme.read_text(), "text/css")
project = "demo-wheel-child-297"
base = f"http://127.0.0.1:8795/v1/projects/{project}/databases/(default)/documents/"
group = ns["group"]
uid = ns["ids"]["reader"]
historical = f"wcGroups/{group}/readingProgress/private-fixture-title_{uid}"
headers = {"Authorization": "Bearer owner", "Content-Type": "application/json"}


def text(value):
    return {"stringValue": value}


def stamp(value):
    return {"timestampValue": value}


def put(path, fields, merge=False):
    query = "?" + "&".join("updateMask.fieldPaths=" + field for field in fields) if merge else ""
    body = json.dumps({"fields": fields}).encode()
    request = Request(base + path + query, method="PATCH", data=body, headers=headers)
    with urlopen(request, timeout=5) as response:
        return json.load(response)


old = put(historical, {
    "uid": text(uid), "book": text("private-fixture-title"), "mode": text("percent"),
    "value": {"integerValue": "1000"}, "peak": {"integerValue": "280000"},
    "revision": {"integerValue": "5"}, "startedAt": stamp("2026-11-01T12:00:00Z"),
    "completedAt": stamp("2026-11-04T16:00:00Z")
})


def read_as(page):
    return page.evaluate("""async ({sdk,path})=>{
      const {doc,getDocFromServer}=await import(sdk);
      try {
        const snap=await getDocFromServer(doc(window.wcFirebase.db,path));
        return snap.data()?.mode;
      } catch (error) {
        return error.code;
      }
    }""", {"sdk": ns["sdk"] + "firestore.js", "path": historical})


def open_preview(page):
    page.get_by_role("button", name="Mini-Games", exact=True).click()
    page.get_by_role("button", name="Preview Reading Bingo").click()
    dialog = page.get_by_role("dialog", name="Reading Bingo")
    expect(dialog).to_be_visible()
    expect(dialog).not_to_have_css("background-image", "none")
    expect(page.locator(".wc-bingo-grid span").first).not_to_have_css("background-image", "none")
    expect(dialog.get_by_text("Preview only. Tracking and rewards are unavailable.")).to_be_visible()
    expect(dialog.get_by_text("Milestones have yet to be confirmed.")).to_be_visible()
    expect(page.locator(".wc-bingo-grid span")).to_have_count(9)
    expect(page.locator(".wc-bingo-grid")).to_have_attribute("aria-hidden", "true")
    assert page.locator("#wcReadingBingo").get_by_role("button").count() == 0
    assert page.locator("#wcReadingBingo").get_by_role("progressbar").count() == 0
    assert "private-fixture-title" not in dialog.inner_text()
    assert dialog.evaluate("(el) => el.scrollWidth <= el.clientWidth")
    return dialog.inner_text()


with ns["sync_playwright"]() as playwright:
    browser = playwright.chromium.launch(executable_path=fixture["shutil"].which("chromium"), args=["--no-proxy-server"])
    host = ns["page_for"](browser, 1280)
    reader = ns["page_for"](browser, 320)
    reader.set_viewport_size({"width": 320, "height": 568})
    kit["account"](host, "host")
    kit["account"](reader, "reader")
    assert read_as(reader) == "percent"
    page_requests = []
    for page in (host, reader):
        page.on("request", lambda request: page_requests.append((request.url, request.post_data)))
        page.clock.set_fixed_time("2026-12-31T23:59:59Z")
    current = open_preview(host)
    assert open_preview(reader) == current
    host.screenshot(path=preview / "reading-bingo-desktop.png", animations="disabled")
    reader.screenshot(path=preview / "reading-bingo-phone.png", animations="disabled")
    for width, height in ((375, 812), (414, 896)):
        reader.set_viewport_size({"width": width, "height": height})
        assert reader.locator("#wcMiniGames").evaluate("(el) => el.scrollWidth <= el.clientWidth")
    reader.keyboard.press("Escape")
    expect(reader.get_by_role("button", name="Preview Reading Bingo")).to_be_focused()
    reader.keyboard.press("Escape")
    expect(reader.get_by_role("button", name="Mini-Games", exact=True)).to_be_focused()

    put(f"wcGroups/{group}", {"memberIds": {"arrayValue": {"values": [text(ns["ids"]["host"])]}}}, merge=True)
    assert read_as(reader) == "permission-denied"
    for page in (host, reader):
        page.clock.set_fixed_time("2027-01-01T00:00:01Z")
        page.evaluate("setTimeout(() => location.reload(), 20)")
    for page in (host, reader):
        expect(page.get_by_role("dialog", name="Reading Bingo")).to_have_count(0)
        expect(page.locator("#wcSignedInAs")).to_be_visible()
        assert open_preview(page) == current
    assert not ns["page_errors"], ns["page_errors"]
    assert not any("readingbingo" in ((url + (body or "")).lower()) for url, body in page_requests)
    browser.close()

with urlopen(Request(base + historical, headers=headers), timeout=5) as response:
    assert json.load(response)["updateTime"] == old["updateTime"]

print("PASS: actual preview, 1280/320/375/414, isolated official Auth/Firestore, old percent fixture, rollover/reopen, revoked reader denial, no Bingo request or source update.")
