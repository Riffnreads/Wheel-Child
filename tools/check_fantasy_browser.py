"""Use the actual hub and its pose listeners with offline authorized look fixtures."""
import json,sys,shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
p=Path(__file__).with_name('check_shared_care_browser.py').resolve()
f={'__file__':str(p)}
exec(p.read_text().split('with sync_playwright() as playwright:')[0],f)
out=Path(sys.argv[1]);out.mkdir(exist_ok=True)
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-proxy-server'])
 page,errors=f['page_for'](b,320,True)
 f['signin'](page,'host'); f['loaded_hub'](page,'Solo')
 page.emulate_media(reduced_motion='reduce')
 keys=page.evaluate("""()=>{window.looks={};for(const [path,[k,p]] of Object.entries(wcFantasyPack.aliases))(looks[k]??={})[p]=path;
 window.WheelChildCostumeFrames=()=>window.testLook;return Object.keys(looks)}""")
 assert len(keys)==90
 obs=[]
 page.clock.install();page.clock.pause_at(page.evaluate('Date.now()')+500)
 for i,key in enumerate(keys):
  species,stage,look=key.split(':')
  page.evaluate("""async k=>{const [s,n,c]=k.split(':');window.testLook=c?looks[k]:undefined;window.WheelChildCostumeFrames=()=>window.testLook;
   document.body.dataset.wcSpecies=s;document.querySelector('#speciesDisplay').textContent='Fixture · Stage '+n;
   WheelChildArt.renderShared({id:s+'-'+n,stage:n-1});
   document.dispatchEvent(new Event('wc:wardrobe-outfit'));
   await Promise.all(Object.values(wcFantasyPack.frames[k]).map(row=>wcStory.warm(row[0]))) }""",key)
  for pose in ['idle','pet','play','feed','blink']:
   if pose=='blink':
    page.evaluate("k=>wcStory.render(document.querySelector('#petPlaceholder img'),looks[k].idle,'blink')",key)
   elif pose!='idle':
    page.evaluate("detail=>document.dispatchEvent(new CustomEvent('wc:companion-care',{detail}))",pose)
   page.clock.run_for(32)
   try:
    page.wait_for_function("""([k,p])=>{const img=document.querySelector('#petPlaceholder img'),[file,w,h]=wcFantasyPack.frames[k][p];return img?.currentSrc.endsWith('/'+file)&&img.complete&&img.naturalWidth===w&&img.naturalHeight===h}""",arg=[key,pose],polling=50,timeout=7000)
   except Exception:
    print(key,pose,page.locator('#petPlaceholder img').evaluate("e=>[e.src,e.currentSrc.slice(-120),e.dataset.pose,window.testLook?.idle,WheelChildCostumeFrames.toString().slice(0,90)]"));raise
   box=page.evaluate("""([k,p])=>{const i=document.querySelector('#petPlaceholder img'),r=i.getBoundingClientRect(),s=i.closest('.stage').getBoundingClientRect(),[,w,h,x,y,l,t,a,b]=wcFantasyPack.frames[k][p];return [r.left-s.left+l*r.width/w,r.top-s.top+t*r.height/h,s.right-r.left-a*r.width/w,s.bottom-r.top-b*r.height/h,Math.abs(r.width/w-r.height/h)]}""",[key,pose])
   assert min(box)>=0 and box[4]<.001,(key,pose,box)
   obs.append([key,pose,box])
   if (not look and pose=='idle') or (species=='dragon' and pose=='play' and look):
    page.locator('#petPlaceholder').locator('xpath=..').screenshot(path=out/(key.replace(':','-')+pose+'.jpg'))
  if i%10==9:print(len(obs),key)
 assert len(obs)==450 and not errors,errors
 for category in ['defaults','rewards','icons','images','atlas']:
  num=page.evaluate("""async cat=>{const files=[...new Set(Object.values(wcFantasyPack[cat]).map(v=>Array.isArray(v)?v[0]:v))];for(const file of files)if(!await wcStory.warm(file))throw Error(file);return files.length}""",category)
  print(category,num)
 (out/'matrix.json').write_text(json.dumps(obs))
 b.close()
