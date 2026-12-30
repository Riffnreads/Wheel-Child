"""Actual application, routed synthetic-only QA of the common button family.

Run: python tools/check_button_family_browser.py PREVIEW_DIRECTORY
All requests intercepted by the repository's existing fixture. No live accounts.
"""
from copy import deepcopy
from pathlib import Path
import json, os, re, shutil, sys
from playwright.sync_api import sync_playwright, expect

p = Path(__file__).with_name('check-circle-action-browser.py')
prefix = p.read_text().split('with sync_playwright() as pl:')[0]
kit = {'__file__':str(p)}
exec(compile(prefix,str(p),'exec'),kit)
ns = kit['ns']
docs = ns['docs']
now = ns['NOW']
# Synthetic display data only. The gate values below are not production writes.
ns['STUB'] = ns['STUB'].replace("['createdAt','updatedAt'].includes(k)",
    "['createdAt','updatedAt','startsAt','startedAt','at'].includes(k)").replace(
    'toDate:()=>new Date(v),isEqual:', 'toDate:()=>new Date(v),toMillis:()=>v,isEqual:')
# Distinguish raw collection listeners from document listeners. The old
# care fixture used string refs exclusively; shared reading listens directly
# to its collections, not just query wrappers.
ns['STUB']=ns['STUB'].replace('export const collection = doc;', "export const collection = (...args)=>{const path=doc(...args);return {path,conditions:[],toString:()=>path}};").replace('({path, conditions});','({path:typeof path==="string"?path:path.path, conditions});')
docs['wcBuddyNewsConfig/availability']={'enabled':True,'startsAt':now-1000}
docs['wcBookCatalogConfig/availability']={'enabled':True,'covers':True}
docs['wcWardrobeSettings/cutover']={'enabled':True,'purchases':False,'enroll':False}
root=ns['GROUP_REF']
docs[root+'/readingState/current']={'revision':1,'wheel':['fiction','another'],'current':'fiction','winner':''}
docs[root+'/readingBooks/fiction']={'title':'Fixture book','author':'Synthetic author','pages':150,'revision':1,'rewardEligible':True,'startedAt':now-3600000}
docs[root+'/readingBooks/another']={'title':'Second fixture','author':'Synthetic author','pages':200,'revision':0}
docs[root+'/readingProgress/fiction_host']={'book':'fiction','uid':'host','mode':'pages','value':18,'peak':18000,'revision':1,'startedAt':now-3000000}
docs[root+'/readingProgress/fiction_reader']={'book':'fiction','uid':'reader','mode':'pages','value':20,'peak':20000,'revision':1,'startedAt':now-3000000}
snapshot=docs['users/host/adventures/main']['snapshot']
reg=json.loads(snapshot[ns['REG']])
solo=next(a for a in reg if a['mode']=='solo')
state=json.loads(solo['data'][ns['KEY']])
state['history']=[{'title':'Headlights','author':'Synthetic writer','date':'12/01/2026','wc179Id':'history-1','pages':276,'page':113}]
solo['data'][ns['KEY']]=json.dumps(state)
snapshot[ns['REG']]=json.dumps(reg)
docs['users/host/profilePreferences/currentReading']={'books':[{'title':'Headlights','author':'Synthetic writer'}],'revision':0,'shared':False}
docs['users/host/profilePreferences/upNext']={'books':[{'title':'Headlights','author':'Synthetic writer'}],'revision':0,'shared':False}
docs.update(kit['initial'])
seed=deepcopy(docs)
previews=Path(sys.argv[1]).resolve()
previews.mkdir(parents=True,exist_ok=True)
expected={'default':('rgb(51, 45, 49)','rgb(83, 65, 59)'),
          'selected':('rgb(57, 48, 47)','rgb(139, 110, 72)'),
          'disabled':('rgb(40, 34, 39)','rgb(83, 65, 59)'),
          'danger':('rgb(81, 52, 47)','rgb(179, 116, 112)')}
