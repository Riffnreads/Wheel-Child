"""Check a previously evolved River Guardian through the actual saved list and hub."""
import json
from pathlib import Path
import shutil
import sys

from playwright.sync_api import expect, sync_playwright

root=Path(__file__).resolve().parents[1]
fixture_file=root/'tools/check_shared_care_browser.py'
fixture={'__file__':str(fixture_file)}
prefix=fixture_file.read_text().split('with sync_playwright() as playwright:')[0]
exec(compile(prefix,str(fixture_file),'exec'),fixture)
save=fixture['docs']['users/host/adventures/main']['snapshot']
registry=json.loads(save[fixture['REG']])
solo=next(item for item in registry if item['mode']=='solo')
state=json.loads(solo['data'][fixture['KEY']])
state.update(otterEvolvedStage=2,happinessEvolutionUnlocked=2)
state['creatures'][0].update(otterEvolvedStage=2,happinessEvolutionUnlocked=2)
solo['data'][fixture['KEY']]=json.dumps(state)
save[fixture['REG']]=json.dumps(registry)
fixture['baseline']=fixture['deepcopy'](fixture['docs'])
output=Path(sys.argv[1]).resolve()
output.mkdir(parents=True,exist_ok=True)

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-proxy-server'])
    for width in (1280,390,320):
        fixture['docs'].clear()
        fixture['docs'].update(fixture['deepcopy'](fixture['baseline']))
        fixture['versions'].clear()
        page,errors=fixture['page_for'](browser,width,True)
        fixture['signin'](page,'host')
        fixture['open_list'](page,'Solo')
        page.locator('#companionList button.wc-save-card').first.click()
        preview=page.locator('#existingPreviewArt')
        expect(preview.locator('img')).to_have_attribute('src','./assets/Creature_models/Otter/Riverguard_otter_idle.png')
        raised=preview.locator('img').evaluate('''img=>{
          const scene=img.parentElement;
          const shifted=img.getBoundingClientRect();
          img.style.top='0';
          const neutral=img.getBoundingClientRect();
          img.style.removeProperty('top');
          return {ratio:(neutral.top-shifted.top)/scene.clientHeight,sameSize:shifted.height===neutral.height};
        }''')
        assert 0.10 < raised['ratio'] < 0.12 and raised['sameSize'],(width,raised)
        url=preview.evaluate(r'''async el=>{
          const files=getComputedStyle(el).backgroundImage.match(/url\("([^"]+)"\)/);
          if(!files || !files[1].endsWith('/Riverguard_environment.png'))throw Error('Missing River Guardian preview image');
          const img=new Image();
          img.src=files[1];
          await img.decode();
          return img.src;
        }''')
        preview.screenshot(path=str(output/f'river-guardian-preview-{width}.png'))
        page.locator('#enterCompanion').click()
        page.locator('#gameShell [data-tab="home"]').click()
        expect(page.locator('#speciesDisplay')).to_have_text('River Guardian · Stage 3')
        page.wait_for_function('''()=>getComputedStyle(document.querySelector('[data-panel="home"] .stage')).backgroundImage.includes('data:image/jpeg;base64,')''')
        hub_override=page.locator('#petPlaceholder img').evaluate(
            "img=>img.matches('.wc-save-scene[data-species=otter][data-stage=\"2\"] > img')")
        assert not hub_override
        same=page.locator('[data-panel="home"] .stage').evaluate(r'''async (el,previewUrl)=>{
          const urls=getComputedStyle(el).backgroundImage.match(/url\("([^"]+)"\)/);
          const images=await Promise.all([previewUrl,urls[1]].map(async src=>{
            const img=new Image();
            img.src=src;
            await img.decode();
            return img;
          }));
          const canvas=document.createElement('canvas');
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          canvas.width=images[0].naturalWidth;
          canvas.height=images[0].naturalHeight;
          const pixels=images.map(img=>{
            ctx.drawImage(img,0,0);
            return ctx.getImageData(0,0,canvas.width,canvas.height).data;
          });
          return pixels[0].every((value,i)=>value===pixels[1][i]);
        }''',url)
        assert same and not errors,(width,same,errors)
        page.context.close()
        print(f'River Guardian at {width}: saved preview art matches the hub, and the preview sprite is raised by 11% only.',flush=True)
    browser.close()
