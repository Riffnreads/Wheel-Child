"""Run from repo root with Python Playwright, Chromium, Git and Node. No server needed."""
from pathlib import Path
import re
import subprocess
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

BASE = "0b824b983c66d43429438224d8e26b61b86c8056"
URL = "http://127.0.0.1/Wheel-Child/index%281%29.html"
before = subprocess.check_output(["git", "show", BASE + ":index(1).html"])
after = Path("index(1).html").read_bytes()
files = {}


def inline(match):
    identifier, path = match.groups()
    path = path.decode()
    tag = b"style" if path.endswith(".css") else b"script"
    files[path] = Path(path).read_bytes()
    return b'<' + tag + b' id="' + identifier + b'">' + files[path] + b'</' + tag + b'>'


restored = re.sub(rb'<script id="([^"]+)" src="(scripts/[\w-]+\.js)"></script>', inline, after)
restored = re.sub(rb'<link id="([^"]+)" rel="stylesheet" href="(styles/[\w-]+\.css)">', inline, restored)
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