results=[]
failures=[]
def style(locator,name,role='default'):
    expect(locator).to_be_visible(timeout=14000)
    observed=locator.evaluate("""e=>{
      const s=getComputedStyle(e),r=e.getBoundingClientRect();
      return {bg:s.backgroundColor,img:s.backgroundImage,border:s.borderTopColor,
       radius:s.borderTopLeftRadius,font:s.fontFamily,weight:s.fontWeight,shadow:s.boxShadow,
       w:r.width,h:r.height,scroll:e.scrollWidth,client:e.clientWidth,
       disabled:e.disabled,pressed:e.getAttribute('aria-pressed'),
       focus:s.outlineColor+'/'+s.outlineStyle+'/'+s.outlineWidth};
    }""")
    if observed['disabled'] and role not in ('disabled','danger'):role='disabled'
    actual=(observed['bg'],observed['border'])
    if actual!=expected[role]: failures.append((name,role,observed)); print('STYLE MISMATCH',name,role,actual,flush=True)
    if observed['img']!='none' or observed['shadow']!='none': failures.append((name,'shadow',observed))
    if observed['weight']!='600' or 'system-ui' not in observed['font']: failures.append((name,'font',observed))
    if observed['radius']!='9px': failures.append((name,'radius',observed))
    if observed['h']<32 or observed['w']<25: failures.append((name,'size',observed))
    if observed['scroll']>observed['client']+2: failures.append((name,'clipped',observed))
    results.append({'control':name,'width':locator.page.viewport_size['width'],'role':role,**observed})
    return observed

def overflow(locator,name):
    expect(locator).to_be_visible()
    locator.page.mouse.move(0,0)
    st=locator.evaluate("""e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {bg:s.backgroundColor,shadow:s.boxShadow,border:s.borderTopWidth,ink:s.color,text:e.textContent.trim(),w:r.width,h:r.height}}""")
    assert st['bg']=='rgba(0, 0, 0, 0)' and st['shadow']=='none' and st['border']=='0px' and st['ink']=='rgb(233, 200, 143)' and st['text']=='⋯' and min(st['w'],st['h'])>=44,(name,st)
    results.append({'control':name,'width':locator.page.viewport_size['width'],'role':'overflow',**st})
def sample(page,selector,name,role='default'):
    return style(page.locator(selector).filter(visible=True).first,name,role)

def screenshot(page,width,name,selector=None):
    # Captures actual app, not a stand-in. Keep the human review compact.
    if width not in (1280,390):return
    path=previews/f'{name}-{width}.png'
    if selector:
        loc=page.locator(selector).filter(visible=True).first
        loc.screenshot(path=path,animations='disabled',timeout=12000)
    else:page.screenshot(path=path,animations='disabled')
def click(page,selector):
    page.locator(selector).filter(visible=True).first.click(timeout=14000)
def close_social(page):
    if page.locator('#wcSocialClose').is_visible():click(page,'#wcSocialClose')
def menu(page):
    if page.locator('#gameShell').is_visible():click(page,'#returnMenu')
    expect(page.locator('#showExisting')).to_be_visible(timeout=14000)
def tab(page,name):
    click(page,f'#gameShell [data-tab="{name}"]')
    expect(page.locator(f'#gameShell [data-panel="{name}"]')).to_be_visible()
def width_ok(page):
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),page.viewport_size

