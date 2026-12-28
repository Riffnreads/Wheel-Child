"""Check all 30 forms through the real companion panel with offline Firebase fixtures."""
import json
import os
from pathlib import Path
import shutil
import sys
import time

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
source = root / 'tools/check_shared_care_browser.py'
prefix = source.read_text().split('with sync_playwright() as playwright:')[0]
fixture = {'__file__': str(source)}
exec(compile(prefix, str(source), 'exec'), fixture)
manifest = json.loads((root / 'assets/Creature_models/stage2-5-poses.json').read_text())

stage_one = {
    'cat': ('cat/Kitten-', ('Idle','Blink','Pet','Play','Feed')),
    'otter': ('Baby_otter_', ('idle','blink','pet','wag','feed')),
    'wolf': ('Wolf/Wolf-pup-', ('../Wolf/wolf-pup-idle','blink','pet','play','feed')),
    'griffin': ('griffin/Griffin-hatchling-', ('../griffin/Griffin-hatchling','blink','pet','play','feed')),
    'dragon': ('dragon/Crimson-hatchling-', None),
    'phoenix': ('Pheonix/Crimson-hatchling-pheonix-', None),
    'leviathan': ('Leviathan/Leviathan-hatchling-', ('idle','blink','pet','play','feeding')),
    'behemoth': ('Behemoth/Stoneborn-calf-behemoth-', None),
}
names = ('idle','blink','pet','play','feed')
forms = []
for species, (base, files) in stage_one.items():
    files = files or names
    assets = {key: 'assets/Creature_models/' + (name[3:] if name.startswith('../') else base + name) + '.png'
              for key, name in zip(names, files, strict=True)}
    forms.append(dict(species=species, stage=1, idle=assets.pop('idle'), poses=assets))
forms.extend(manifest['sets'])
assert len(forms) == 30 and sum('placement' in form for form in forms) == 22

set_form = '''([species, stage]) => {
    document.body.dataset.wcSpecies = species;
    document.querySelector('#speciesDisplay').textContent = `Fixture · Stage ${stage}`;
    window.WheelChildArt.renderShared({id: species + '-' + stage, stage: stage - 1});
}'''
frame = '''async ({pose, file, placement, idleSize}) => {
    const image = document.querySelector('#petPlaceholder img');
    const active = image.currentSrc;
    if (image.dataset.pose !== pose || !image.complete || !image.naturalWidth) return false;
    if (!placement) return active.endsWith('/' + file);
    if (!active.startsWith('blob:') || image.naturalWidth !== idleSize[0] ||
        image.naturalHeight !== idleSize[1]) return false;
    // Compare the decoded frame to the source rendered on the original idle canvas.
    // This checks the actual sprite and its offset, not just the pose marker.
    const source = new Image();
    source.src = './' + file;
    await source.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = idleSize;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    const [x, y, scale] = placement;
    ctx.drawImage(source, x, y, source.width * scale, source.height * scale);
    const expected = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
    const observed = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let differing = 0, painted = 0;
    for (let i = 0; i < expected.length; i += 4) {
        if (expected[i+3] >= 32) painted++;
        if (Math.abs(expected[i+3] - observed[i+3]) > 1) differing++;
        else if (expected[i+3] >= 128 &&
                 [0,1,2].some(j => Math.abs(expected[i+j] - observed[i+j]) > 3)) differing++;
    }
    if (!painted || differing / painted > .001) throw new Error(file + ' pixel mismatch: ' + differing + '/' + painted);
    return true;
}'''
care = "(pose) => document.dispatchEvent(new CustomEvent('wc:companion-care',{detail:pose}))"

def box(path):
    return Image.open(root / path).convert('RGBA').getchannel('A').point(lambda a: 255 if a >= 32 else 0).getbbox()

def inspect_placement(form):
    if 'placement' not in form:
        return
    x, y, scale = form['placement']
    idle = box(form['idle'])
    width, height = form['idleSize']
    for path in form['poses'].values():
        left, top, right, base = box(path)
        assert 0 <= x + left * scale < x + right * scale <= width, path
        assert 0 <= y + top * scale < y + base * scale <= height, path
    left, top, right, base = box(form['poses']['blink'])
    # The planted/visible base and horizontal center stay near the idle; both
    # visible dimensions retain scale despite the authored silhouette changes.
    assert abs(y + base * scale - idle[3]) < height * .07, form
    assert abs(x + (left + right) * scale / 2 - (idle[0] + idle[2]) / 2) < width * .08, form
    assert (right-left)*scale >= .70*(idle[2]-idle[0]), form
    assert (base-top)*scale >= .70*(idle[3]-idle[1]), form

