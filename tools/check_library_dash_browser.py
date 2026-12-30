"""Drive all Library Dash rounds in the app with a virtual clock and local account fixtures."""
from copy import deepcopy
from pathlib import Path
import json
import shutil
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
fixture_path = root / "tools/check_shared_care_browser.py"
fixture = {"__file__": str(fixture_path)}
source = fixture_path.read_text().split("with sync_playwright() as playwright:")[0]
source = source.replace('service_workers="block", viewport', 'service_workers="block", has_touch=True, viewport')
exec(compile(source, str(fixture_path), "exec"), fixture)
import re
theme = re.search(r"espresso-library[.]css(?:[?]v=[a-f0-9]+)?", (root / "styles/library-home.css").read_text())[0]
fixture["LOCAL"]["styles/" + theme] = (
    (root / "styles/espresso-library.css").read_text(), "text/css"
)
paths = json.loads(subprocess.check_output([
    "node", "-e", """
const {course, solution} = require('./scripts/library-dash-course.js');
const {sprites} = require('./assets/MiniGames/LibraryDash/obstacles/obstacles-manifest.json');
process.stdout.write(JSON.stringify(course('library-dash:2026-12-28', sprites).map(round => ({
  ...round, moves: solution(round.rows)
}))));
"""
], cwd=root, text=True))
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
viewports = [(1280, 800), (320, 568), (375, 812), (390, 844), (414, 896)]
if len(sys.argv) > 2:
    viewports = [(width, height) for width, height in viewports if width == int(sys.argv[2])]


def value(page):
    return page.locator("#wcLibraryDash").get_attribute("data-dash-mode")


def await_mode(page, target):
    for _ in range(185):
        if value(page) == target:
            return
        page.clock.run_for(16)
    raise AssertionError(f"Expected {target}, got {value(page)}")


def swipe(page, action):
    client = page.context.new_cdp_session(page)
    box = page.locator("#wcDashStage").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    dx, dy = {"left": (-36, 0), "right": (36, 0), "jump": (0, -36)}[action]
    for phase, points in [
        ("touchStart", [{"x": x, "y": y}]),
        ("touchMove", [{"x": x + dx, "y": y + dy}]),
        ("touchEnd", []),
    ]:
        client.send("Input.dispatchTouchEvent", {"type": phase, "touchPoints": points})
    client.detach()


def start(page):
    page.locator("#wcDashPlay").evaluate("(button) => button.click()")
    await_mode(page, "running")


def complete_round(page, track, method, screenshot=None):
    last = 0
    for move in track["moves"]:
        page.clock.run_for(move["time"] - last)
        action = move["action"]
        if method == "key":
            page.keyboard.press({"left": "ArrowLeft", "right": "ArrowRight", "jump": "Space"}[action])
        elif method == "touch" and action == "jump" and page.viewport_size["width"] == 390:
            box = page.locator("#wcDashStage").bounding_box()
            page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        elif method == "touch":
            swipe(page, action)
        else:
            page.locator(f'[data-dash-action="{action}"]').evaluate("(button) => button.click()")
        last = move["time"]
        if screenshot and action == "jump":
            page.clock.run_for(220)
            last += 220
            page.screenshot(path=screenshot, timeout=10000)
            screenshot = None
        assert value(page) == "running", page.locator("#wcDashCue").inner_text()
    page.clock.run_for(track["duration"] + 100 - last)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-proxy-server"])
    for width, height in viewports:
        page, errors = fixture["page_for"](browser, width, True)
        page.set_viewport_size({"width": width, "height": height})
        if width == 1280:
            page.emulate_media(reduced_motion="no-preference")
        fixture["signin"](page, "host")
        page.get_by_role("button", name="Mini-Games", exact=True).click()
        page.get_by_role("button", name="Open Library Dash").click()
        page.locator("#wcDashCanvas").wait_for(state="visible")
        page.wait_for_function("document.querySelector('#wcDashCanvas').width > 300 || document.querySelector('#wcDashCanvas').width < 300")
        expect(page.get_by_text("Daily practice · Rewards unavailable")).to_be_visible()

        before = deepcopy(fixture["docs"])
        page.clock.install(time="2026-12-28T12:00:00Z")
        page.clock.pause_at("2026-12-28T12:00:01Z")
        start(page)
        box = page.locator("#wcDashStage").bounding_box()
        ratio = box["width"] / box["height"]
        assert abs(ratio - (1672 / 941 if width == 1280 else 941 / 1672)) < .015
        assert page.locator("#wcMiniGames").evaluate("(element) => element.scrollWidth <= element.clientWidth")
        controls = page.locator(".wc-dash-controls").bounding_box()
        assert controls["y"] + controls["height"] <= height
        assert all(btn.bounding_box()["height"] >= 44 for btn in page.locator(".wc-dash-controls button").all())

        if width == 1280:
            page.locator("#wcDashPause").evaluate("(button) => button.click()")
            expect(page.locator("#wcDashCue")).to_contain_text("Paused")
            page.clock.run_for(10000)
            assert value(page) == "paused" and page.locator("#wcDashRound").inner_text() == "Round 1 of 3"
            page.locator("#wcDashPause").evaluate("(button) => button.click()")
            assert value(page) == "running"

        if width in (1280, 375, 390):
            for number, track in enumerate(paths):
                screenshot = out / f"library-dash-{width}.png" if out and number == 2 else None
                complete_round(page, track, method="key" if width == 1280 else "touch", screenshot=screenshot)
                if number < 2:
                    expect(page.locator("#wcDashCue")).to_have_text(f"Round {number + 1} complete.")
                    start(page)
            await_mode(page, "won")
            expect(page.locator("#wcDashCue")).to_have_text("All three rounds complete!")
            expect(page.get_by_role("button", name="Replay")).to_be_focused()
            if width == 1280 and out:
                page.screenshot(path=out / "library-dash-victory.png", timeout=10000)
            start(page)
            expect(page.locator("#wcDashRound")).to_have_text("Round 1 of 3")
        else:
            target = paths[0]["rows"][0]["props"][0]["lane"]
            if target != 1:
                direction = "left" if target == 0 else "right"
                page.locator(f'[data-dash-action="{direction}"]').evaluate("(button) => button.click()")
            page.clock.run_for(paths[0]["rows"][0]["time"] + 120)
            assert value(page) == "failed"
            expect(page.locator("#wcDashCue")).to_contain_text("Change lanes")
            expect(page.get_by_role("button", name="Retry round")).to_be_focused()
            start(page)
            expect(page.locator("#wcDashRound")).to_have_text("Round 1 of 3")
            if width == 414:
                page.evaluate("""() => {
                    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
                    document.dispatchEvent(new Event('visibilitychange'));
                }""")
                assert value(page) == "paused"

        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog", name="Mini-Games")).to_be_visible()
        expect(page.get_by_role("button", name="Open Sigil Match")).to_be_visible()
        page.clock.run_for(3000)
        assert value(page) == "ready"
        # The existing periodic account refresh can publish reader stats on Home.
        changed = {path for path in fixture["docs"].keys() | before.keys()
                   if fixture["docs"].get(path) != before.get(path)
                   and path != "wcReaderStats/host"}
        assert not changed, changed
        assert not errors, errors
        page.context.close()

    browser.close()

print("PASS: Library Dash browser checks at " + ", ".join(str(width) for width, _ in viewports) + " px.")