def profile(page,width):
    click(page,'#wcMusicToggle');sample(page,'#wcSettingsProfile','Settings: View Profile')
    sample(page,'#wc206SettingsTab','Settings selected','selected')
    click(page,'#wc206AudioTab');sample(page,'#wc206AudioTab','Audio selected','selected')
    sample(page,'#wc206SettingsTab','Settings unselected')
    screenshot(page,width,'settings','#wcSettingsOverlay .wc-settings-panel')
    click(page,'#wc206SettingsTab');click(page,'#wcSettingsProfile')
    expect(page.locator('#wcProfileOverlay')).to_be_visible()
    sample(page,'#galleryEdit','Edit profile')
    click(page,'#galleryEdit')
    sample(page,'#galleryAvatar','Change picture')
    screenshot(page,width,'profile')
    opener=page.locator('#wcReaderAchievementsOpen')
    expect(opener).to_be_enabled(timeout=15000)
    style(opener,'View achievements');opener.click()
    d=page.locator('#wcReaderAchievementsDialog')
    expect(d).to_be_visible();style(d.locator('form button'),'Achievements close')
    page.keyboard.press('Escape');expect(d).to_be_hidden()
    row=page.locator('#wcReaderBooks li',has_text='Headlights')
    expect(row).to_have_count(1,timeout=12000)
    overflow(row.get_by_role('button',name='Cover options for Headlights'),'Cover dots')
    row.get_by_role('button',name='Cover options for Headlights').click()
    pop=row.locator('.wc-cover-popup')
    style(pop.get_by_role('button',name='Find cover'),'Find cover')
    style(pop.get_by_role('button',name='Use default cover'),'Default cover disabled','disabled')
    pop.get_by_role('button',name='Find cover').click()
    picker=page.get_by_role('dialog',name='Find a book cover')
    expect(picker).to_be_visible()
    style(picker.get_by_role('button',name='Search Open Library'),'Search catalog','selected')
    page.keyboard.press('Escape');expect(picker).to_be_hidden()
    # This surface uses its own browser context; no navigation needed.
    width_ok(page)

def messages(page,width):
    click(page,'#wcGameInbox')
    expect(page.locator('#wcMessageInbox')).to_be_visible(timeout=14000)
    click(page,'#wcSocialNav [data-wc-view="groupchats"]')
    reference=page.locator('#wcSocialNav [data-wc-view="chats"]')
    style(reference,'Messages General reference')
    sample(page,'#wcSocialNav [data-wc-view="groupchats"]','Messages Groups selected','selected')
    sample(page,'#wcSocialNav [data-wc-view="requests"]','Messages Requests')
    page.keyboard.press("Tab")
    reference.focus()
    outline=reference.evaluate('e=>{const s=getComputedStyle(e);return [s.outlineStyle,s.outlineWidth,s.outlineColor]}')
    assert outline==['solid','2px','rgb(215, 181, 121)'],outline
    if width==1280:
        reference.hover()
        assert reference.evaluate('e=>getComputedStyle(e).borderTopColor')=='rgb(139, 110, 72)'
    page.mouse.move(0,0)
    screenshot(page,width,'messages','#wcSocialWindow')
    close_social(page)

