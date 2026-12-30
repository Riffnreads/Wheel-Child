"""Run Shelf Fit through the actual test entry with local account fixtures."""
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
puzzles = json.loads(subprocess.check_output([
    "node", "-e", """
const {generate,solve,decoy}=require('./scripts/shelf-fit-puzzle.js');
const {assets}=require('./assets/MiniGames/ShelfFit/piece-manifest.json');
const tests=Object.fromEntries(['standard','challenging'].map(level=>{
 const board=generate('shelf-fit:2026-12-28:'+level,level,assets);
 return [level,{board,answer:solve(board),decoy:decoy(board)}];
}));
process.stdout.write(JSON.stringify(tests));
"""
], cwd=root, text=True))
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
viewports = [(1280, 800), (320, 568), (375, 812), (390, 844), (414, 896)]
if len(sys.argv) > 2:
    viewports = [(width, height) for width, height in viewports if width == int(sys.argv[2])]


def item(page, identity, in_tray=True):
    return page.locator(("#wcShelfTray " if in_tray else "") + f'[data-shelf-piece="{identity}"]')


def target(page, board, placement):
    box = page.locator(f'.wc-shelf-row[data-row="{placement["row"]}"]').bounding_box()
    x = box["x"] + box["width"] * (placement["x"] + placement["width"] / 2) / board["rows"][placement["row"]]["width"]
    return x, box["y"] + box["height"] * .4


def drag(page, board, placement, expected):
    button = item(page, placement["id"])
    button.scroll_into_view_if_needed()
    box = button.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(*target(page, board, placement), steps=10)
    expect(page.locator(".wc-shelf-ghost")).to_have_attribute("data-fit", expected)
    page.mouse.up()
    expect(page.locator(".wc-shelf-ghost")).to_have_count(0)


def keyboard_place(page, move):
    button = item(page, move["id"])
    button.focus()
    page.keyboard.press("Enter")
    if move["row"] == 1:
        page.keyboard.press("ArrowDown")
    page.keyboard.press("Home")
    for _ in range(move["x"]):
        page.keyboard.press("ArrowRight")
    expect(page.locator("#wcShelfStatus")).to_contain_text("Fits here.")
    page.keyboard.press("Enter")


def tap_place(page, board, move):
    item(page, move["id"]).tap()
    row = page.locator(f'.wc-shelf-row[data-row="{move["row"]}"]')
    row.scroll_into_view_if_needed()
    page.touchscreen.tap(*target(page, board, move))


def check_gap_taps(page, board, move):
    shelf = page.locator('.wc-shelf-row[data-row="0"]')
    book = shelf.locator(f'[data-shelf-piece="{move["id"]}"]')
    width = board["rows"][0]["width"]
    # Four units at [8, 12), fixed books on both sides. [0, 6) allows three starts.
    for unit, expected in ((8.25, 8), (10, 8), (11.75, 8), (7.75, None), (12.25, None),
                           (2, 0), (3, 1), (4, 2), (5.75, None)):
        item(page, move["id"]).tap()
        shelf.scroll_into_view_if_needed()
        box = shelf.bounding_box()
        page.touchscreen.tap(box["x"] + box["width"] * unit / width, box["y"] + box["height"] * .4)
        if expected is None:
            expect(book).to_have_count(0)
            expect(page.locator("#wcShelfStatus")).to_have_text("That space is occupied.")
        else:
            expect(book, f"Tap at {unit} should place the book at {expected}").to_have_count(1)
            start = book.evaluate("el => parseFloat(el.style.left)") * width / 100
            assert abs(start - expected) < .01, (unit, start, expected)
        page.locator("#wcShelfUndo").tap()  # Cancel an invalid selection or undo a placement.
        expect(page.locator("#wcShelfUndo")).to_be_disabled()


