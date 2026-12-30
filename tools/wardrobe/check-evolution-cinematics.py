"""Render every approved transition in Chromium using the actual game entry and art."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
import sys
from PIL import Image
from playwright.sync_api import expect, sync_playwright

root=Path(__file__).resolve().parents[2]
fixture_file=root/'tools/check_shared_care_browser.py'
fixture={'__file__':str(fixture_file)}
exec(compile(fixture_file.read_text().split('with sync_playwright() as playwright:')[0],str(fixture_file),'exec'),fixture)
manifest=json.loads((root/'assets/EvolutionEffects/manifest.json').read_text())
overrides={o['transitionId']:o for o in json.loads((root/'assets/EvolutionEffects/Mythic/mythic-finale-overrides.json').read_text())['overrides']}
assert len(manifest['transitions'])==22 and len(manifest['speciesEffects'])==8
for folder,mythic in (('assets/EvolutionEffects',False),('assets/EvolutionEffects/Mythic',True)):
    assets=root/folder
    rows=json.loads((assets/'asset-validation.json').read_text())['assets']
    assert len(rows)==(4 if mythic else 24)
    for row in rows:
        file=assets/row['file']
        assert file.stat().st_size==row['bytes' if mythic else 'size']
        with Image.open(file) as png:
            assert list(png.size)==row['dimensions'] and png.mode=='RGBA'
            expected=(row['alphaMin'],row['alphaMax']) if mythic else tuple(row['alphaRange'])
            assert png.getchannel('A').getextrema()==expected

result=Path(sys.argv[1])
result.mkdir(parents=True,exist_ok=True)
layers_only='--layers-only' in sys.argv
costumes=json.loads((root/'assets/Costumes/manifest.json').read_text())['sets']
backdrops=json.loads((root/'assets/Backdrops/manifest.json').read_text())['backdrops']
aura=json.loads((root/'assets/Auras/manifest.json').read_text())['auraItems'][0]

scene='[data-panel="home"] .stage'
setup="""spec=>{
 const panel=document.querySelector('[data-panel="home"] .stage');
 window.cinematicAudit={shown:spec.fromStage,completions:0,valid:true};
 const update=stage=>{
   window.cinematicAudit.shown=stage;
   document.body.dataset.wcSpecies=spec.species;
   document.getElementById('speciesDisplay').textContent='Fixture · Stage '+stage;
   window.WheelChildArt.renderShared({id:spec.species,stage:stage-1});
 };
 window.cinematicAudit.update=update;
 update(spec.fromStage);
}"""
start="""spec=>{
 const panel=document.querySelector('[data-panel="home"] .stage');
 const check=window.cinematicAudit;
 check.cancel=window.WheelChildEvolution.play(panel,{species:spec.species,from:spec.fromStage-1,to:spec.toStage-1,current:()=>check.valid},
   ()=>check.update(spec.toStage),()=>check.completions++);
}"""
def state(page):
    return page.locator(scene).evaluate("""el=>{
      const front=el.querySelector('.wc-evolution-front');
      const pixels=front?.getContext('2d').getImageData(0,0,front.width,front.height).data;
      const rect=el.getBoundingClientRect();
      return {phase:el.dataset.wcEvolutionPhase,preset:el.dataset.wcEvolutionPreset,
        sprite:el.querySelector('#petPlaceholder img')?.currentSrc,
        stage:window.cinematicAudit.shown,finished:window.cinematicAudit.completions,
        offset:parseFloat(el.style.getPropertyValue('--wc-evo-sprite-y'))||0,
        jolt:parseFloat(el.style.getPropertyValue('--wc-evo-jolt-x'))||0,
        painted:pixels?.some((v,i)=>i%4===3&&v>0)||false,
        scene:[rect.x,rect.y,rect.width,rect.height]};
    }""")

def advance(page,ms):
    page.clock.fast_forward(round(ms))

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-proxy-server'])
    for width in ((1280,320) if layers_only else (1280,390,320,414)):
        fixture['docs'].clear()
        fixture['docs'].update(fixture['deepcopy'](fixture['baseline']))
        fixture['versions'].clear()
        page,errors=fixture['page_for'](browser,width,True)
        page.emulate_media(reduced_motion='no-preference')
        fixture['signin'](page,'host')
        fixture['loaded_hub'](page,'Solo')
        panel=page.locator(scene)
        expect(panel).to_be_visible()
        now=datetime.now(timezone.utc)
        page.clock.install(time=now)
        page.clock.pause_at(now+timedelta(seconds=2))
        pool=manifest['transitions'] if width in (1280,390) else [manifest['transitions'][i] for i in (0,1,17,21)]
        if layers_only:pool=[manifest['transitions'][i] for i in (1,17,21)]
        for spec in pool:
            if layers_only:
                species=spec['species']
                page.evaluate("""({species,items,background,aura})=>{
                   window.WheelChildCostumeFrames=(kind,stage)=>kind===species?items[stage]:undefined;
                   window.WheelChildBackdrop=()=>background;
                   window.WheelChildAura=()=>aura;
                }""",{
                    'species':species,'items':costumes[species]['stages'],
                    'background':next(item for item in backdrops if item['species']==species),
                    'aura':aura,
                })
            page.evaluate(setup,spec)
            if layers_only:
                page.evaluate("document.dispatchEvent(new Event('wc:wardrobe-outfit'))")
                expect(panel).to_have_attribute('data-wc-aura-mounted','')
                assert panel.get_attribute('data-wc-fantasy-backdrop')
                expect(panel.locator('#petPlaceholder img')).to_have_attribute('srcset',fixture['re'].compile('/RealisticFantasy/'))

            page.wait_for_function("n=>{const i=document.querySelector('#petPlaceholder img');return i?.dataset.storyFrame?.endsWith('/'+n+'/idle.png')&&i.complete&&i.naturalWidth>0}",arg=spec['fromStage'],polling=50,timeout=10000)
            initial=state(page)
            page.evaluate(start,spec)
            expect(panel).to_have_attribute('data-wc-evolution-transition',spec['id'],timeout=5000)
            first=1000 if spec['durationSeconds']>6 else 800
            advance(page,first)
            gather=state(page)
            assert gather['stage']==spec['fromStage'] and gather['scene']==initial['scene'],(width,spec['id'],gather)
            cue=overrides.get(spec['id'])
            checkpoint=0.42*spec['durationSeconds']*1000
            if cue:
                checkpoint=2850 if spec['species']=='leviathan' else 3150
            if cue and spec['species']=='behemoth':
                advance(page,1108-first)
                assert abs(state(page)['jolt'])>1
                first=1108
            advance(page,checkpoint-first)
            gathered=state(page)
            assert gathered['painted'] and gathered['stage']==spec['fromStage'],(width,spec['id'],gathered)
            if cue:
                assert gathered['offset']>12,(width,spec['id'],gathered)
                if spec['species']=='behemoth':
                    assert gathered['preset']=='worldquake-eruption'
            reveal=spec['durationSeconds']*680
            if cue:
                reveal=5300
            advance(page,reveal-checkpoint)
            changed=state(page)
            assert changed['stage']==spec['toStage'] and changed['painted'],(width,spec['id'],changed)
            if cue:
                assert changed['offset']>0,(width,spec['id'],changed)
                if spec['species']=='behemoth':
                    advance(page,920)
                    reveal+=920
                    impact=state(page)
                    assert abs(impact['jolt'])>1,(width,spec['id'],impact)
                    assert impact['scene']==initial['scene']
            title_time=max(reveal,spec['durationSeconds']*825)
            if title_time>reveal:advance(page,title_time-reveal)
            expect(panel.locator('.wc-evolution-name')).to_have_text(spec['toName'])
            if spec['final'] and (width==390 or spec['id'] in overrides):
                page.screenshot(path=str(result/f"{spec['id']}-{width}.png"))
            advance(page,spec['durationSeconds']*1000-title_time+180)
            done=state(page)
            assert done['finished']==1 and not done['phase'] and done['stage']==spec['toStage'],(width,spec['id'],done)
            page.wait_for_function("n=>{const i=document.querySelector('#petPlaceholder img');return i?.dataset.storyFrame?.endsWith('/'+n+'/idle.png')&&i.complete&&i.naturalWidth>0}",arg=spec['toStage'],polling=50,timeout=10000)
            assert state(page)['sprite']!=initial['sprite'],(width,spec['id'],state(page))
            if layers_only:
                assert '/RealisticFantasy/' in state(page)['sprite'] and '/'+str(spec['toStage'])+'/' in state(page)['sprite']
                expect(panel).to_have_attribute('data-wc-aura-mounted','')
                assert panel.get_attribute('data-wc-fantasy-backdrop')

        print(f'{width}px: {len(pool)} actual rendered full-length stages and titles passed.',flush=True)
        # Reduced motion and explicit cancellation use the same engine entry.
        page.evaluate(setup,pool[0])
        page.emulate_media(reduced_motion='reduce')
        page.wait_for_timeout(200)
        page.evaluate(start,pool[0])
        expect(panel.locator('.wc-evolution-title[data-reduced]')).to_be_visible()
        assert not state(page)['painted'] and state(page)['stage']==pool[0]['toStage']
        advance(page,640)
        page.emulate_media(reduced_motion='no-preference')
        page.evaluate(setup,pool[0])
        page.wait_for_timeout(200)
        page.evaluate(start,pool[0])
        expect(panel).to_have_attribute('data-wc-evolution-transition',pool[0]['id'])
        page.evaluate('window.cinematicAudit.valid=false')
        advance(page,50)
        assert state(page)['stage']==pool[0]['fromStage'] and state(page)['finished']==1
        if layers_only:
            missing=next(item for item in manifest['transitions'] if item['id']=='wolf-1-to-2')
            page.route('**/assets/EvolutionEffects/wolf-gather.png',lambda route:route.abort())
            page.evaluate(setup,missing)
            page.evaluate(start,missing)
            expect(panel.locator('.wc-evolution-title[data-reduced]')).to_be_visible()
            assert state(page)['stage']==missing['toStage'] and not state(page)['painted']
            advance(page,640)
        assert not errors,errors
        print(f'{width}px: {len(pool)} actual rendered transitions, old/new art, phase timing, title, reduced motion and cancellation passed.',flush=True)
        page.context.close()
    browser.close()
