"""Exercise Aura footprints against all 30 actual companion forms and four viewports."""
import json
import shutil
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

root=Path(__file__).resolve().parents[2]
fixture_file=root/'tools/check_shared_care_browser.py'
fixture={'__file__':str(fixture_file)}
exec(compile(fixture_file.read_text().split('with sync_playwright() as playwright:')[0],str(fixture_file),'exec'),fixture)
forms=[(species,1) for species in ('cat','otter','wolf','griffin','dragon','phoenix','leviathan','behemoth')]
forms+= [(x['species'],x['stage']) for x in json.loads((root/'assets/Creature_models/stage2-5-poses.json').read_text())['sets']]
assert len(forms)==30
output=Path(sys.argv[1])
output.mkdir(parents=True,exist_ok=True)

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-proxy-server'])
    page,errors=fixture['page_for'](browser,1280,True)
    fixture['signin'](page,'host')
    fixture['loaded_hub'](page,'Solo')
    page.locator('#gameShell [data-tab="home"]').click()
    aura_items=page.evaluate('window.WheelChildAuras.catalog')
    assert len(aura_items)==8
    stage=page.locator('[data-panel="home"] .stage')
    for width in (1280,390,320,414):
        page.set_viewport_size({'width':width,'height':900})
        for index,(species,form) in enumerate(forms):
            item=aura_items[index % 8]
            result=page.evaluate('''async ({species,form,item}) => {
              window.removeFixtureAura?.();
              document.body.dataset.wcSpecies = species;
              document.querySelector('#speciesDisplay').textContent = `Fixture · Stage ${form}`;
              const src = window.WheelChildPoseArt.idle(species,form);
              window.WheelChildArt.renderShared({id:species+'-'+form,stage:form-1});
              return src;
            }''',dict(species=species,form=form,item=item))
            assert result,(species,form)
            page.wait_for_function(r'src => {const i=document.querySelector("#petPlaceholder img");return i.complete && i.naturalWidth && i.currentSrc.endsWith(src.replace(/^\.\//,""));}',arg=result)
            page.evaluate('''({item,src}) => {
              const stage=document.querySelector('[data-panel="home"] .stage');
              window.removeFixtureAura=window.WheelChildAuras.mount(stage,item,()=>({image:stage.querySelector('#petPlaceholder img'),source:src}));
            }''',dict(item=item,src=result))
            ring=stage.locator('.wc-aura-ring')
            expect(ring).to_be_visible()
            assert ring.evaluate('''async ring=>{
              await ring.querySelector('img').decode();
              const p=ring.parentElement.getBoundingClientRect(), q=ring.getBoundingClientRect();
              const base=q.top+q.height*.8046875;
              return base>=p.top && base<=p.bottom && q.left>=p.left-2 && q.right<=p.right+2
                && q.width>=44 && getComputedStyle(ring).pointerEvents==='none';
            }'''),(width,species,form,item['id'])
            if width in (1280,390) and (species,form) in [('phoenix',3),('dragon',4),('leviathan',5),('otter',3)]:
                stage.screenshot(path=str(output/f'aura-{species}-{form}-{width}.png'))
            if width==1280:
                placement=ring.evaluate("el=>[el.style.left,el.style.top,el.style.width]")
                for pose in ('pet','play','feed'):
                    page.evaluate("(pose)=>document.dispatchEvent(new CustomEvent('wc:companion-care',{detail:pose}))",pose)
                    page.wait_for_function('''pose => {
                      const image=document.querySelector('#petPlaceholder img');
                      return image.dataset.pose===pose && image.complete && image.naturalWidth>0;
                    }''',arg=pose)
                    assert ring.evaluate("el=>[el.style.left,el.style.top,el.style.width]")==placement,(species,form,pose)
        print(f'Auras {width}px: 30 real sprite forms, all eight loaded aura textures, bounded ring anchor and pointer isolation.',flush=True)
    assert not errors,errors
    browser.close()
