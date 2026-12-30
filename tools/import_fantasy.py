"""Run from the app checkout after verifying and unpacking 5f37ebf5147e."""
import json,hashlib,sys
from pathlib import Path
from PIL import Image

src=Path(sys.argv[1]).resolve()
out=Path('assets/RealisticFantasy/v1')
def read(p):return json.loads(Path(p).read_text())
def digest(b):return hashlib.sha256(b).hexdigest()
inventory={}
def copy(p,name,row=None):
    assert p.resolve().is_relative_to(src) and (out/name).resolve().is_relative_to(out.resolve())
    b=p.read_bytes()
    sha=digest(b)
    if row:assert sha==row['sha256'],p
    path=out/name
    path.parent.mkdir(parents=True,exist_ok=True)
    if not path.exists() or path.read_bytes()!=b:path.write_bytes(b)
    inventory[name]=sha
    return name

frames={}
aliases={}
def frame(form,pose,old,p,row,costume=''):
    species,n=form['species'],form['visibleStage']
    key=f'{species}:{n}:{costume}'
    assert Path(old).is_file(),old
    assert old not in aliases,old
    name=f'{species}/{costume or "base"}/{n}/{pose}.png'
    copy(p,name,row)
    with Image.open(p) as im:
        assert im.mode=='RGBA' and list(im.size)==row['canvas'],p
        alpha=im.getchannel('A')
        assert alpha.getextrema()==(0,255)
        box=alpha.point(lambda a:255 if a>=12 else 0).getbbox()
    anchor=row.get('logicalAnchor',row.get('anchor'))
    assert anchor and box
    frames.setdefault(key,{})[pose]=[name,*row['canvas'],*anchor,*box]
    aliases[old]=[key,pose]
guide=read(src/'integration-guide/companion-art-map.json')
for form in guide['forms']:
    idle=form['newIdle']
    frame(form,'idle',form['existingIdle'],src/'base/BaseSprites'/Path(idle['packagePath']).name,idle)
    for pose,r in form['poses'].items():
        frame(form,pose,r['existingPath'],src/'base-actions'/r['packagePath'],r)
sets={s['id']:s for p in Path('assets/Costumes').glob('manifest*.json') for s in read(p)['sets'].values()}
for p in sorted(src.glob('costume-*/manifest.json')):
    d=read(p)
    for r in next(v for v in d.values() if isinstance(v,list) and len(v)>=16):
        c=r['costumeId']
        s=sets[c]
        assert s['species']==r['species'] and s['priceTokens']==300
        old=s['stages'][str(r['visibleStage'])][r['pose']]
        assert old==r['existingRepoPath']
        frame(r,r['pose'],old,p.parent/r['path'],r,c)
assert len(aliases)==450 and len(frames)==90 and all(set(x)=={'idle','blink','pet','play','feed'} for x in frames.values())
print('450 verified foregrounds')
defaults={}
for r in read(src/'base/Habitats/habitat-manifest.json')['assets']:
    assert Path(r['previousGroundedAsset']).exists()
    defaults[r['id']]=copy(src/'base/Habitats'/Path(r['filename']).name,'default/'+r['id']+'.webp',r)
scenes={}
rewards=read(src/'reward-habitats/reward-update-manifest.json')
byid={x['id']:x for x in rewards['updated']}
images={}
for r in read('assets/GroundedEnvironments/reward-manifest.json')['backdrops']:
    k=r['id']
    if k not in byid:
        assert r['species']+'/'+k in rewards['unchanged']
        continue
    a=byid[k]
    assert a['legacyPath']==r['imageOverride'] and a['originalSha256']==digest(Path(r['imageOverride']).read_bytes())
    name=copy(src/'reward-habitats'/a['localReplacement'],'reward/'+k+'.webp',a)
    scenes[k]=[name,a['recommendedPlacement']]
    images[r['originalAsset']]=images[r['imageOverride']]=name
icons={}
for r in read(src/'base/DiscoveryIcons/manifest.json')['icons']:
    species=r['id'].split('-')[0]
    icons[species]=copy(src/'base/DiscoveryIcons'/Path(r['path']).name,'discovery/'+species+'.png',r)
images['assets/Icons/behemoth/behemoth-default.png']=icons['behemoth']
products={r['id']:r for r in read('assets/Icons/manifest.json')['icons']}
for r in read(src/'shop-emblems/manifest.json')['icons']:
    assert products[r['id']]['image']==r['legacyPath'] and products[r['id']]['priceTokens']==r['priceTokens']
    images[r['legacyPath']]=copy(src/'shop-emblems'/r['candidatePath'],'emblems/'+r['id']+'.png',r)
atlas={}
pack=read(src/'atlas/atlas-manifest.json')
for role in ['tutorial','dash']:
    for r in pack[role]['frames']:
        p=src/'atlas'/r['image']
        key=str(r['legacyRow'])+':'+str(r['legacyColumn']) if role=='tutorial' else r['name']
        assert Image.open(p).size==tuple(r['size'])
        name=copy(p,'atlas/'+p.name,r)
        atlas[key]=[name,*r['anchor']]
front={r['name']:next(k for k,v in atlas.items() if Path(v[0]).name==Path(r['newFrame']).name) for r in read(src/'atlas/front-sequence-manifest.json')['frames']}
assert len(front)==12 and len(atlas)==48 and len(icons)==8 and len(products)==33 and len(images)==55 and len(scenes)==11 and len(defaults)==10
print(len(inventory),'physical files',sum((out/k).stat().st_size for k in inventory))
manifest=dict(version='5f37ebf5147e',frames=frames,aliases=aliases,defaults=defaults,rewards=scenes,images=images,icons=icons,atlas=atlas,front=front)
Path('scripts/fantasy-pack-v1.js').write_text('window.wcFantasyPack='+json.dumps(manifest,separators=(',',':'))+';\n')
Path(sys.argv[2]).write_text(json.dumps(inventory,indent=2))