def circle_collections(page,width):
    click(page,'#showJoin')
    categories=page.locator('#wcCollectionsCategories button')
    expect(categories.first).to_be_visible()
    selected=page.locator('#wcCollectionsCategories button[aria-pressed="true"]')
    style(selected,'Collections selected','selected')
    other=categories.filter(has_not=page.locator('[aria-pressed=true]'))
    inactive=page.locator('#wcCollectionsCategories button:not([aria-pressed=true])').first
    style(inactive,'Collections category')
    inactive.click()
    style(page.locator('#wcCollectionsCategories button[aria-pressed="true"]'),'Collections changed selection','selected')
    screenshot(page,width,'collections','#wcCollections')
    click(page,'#wcCollectionsBack')
    click(page,'#wcReadingCircleOpen')
    sample(page,'#sendPost','Reading Circle publish','selected')
    click(page,'#loadPosts')
    expect(page.locator('#postRows article').first).to_be_visible(timeout=14000)
    owner=page.locator('#postRows article',has_text='Own post')
    overflow(owner.get_by_role('button',name='Post options'),'Circle post dots')
    owner.get_by_role('button',name='Post options').click()
    style(owner.get_by_role('button',name='Edit post'),'Post options Edit')
    style(owner.get_by_role('button',name='Delete post'),'Post options Delete','danger')
    owner.get_by_role('button',name='Post options').click()
    owner.get_by_role('button',name='Likes & comments').click()
    style(owner.get_by_role('button',name='Post comment'),'Post comment','selected')
    assert owner.get_by_role('button',name='Like',exact=True).evaluate('e=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)'
    click(page,'#wcReadingCircleBack')
    width_ok(page)

def mini(page,width):
    click(page,'#wcMiniGamesOpen')
    sample(page,'#wcLibraryDashOpen','Mini-games Dash')
    sample(page,'#wcShelfFitOpen','Mini-games Shelf')
    screenshot(page,width,'mini-games')
    click(page,'#wcLibraryDashOpen')
    sample(page,'#wcDashPlay','Dash Play')
    click(page,'#wcDashPlay')
    expect(page.locator('[data-dash-action="jump"]')).to_be_visible(timeout=20000)
    sample(page,'[data-dash-action="jump"]','Dash Jump')
    screenshot(page,width,'dash')
    click(page,'#wcMiniGamesBack')
    expect(page.locator('#wcShelfFitOpen')).to_be_visible()
    click(page,'#wcShelfFitOpen')
    sample(page,'#wcShelfPlay','Shelf Fit Play')
    option=page.locator('#wcShelfDifficulty option').first
    assert option.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(33, 28, 32)'
    click(page,'#wcShelfPlay')
    sample(page,'#wcShelfUndo','Shelf Fit Undo disabled','disabled')
    sample(page,'#wcShelfReset','Shelf Fit Reset')
    expect(page.locator('[data-shelf-piece]').first).to_be_visible()
    screenshot(page,width,'shelf')
    click(page,'#wcMiniGamesBack')
    page.keyboard.press('Escape')
    expect(page.locator('#showExisting')).to_be_visible()
    width_ok(page)

def buddy(page,width):
    ns['open_list'](page,'Buddy')
    card=page.locator('#companionList button.wc-save-card').first
    overflow(page.locator('.wc178-more').filter(visible=True).first,'Saved adventure dots')
    card.click()
    sample(page,'#enterCompanion','Saved Enter Buddy','selected')
    if page.locator('#deleteCompanion').is_visible():sample(page,'#deleteCompanion','Saved Leave or Delete','danger')
    screenshot(page,width,'saved')
    click(page,'#enterCompanion')
    expect(page.locator('#gameShell [data-panel=buddyHome]')).to_be_visible(timeout=20000)
    sample(page,'#wc247bReaders','Buddy Home Readers')
    expect(page.locator('#wcBuddyNews')).to_be_visible(timeout=15000)
    refresh=page.get_by_role('button',name='Refresh activity')
    expect(refresh).to_be_enabled(timeout=12000)
    style(refresh,'Buddy Home Refresh activity')
    screenshot(page,width,'buddy-home')
    click(page,'#wc247bReaders')
    members=page.locator('#wcSocialBody').get_by_role('button',name='Members',exact=True)
    style(members,'Readers Members selected','selected')
    style(page.get_by_role('button',name='Remove reader').first,'Remove reader','danger')
    page.get_by_role('button',name='Permissions',exact=True).click()
    style(page.get_by_role('button',name='Permissions',exact=True),'Readers Permissions selected','selected')
    screenshot(page,width,'permissions','#wcSocialWindow')
    close_social(page)
    tab(page,'home')
    sample(page,'#newGroupCreature','New Child')
    sample(page,'#selectGroupCreature','Select Child')
    sample(page,'#companionEditOpen','Customize')
    for sel,label in [('#pet','Pet'),('#play','Play'),('#feed','Feed')]:
        style(page.locator(sel),label)
    sample(page,'#gameShell [data-tab="home"]','Companion tab selected','selected')
    screenshot(page,width,'companion')
    click(page,'#newGroupCreature');sample(page,'#confirmNewCreature','New Child Create','selected')
    sample(page,'#cancelNewCreature','New Child Cancel');click(page,'#cancelNewCreature')
    click(page,'#selectGroupCreature')
    expect(page.locator('#selectCreatureDialog')).to_be_visible()
    sample(page,'#cancelSelectCreature','Select Child Cancel');click(page,'#cancelSelectCreature')
    click(page,'#companionShop')
    expect(page.locator('#wcShopScreen')).to_be_visible(timeout=14000)
    active=page.locator('#wcShopCategories button[aria-pressed=true]').first
    style(active,'Shop category selected','selected')
    sample(page,'#wcShopBack','Shop Back')
    screenshot(page,width,'shop')
    click(page,'#wcShopBack')
    tab(page,'wheel')
    panel=page.locator('#gameShell [data-panel=wheel]')
    spin=panel.get_by_role('button',name=re.compile('^Spin the wheel',re.I)).first
    style(spin,'Buddy wheel spin')
    if page.locator('.wc210-dots').filter(visible=True).count():overflow(page.locator('.wc210-dots').filter(visible=True).first,'Wheel dots')
    screenshot(page,width,'wheel')
    tab(page,'library')
    panel=page.locator('#gameShell [data-panel=library]')
    add=panel.get_by_role('button',name=re.compile(r'Add book',re.I)).first
    style(add,'Buddy Bookshelf Add')
    edit=panel.get_by_role('button',name='Edit reading').first
    style(edit,'Buddy Bookshelf Edit')
    overflow(panel.locator('.wc-overflow-button').filter(visible=True).first,'Bookshelf dots')
    screenshot(page,width,'bookshelf')
    edit.click();d=page.get_by_role('dialog',name='Edit reading')
    expect(d).to_be_visible()
    style(d.get_by_role('button',name='Save reading progress'),'Print edit save')
    page.keyboard.press('Escape');expect(d).to_be_hidden()
    tab(page,'lounge')
    l=page.locator('#readingLounge')
    expect(l).to_be_visible()
    style(l.get_by_role('button',name=re.compile('New thread',re.I)).first,'Lounge New thread')
    style(l.get_by_role('button',name=re.compile('New poll',re.I)).first,'Lounge New poll')
    screenshot(page,width,'lounge')
    width_ok(page);menu(page)

def solo_flow(page):
    ns['loaded_hub'](page,'Solo')
    sample(page,'#pet','Solo Pet')
    tab(page,'wheel');sample(page,'#spinWheel','Solo Spin','disabled' if page.locator('#spinWheel').is_disabled() else 'selected')
    sample(page,'#addBookButton','Solo Wheel Add','selected')
    tab(page,'library');sample(page,'#wcAddActiveRead','Solo Bookshelf Add','selected')
    click(page,'#wc183Edit')
    sample(page,'#saveBook','Solo print Save','selected')
    width_ok(page);menu(page)

with sync_playwright() as pl:
    browser=pl.chromium.launch(executable_path=os.environ.get('CHROMIUM','/tmp/chromium'),
        args=['--no-sandbox','--no-proxy-server','--disable-background-networking'])
    for width in tuple(map(int,os.environ.get('WIDTHS','1280,390,320').split(','))):
        for name,fn in [('messages',messages),('profile',profile),('collections/circle',circle_collections),('mini games',mini),('Buddy',buddy),('Solo',lambda p,w:solo_flow(p))]:
            if os.environ.get('SURFACE') and name not in os.environ['SURFACE'].split(','):continue
            docs.clear();docs.update(deepcopy(seed))
            page,errors=ns['page_for'](browser,width,True)
            page.set_default_timeout(7000)
            try:
                sample(page,'#wcAuthSubmit','Auth Sign in','selected')
                ns['signin'](page,'host')
                print(width,name,flush=True);fn(page,width)
                assert not errors,errors
                print('SURFACE DONE',width,name,flush=True)
            except Exception as e:
                failures.append((width,name,str(e)))
                print('SURFACE FAILED',width,name,str(e)[:500],flush=True)
                screenshot(page,width,'failed-'+name.replace('/','-'))
            finally:
                page.context.close()
    docs.clear();docs.update(deepcopy(seed))
    page,errors=ns['page_for'](browser,390,True)
    page.set_default_timeout(12000)
    try:
        ns['signin'](page,'reader')
        ns['joined_enter'](page)
        sample(page,'#pet','Joined Pet','disabled' if page.locator('#pet').is_disabled() else 'default')
        expect(page.locator('#newGroupCreature')).to_be_hidden()
        tab(page,'buddyHome')
        sample(page,'#wc247bReaders','Joined Readers')
        assert not errors,errors
    except Exception as e:
        failures.append((390,'joined',str(e)))
        print('SURFACE FAILED joined',str(e)[:500],flush=True)
    page.context.close();browser.close()
with (previews/'button-census.json').open('w') as out:json.dump(results,out,indent=2)
with (previews/'button-failures.json').open('w') as out:json.dump(failures,out,indent=2)
print('CHECKED',len(results),'visible controls; failures',len(failures),flush=True)
assert not failures,failures
