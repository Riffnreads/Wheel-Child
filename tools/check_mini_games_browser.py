"""Exercise the practice Hall through the actual test entry with isolated local fixtures."""
from collections import Counter
from copy import deepcopy
from pathlib import Path
import shutil
import sys

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
fixture_path = root / "tools/check_shared_care_browser.py"
source = fixture_path.read_text().split("with sync_playwright() as playwright:")[0]
source = source.replace('service_workers="block", viewport', 'service_workers="block", has_touch=True, viewport')
fixture = {"__file__": str(fixture_path)}
exec(compile(source, str(fixture_path), "exec"), fixture)
fixture["LOCAL"]["styles/espresso-library.css"] = (
    (root / "styles/espresso-library.css").read_text(), "text/css"
)
screens = Path(sys.argv[1]) if len(sys.argv) > 1 else None


def layout(page):
    return page.locator(".wc-sigil-card img").evaluate_all("(images) => images.map(img => img.getAttribute('src'))")


def play_round(page, initial, keyboard):
    cards = page.locator(".wc-sigil-card")
    for path in dict.fromkeys(initial):
        pair = [cards.nth(i) for i, value in enumerate(initial) if value == path]
        for card in pair:
            if keyboard:
                card.focus()
                page.keyboard.press("Enter")
            else:
                card.tap()
        for card in pair:
            expect(card).to_have_attribute("aria-disabled", "true")
    expect(page.get_by_role("status").filter(has_text="All six pairs matched")).to_be_visible()
    expect(page.get_by_role("button", name="Replay")).to_be_focused()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-proxy-server"])
    daily = None
    for width in (1280, 320, 375, 414):
        page, errors = fixture["page_for"](browser, width, True)
        fixture["signin"](page, "host")
        before = deepcopy(fixture["docs"])
        expect(page.get_by_role("button", name="Mini-Games", exact=True)).to_have_count(1)
        page.get_by_role("button", name="Mini-Games", exact=True).click()
        dialog = page.get_by_role("dialog", name="Mini-Games")
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role("button", name="Open Sigil Match")).to_be_visible()
        if screens and width == 1280:
            page.screenshot(path=screens / "mini-games-hall.png")

        dialog.get_by_role("button", name="Preview wheel").click()
        wheel = page.get_by_role("img", name="Eight equal sectors in Pages, clockwise from top: 5, 10, 5, 15, 10, 20, 5, 30")
        expect(wheel).to_be_visible()
        assert wheel.locator(".wc-mini-wedge-label").all_text_contents() == ["5", "10", "5", "15", "10", "20", "5", "30"]
        expect(page.get_by_text("Preview only. Rewards are currently unavailable.")).to_be_visible()
        assert page.locator("#wcMiniGames").get_by_role("button").count() == 1
        assert page.wait_for_function("Array.from(document.querySelectorAll('.wc-mini-wheel img')).every(img=>img.complete&&img.naturalWidth)")
        if screens and width == 414:
            page.screenshot(path=screens / "daily-wheel-preview.png")
        page.keyboard.press("Escape")

        page.get_by_role("button", name="Open Sigil Match").click()
        page.get_by_role("button", name="Play", exact=True).click()
        cards = page.locator(".wc-sigil-card")
        expect(cards).to_have_count(12)
        expect(cards.first).to_be_focused()
        assert cards.first.get_attribute("aria-label") == "Card 1, face down"
        initial = layout(page)
        assert sorted(Counter(initial).values()) == [2] * 6
        if daily is None:
            daily = initial
        assert daily == initial
        assert page.wait_for_function("Array.from(document.querySelectorAll('.wc-sigil-card img')).every(img=>img.complete&&img.naturalWidth)")
        computed = page.locator("#wcSigilBoard").evaluate("(board) => getComputedStyle(board).gridTemplateColumns")
        assert len(computed.split()) == (4 if width == 1280 else 3)
        assert page.locator("#wcMiniGames").evaluate("(dialog) => dialog.scrollWidth <= dialog.clientWidth")
        assert all(card.bounding_box()["height"] >= 44 for card in cards.all())
        if screens and width == 375:
            page.screenshot(path=screens / "sigil-match-375.png")

        index = next(i for i, value in enumerate(initial) if value != initial[0])
        other = next(i for i in range(12) if i not in (0, index))
        cards.first.press("Enter")
        cards.first.press("Enter")
        expect(page.locator("#wcSigilStatus")).to_contain_text("Moves 0")
        assert cards.first.locator("img").evaluate("(img) => getComputedStyle(img).animationName") == "none"
        cards.nth(index).press("Space")
        cards.nth(other).press("Enter")
        expect(cards.nth(other)).to_have_attribute("data-state", "hidden")
        expect(cards.first).to_have_attribute("data-state", "hidden")
        expect(cards.nth(index)).to_have_attribute("data-state", "hidden")
        expect(page.locator("#wcSigilStatus")).to_contain_text("Moves 1")
        play_round(page, initial, keyboard=True)
        page.get_by_role("button", name="Replay").click()
        assert layout(page) != initial
        assert sorted(Counter(layout(page)).values()) == [2] * 6
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        expect(page.get_by_role("button", name="Mini-Games", exact=True)).to_be_focused()
        expect(page.locator("#showStartReading")).to_be_visible()
        expect(page.locator("#showExisting")).to_be_visible()
        # The existing menu session can finish publishing reader statistics during play.
        changed = {path for path in fixture["docs"].keys() | before.keys()
                   if path != "wcReaderStats/host" and fixture["docs"].get(path) != before.get(path)}
        assert not changed, changed
        assert not errors, errors
        page.context.close()

    # Real mobile taps and an independent reader identity use the same local daily board.
    page, errors = fixture["page_for"](browser, 375, True)
    fixture["signin"](page, "reader")
    page.get_by_role("button", name="Mini-Games", exact=True).tap()
    page.get_by_role("button", name="Open Sigil Match").tap()
    page.get_by_role("button", name="Play", exact=True).tap()
    expect(page.locator(".wc-sigil-card")).to_have_count(12)
    assert layout(page) == daily
    play_round(page, daily, keyboard=False)
    assert not errors, errors
    browser.close()

print("PASS: actual entry, 1280/320/375/414 widths, two fixture identities, keyboard and touch, daily pairs, randomized replay, rapid inputs, focus return, reduced motion, static wheel, unchanged gameplay and economy records")
