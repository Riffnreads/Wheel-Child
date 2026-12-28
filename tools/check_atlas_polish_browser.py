"""Drive both production tutorials with localhost browser fixtures and real Atlas art."""
from pathlib import Path
import io
import shutil
import sys
from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

root=Path(__file__).resolve().parents[1]
fixture_path=root/'tools/check_shared_care_browser.py'
fixture={'__file__':str(fixture_path)}
exec(compile(fixture_path.read_text().split('with sync_playwright() as playwright:')[0],str(fixture_path),'exec'),fixture)
output=Path(sys.argv[1])
output.mkdir(parents=True,exist_ok=True)
shots=[]
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-proxy-server'])
    for width, mode, total in ((1280,'menu',9),(390,'solo',11)):
        page, errors=fixture['page_for'](browser,width,True)
        page.emulate_media(reduced_motion='no-preference')
        fixture['signin'](page,'host')
        if mode=='solo':
            fixture['loaded_hub'](page,'Solo')
            page.locator('#wcAdventureSettingsFixed').click()
        else:
            page.locator('#wcMusicToggle').click()
        page.locator('#wc236Replay').click()
        tour=page.locator('#wc236Otto')
        scene=page.locator('#wc236Scene')
        portrait=page.locator('#wc236Pose')
        expect(tour).to_have_attribute('data-tour',mode)
        expect(tour).to_be_visible()
        page.clock.install()
        page.clock.pause_at(page.evaluate('Date.now()')+50)
        seen=[]
        poses={1:'wave',2:'gesture',3:'look',5:'think',7:'gesture',8:'jump'} if mode=='menu' else {1:'wave',2:'gesture',4:'look',5:'think',6:'gesture',8:'look',9:'read',10:'jump'}
        for step in range(1,total+1):
            expect(page.locator('#wc236Count')).to_have_text(f'{step} / {total}')
            seen.append(page.locator('#wc236Text').inner_text())
            cue=poses.get(step,'idle')
            page.clock.run_for(850)
            expect(portrait).to_have_attribute('data-atlas-pose',cue)
            if step in ((1,2,3,5) if mode=='menu' else (5,6,9,10)):
                shots.append((f'{mode.title()} {step} · {cue}',Image.open(io.BytesIO(portrait.screenshot())).convert('RGB')))
            if cue=='look':
                row,column=map(int,portrait.get_attribute('data-atlas-frame').split(':'))
                assert (row,column) in [(9,1),(9,2),(9,3),(10,5),(10,6),(10,7)]
                page.set_viewport_size({'width':width-28,'height':860})
                page.clock.run_for(1100)
                expect(portrait).to_have_attribute('data-atlas-frame','0:0')
                page.set_viewport_size({'width':width,'height':900})
                page.clock.run_for(400)
            else:
                page.clock.run_for(2900)
                expect(portrait).to_have_attribute('data-atlas-frame','0:0')
            if step == 2:
                page.locator('#wc236Back').click()
                page.clock.run_for(40)
                expect(page.locator('#wc236Count')).to_have_text(f'1 / {total}')
                scene.press('Enter')
                page.clock.run_for(40)
                expect(page.locator('#wc236Count')).to_have_text(f'2 / {total}')
            if step==total and mode=='solo':
                page.locator('#wc236Never').check()
            scene.press('Enter')
            page.clock.run_for(540)
        assert len(set(seen))==total and all(seen)
        expect(tour).to_be_hidden()
        if mode=='solo':
            assert page.evaluate("localStorage.getItem('wc240SoloTutorialDismissed')")=='yes'
            page.locator('#wcAdventureSettingsFixed').click()
        else:
            page.locator('#wcMusicToggle').click()
        page.emulate_media(reduced_motion='reduce')
        page.locator('#wc236Replay').click()
        page.clock.run_for(2200)
        expect(portrait).to_have_attribute('data-atlas-frame','0:0')
        scene.press('Enter')
        page.clock.run_for(2800)
        expect(portrait).to_have_attribute('data-atlas-frame','0:0')
        page.locator('#wc236Skip').click()
        expect(tour).to_be_hidden()
        assert not errors,errors
        page.context.close()
        print(f'Atlas {mode} {width}: {total} steps, sampled authored gestures, slow dwell, soft glance, resize, Back, keyboard finish, reduced-motion replay and skip.',flush=True)
    browser.close()
sheet=Image.new('RGB',(760,430),'#241931')
labels=ImageDraw.Draw(sheet)
for index,(name,frame) in enumerate(shots):
    x,y=index%4*190,index//4*215
    frame.thumbnail((168,182))
    sheet.paste(frame,(x+(190-frame.width)//2,y+22))
    labels.text((x+10,y+5),name,fill='#f2d6a5')
sheet.save(output/'atlas-actual-motion-frames.png')