for form in forms:
    inspect_placement(form)

preview = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if preview:
    preview.mkdir(parents=True, exist_ok=True)
sample = {('dragon', 4), ('phoenix', 3), ('leviathan', 5), ('otter', 3)}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-proxy-server'])
    for width in map(int, os.environ.get("WC_POSE_WIDTHS", "1280,390").split(",")):
        page, errors = fixture['page_for'](browser, width, True)
        page.emulate_media(reduced_motion='no-preference')
        fixture['signin'](page, 'host')
        fixture['loaded_hub'](page, 'Solo')
        page.evaluate('''() => {
            Math.random = () => 0;
            window.fixturePoseBlobs = 0;
            const create = URL.createObjectURL.bind(URL);
            URL.createObjectURL = blob => {
                if (blob.type === 'image/png') window.fixturePoseBlobs++;
                return create(blob);
            };
        }''')
        page.clock.install()
        img = page.locator('#petPlaceholder img')
        page.clock.pause_at(page.evaluate("Date.now()") + 50)
        captured = {}
        for form in forms:
            # Each iteration uses a distinct real renderer identity and starts a fresh timer.
            identifier = (form['species'], form['stage'])
            print(f'{width}: {identifier[0]} Stage {identifier[1]}', flush=True)
            page.evaluate("window.fixturePoseBlobs = 0")
            page.evaluate(set_form, list(identifier))
            expect(img).to_have_attribute('data-pose', 'idle', timeout=10000)
            page.wait_for_function('path => document.querySelector("#petPlaceholder img").currentSrc.endsWith("/" + path)', arg=form['idle'])
            scene = page.locator('#petPlaceholder').locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " stage ")][1]')
            def capture(pose):
                if preview and identifier in sample and pose in ('idle','blink','play'):
                    import io
                    raw = scene.screenshot(timeout=10000)
                    captured[(*identifier, pose)] = Image.open(io.BytesIO(raw)).convert('RGB')

            def expect_frame(pose):
                args = dict(pose=pose, file=form['poses'][pose])
                if 'placement' in form:
                    args.update(placement=form['placement'], idleSize=form['idleSize'])
                deadline = time.monotonic() + 6
                while not page.evaluate(frame, args):
                    if time.monotonic() >= deadline:
                        raise AssertionError((identifier, pose, img.evaluate('(img) => [img.dataset.pose,img.currentSrc]')))
                    time.sleep(.05)

            # Freeze virtual time for decoder and screenshot work, then drive the
            # real blink timer so a loaded machine cannot miss its brief window.
            capture('idle')
            # Let decoding finish before advancing the blink timer on larger canvases.
            if 'placement' in form:
                deadline = time.monotonic() + 10
                while page.evaluate('window.fixturePoseBlobs') < 4:
                    if time.monotonic() >= deadline:
                        raise AssertionError(f'Could not prepare all four frames: {identifier}')
                    time.sleep(.05)
            else:
                page.evaluate('''async paths => Promise.all(paths.map(path => {
                    const sprite = new Image();
                    sprite.src = './' + path;
                    return sprite.decode();
                }))''', list(form['poses'].values()))
            page.clock.fast_forward(3000)
            expect_frame('blink')
            capture('blink')
            page.clock.fast_forward(150)
            expect(img).to_have_attribute('data-pose','idle')
            for pose in ('pet','play','feed'):
                page.evaluate(care, pose)
                expect_frame(pose)
                capture(pose)
                page.clock.fast_forward(600)
            # The final action survives previous timers, then returns to original idle.
            expect_frame('feed')
            page.clock.fast_forward(910)
            expect(img).to_have_attribute('data-pose','idle')
            page.wait_for_function('path => document.querySelector("#petPlaceholder img").currentSrc.endsWith("/" + path)', arg=form['idle'])
        assert not errors, errors
        if preview:
            sheet = Image.new('RGB', (900, 4 * 168), '#21172f')
            draw = ImageDraw.Draw(sheet)
            for row, (species, stage) in enumerate(sorted(sample)):
                for column, pose in enumerate(('idle','blink','play')):
                    image = captured[(species, stage, pose)]
                    image.thumbnail((288,141))
                    x, y = column*300, row*168
                    sheet.paste(image, (x + (300-image.width)//2, y+20))
                    draw.text((x+10,y+4), f'{species.title()} Stage {stage} · {pose}', fill='#f6dbab')
            sheet.save(preview / f'companion-poses-{width}.png')
        page.context.close()
        print(f'PASS {width}: 30 original idles, 120 decoded poses, natural idle return and 60 interruptions', flush=True)
    browser.close()