def touch_drag(page, board, move):
    button = item(page, move["id"])
    button.scroll_into_view_if_needed()
    box = button.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    end_x, end_y = target(page, board, move)
    client = page.context.new_cdp_session(page)
    client.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    for part in (0.33, 0.66, 1.0):
        client.send("Input.dispatchTouchEvent", {
            "type": "touchMove", "touchPoints": [{"x": x + (end_x - x) * part, "y": y + (end_y - y) * part}]
        })
    expect(page.locator(".wc-shelf-ghost")).to_have_attribute("data-fit", "valid")
    client.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    client.detach()
    expect(page.locator(".wc-shelf-ghost")).to_have_count(0)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-proxy-server"])
    for width, height in viewports:
        print("Testing", width)
        page, errors = fixture["page_for"](browser, width, True)
        page.set_viewport_size({"width": width, "height": height})
        fixture["signin"](page, "host")
        page.clock.set_fixed_time("2026-12-28T12:00:00Z")
        page.get_by_role("button", name="Mini-Games", exact=True).click()
        page.get_by_role("button", name="Open Shelf Fit").click()
        expect(page.get_by_text("Daily puzzle · Rewards unavailable")).to_be_visible()

        level = "challenging" if width in (375, 414) else "standard"
        page.locator("#wcShelfDifficulty").select_option(level)
        page.get_by_role("button", name="Play", exact=True).click()
        before = deepcopy(fixture["docs"])
        sample = puzzles[level]
        board, answer = sample["board"], sample["answer"]
        tray = page.locator("#wcShelfTray")
        expect(tray.locator("button")).to_have_count(len(board["tray"]))
        expect(page.locator(".wc-shelf-fixed")).to_have_count(sum(len(row["fixed"]) for row in board["rows"]))
        assert page.locator("#wcMiniGames").evaluate("(dialog) => dialog.scrollWidth <= dialog.clientWidth")
        assert all(btn.bounding_box()["width"] >= 44 for btn in tray.locator("button").all())
        expect(page.locator(".wc-shelf-ghost")).to_have_count(0)
        assert page.wait_for_function("""Array.from(document.querySelectorAll('#wcShelfGame img'))
            .every(img => img.complete && img.naturalWidth)""")

        if out and width in (1280, 375):
            page.screenshot(path=out / f"shelf-fit-{width}.png")
        tall = next(piece for piece in board["tray"] if piece["height"] > board["rows"][1]["maxHeight"])
        if width == 1280:
            drag(page, board, {**tall, "row": 1, "x": 0}, "invalid")
            expect(page.locator("#wcShelfStatus")).to_have_text("That piece is too tall for this shelf.")
            drag(page, board, answer[0], "valid")
            expect(tray.locator("button")).to_have_count(len(board["tray"]) - 1)
            page.get_by_role("button", name="Undo").click()
            expect(tray.locator("button")).to_have_count(len(board["tray"]))
        else:
            tap_place(page, board, {**tall, "row": 1, "x": 0})
            expect(page.locator("#wcShelfStatus")).to_have_text("That piece is too tall for this shelf.")
            page.keyboard.press("Escape")
            expect(page.get_by_role("dialog", name="Shelf Fit")).to_be_visible()

        item(page, answer[0]["id"]).tap()
        page.get_by_role("button", name="Cancel", exact=True).tap()
        expect(tray.locator("button")).to_have_count(len(board["tray"]))
        expect(page.locator("#wcShelfUndo")).to_be_disabled()

        if width in (320, 390):
            check_gap_taps(page, board, next(m for m in answer if m["row"] == 0 and m["x"] == 8))

        if width == 390:
            # The four-unit gap starts at 8. Tap near its left edge after rotation.
            move = next(m for m in answer if m["row"] == 0 and m["x"] == 8)
            item(page, move["id"]).tap()
            page.set_viewport_size({"width": height, "height": width})
            shelf = page.locator('.wc-shelf-row[data-row="0"]')
            shelf.scroll_into_view_if_needed()
            box = shelf.bounding_box()
            page.touchscreen.tap(box["x"] + box["width"] * 8.9 / board["rows"][0]["width"],
                                 box["y"] + box["height"] * .4)
            expect(shelf.locator('[data-shelf-piece]')).to_have_count(1)
            page.set_viewport_size({"width": width, "height": height})
            page.locator("#wcShelfUndo").tap()
            expect(tray.locator("button")).to_have_count(len(board["tray"]))

        # A legal-looking decoy is allowed and can be explicitly returned.
        decoy = sample["decoy"]
        if width == 1280:
            keyboard_place(page, decoy)
        else:
            tap_place(page, board, decoy)
        item(page, decoy["id"], in_tray=False).click()
        page.get_by_role("button", name="Return to tray").click()
        expect(tray.locator("button")).to_have_count(len(board["tray"]))

        if width == 1280:
            keyboard_place(page, answer[0])
        elif width == 414:
            touch_drag(page, board, answer[0])
            expect(tray.locator("button")).to_have_count(len(board["tray"]) - 1)
        else:
            tap_place(page, board, answer[0])
        # Cancelling a pick and returning an earlier placement leave the other item intact.
        other = item(page, answer[1]["id"])
        other.tap()
        expect(page.locator("#wcShelfUndo")).to_have_text("Cancel")
        page.locator("#wcShelfUndo").tap()
        expect(page.locator(f'.wc-shelf-row [data-shelf-piece="{answer[0]["id"]}"]')).to_have_count(1)
        tap_place(page, board, answer[1])
        previous = item(page, answer[1]["id"], False).get_attribute("style")
        item(page, answer[0]["id"], False).tap()
        expect(page.locator("#wcShelfReturn")).to_be_enabled(timeout=2200)
        page.locator("#wcShelfReturn").tap()
        expect(item(page, answer[0]["id"])).to_have_count(1)
        assert item(page, answer[1]["id"], False).get_attribute("style") == previous
        tap_place(page, board, answer[0])
        expect(tray.locator("button")).to_have_count(len(board["tray"]) - 2)
        expect(page.locator("[data-shelf-piece]")).to_have_count(len(board["tray"]))
        page.get_by_role("button", name="Reset board").click()
        expect(tray.locator("button")).to_have_count(len(board["tray"]))

        if width in (1280, 375):
            for move in answer:
                if width == 1280:
                    keyboard_place(page, move)
                else:
                    tap_place(page, board, move)
            expect(page.locator("#wcShelfStatus")).to_have_text("Shelf complete! Every gap is filled.")
            expect(page.get_by_role("button", name="Replay")).to_be_focused()
            if out and width == 1280:
                page.screenshot(path=out / "shelf-fit-complete.png")
            page.get_by_role("button", name="Replay").click()
            expect(tray.locator("button").first).to_be_visible()
            first_signature = [(part["id"], part["sprite"].replace("-", " ").capitalize()) for part in board["tray"]]
            changed_board = [(btn.get_attribute("data-shelf-piece"), btn.get_attribute("aria-label").split(",")[0])
                             for btn in tray.locator("button").all()]
            assert first_signature != changed_board

        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog", name="Mini-Games")).to_be_visible()
        expect(page.get_by_role("button", name="Open Library Dash")).to_be_visible()
        # Menu boot can publish the existing reader stat record independently.
        changes = {path for path in fixture["docs"].keys() | before.keys()
                   if path != "wcReaderStats/host" and fixture["docs"].get(path) != before.get(path)}
        assert not changes, changes
        assert not errors, errors
        page.context.close()

    browser.close()

print("PASS: actual Shelf Fit entry, valid/invalid placement, fixed pieces, undo/reset, decoy recovery, exact win, replay and unchanged gameplay records at "
      + ", ".join(str(width) for width, _ in viewports) + " px.")
