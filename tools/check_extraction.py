"""Run from repo root with Python Playwright, Chromium, Git and Node. No server needed."""
from pathlib import Path
import argparse
import re
import subprocess
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

BASE = "0b824b983c66d43429438224d8e26b61b86c8056"
URL = "http://127.0.0.1/Wheel-Child/index%281%29.html"
before = subprocess.check_output(["git", "show", BASE + ":index(1).html"])
parser = argparse.ArgumentParser()
parser.add_argument("--historical", action="store_true", help="Verify the original extraction at cb8755d")
historical = parser.parse_args().historical


def read_build(path):
    if historical:
        return subprocess.check_output(["git", "show", "cb8755d43711e4969c5be4c7ec3d0d4e9723fa8c:" + path])
    assert Path(path).resolve().is_relative_to(Path.cwd())
    return Path(path).read_bytes()


after = read_build("index(1).html")

files = {}


def inline(match):
    identifier, path = match.groups()
    path = path.decode()
    tag = b"style" if path.endswith(".css") else b"script"
    files[path] = read_build(path)
    return b'<' + tag + b' id="' + identifier + b'">' + files[path] + b'</' + tag + b'>'


restored = re.sub(rb'<script id="([^"]+)" src="(scripts/[\w-]+\.js)"></script>', inline, after)
restored = re.sub(rb'<link id="([^"]+)" rel="stylesheet" href="(styles/[\w-]+\.css)">', inline, restored)
# Apply only the two reviewed CSS insertions to the independent monolithic baseline.
if not historical:
    start = before.index(b'<style id="wc-mobile-companion-stage-fit-20261122">')
    end = before.index(b'</style>', start)
    anchor = before.index(b' /* Hatchling feet rest', start, end)
    mobile = b''' body[data-wc-species="otter"] .stage #petPlaceholder img.wc-riverguard-model {
   width:auto!important;height:76%!important;max-width:82%!important;margin:0 0 5%!important;
   transform:translateY(-15px)!important;
 }
'''
    narrow = b'''@media (max-width: 375px) {
 body[data-wc-species="otter"] .stage #petPlaceholder img.wc-riverguard-model {
   height:73%!important;transform:translateY(-33px)!important;
 }
}
'''
    before = before[:anchor] + mobile + before[anchor:end] + narrow + before[end:]
    print("Checking current build against Deployment 283 plus approved Guardian CSS")
else:
    print("Checking historical extraction against unmodified Deployment 283")

assert restored == before and len(files) == 8, "Extraction differs from the original"
scripts = re.findall(rb"<script\b([^>]*)>(.*?)</script>", restored, re.S)
assert len(scripts) == 44
for attributes, body in scripts:
    mode = "module" if b'type="module"' in attributes else "commonjs"
    subprocess.run(["node", "--check", "--input-type=" + mode], input=body, check=True)
print("Exact reconstruction and 44 syntax checks passed")


def smoke(browser, html, width):
    context = browser.new_context(offline=True, service_workers="block",
                                  viewport={"width": width, "height": 850})
    loaded, blocked, errors = set(), set(), []
    resources = {URL: (html, "text/html; charset=utf-8")}
    if html == after:
        for path, data in files.items():
            mime = "text/css" if path.endswith(".css") else "text/javascript"
            resources[URL.rsplit("/", 1)[0] + "/" + path] = (data, mime + "; charset=utf-8")

    def route(request_route):
        url = request_route.request.url
        if url in resources:
            loaded.add(url)
            body, mime = resources[url]
            request_route.fulfill(body=body, content_type=mime)
        else:
            blocked.add(urlsplit(url).hostname)
            request_route.abort()

    context.route("**/*", route)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL, timeout=90000)
    # Compare settled layout instead of sampling different animation frames.
    page.add_style_tag(content="*, *::before, *::after { animation: none !important; transition: none !important; }")
    page.evaluate("document.fonts.ready.then(() => true)")
    assert loaded == set(resources) and not errors, (set(resources) - loaded, errors)
    result = page.evaluate("""() => ({
        screen: document.body.innerText,
        globals: [typeof window.WheelChildArt?.render, typeof window.wcOpenProfile],
        sheets: Array.from(document.styleSheets, s => s.href && new URL(s.href).origin !== location.origin ? s.href : Array.from(s.cssRules, r => r.cssText)),
        buttons: Array.from(document.querySelectorAll('button'), b => b.getBoundingClientRect().toJSON())
    })""")
    assert "Sign In" in result["screen"] and result["globals"] == ["function", "function"]
    print(width, len(loaded), "local responses, blocked hosts", blocked)
    context.close()
    return result, blocked


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    for width in (1280, 390):
        original, hosts = smoke(browser, before, width)
        current, new_hosts = smoke(browser, after, width)
        assert new_hosts <= hosts
        for key in original:
            assert original[key] == current[key], key
    browser.close()
print("Offline sign-in, globals, styles and button geometry match")
