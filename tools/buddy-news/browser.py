"""Verify real Buddy Home and progress UI through loopback Auth and Firestore."""
from pathlib import Path
import hashlib,json,sys
from datetime import datetime,timedelta,timezone
from urllib.request import Request,urlopen

root=Path(__file__).resolve().parents[2]
fixture=root/'tools/check_library_hub_refresh_browser.py'
prefix=fixture.read_text().split("with ns['sync_playwright']() as playwright:")[0]
prefix=prefix.replace('453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90',
                      hashlib.sha256(Path(sys.argv[3]).read_bytes()).hexdigest())
review={'__file__':str(fixture)}
exec(compile(prefix,str(fixture),'exec'),review)
ns,kit,fixtures,expect,preview=(review[key] for key in ('ns','kit','fixture','expect','preview'))
fixtures['open_list']=ns['open_list']
host,guest=(ns['ids'][key] for key in ('host','reader'))
group=ns['group']
base='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
headers={'Authorization':'Bearer owner','Content-Type':'application/json'}

def put(path,fields):
    req=Request(base+path,data=json.dumps({'fields':fields}).encode(),method='PATCH',headers=headers)
    with urlopen(req,timeout=5) as response:
        assert response.status==200
def text(value): return {'stringValue':value}
def number(value): return {'integerValue':str(value)}
def past(hours): return {'timestampValue':(datetime.now(timezone.utc)-timedelta(hours=hours)).isoformat().replace('+00:00','Z')}

gate='wcBuddyNewsConfig/availability'
root_group='wcGroups/'+group
book='fixture-volume'
put('wcPublicProfiles/'+guest,{'username':text('Jules')})
put(root_group+'/companionCare/_current',{'careId':text('cat'),'species':text('cat'),'name':text('Fixture'),'stage':number(0),'xp':number(97),'tokens':number(0),'careXP':number(0),'level':number(1),'happiness':number(80)})
put(root_group+'/readingBooks/'+book,{'title':text('Fixture Volume'),'author':text('Fixture Author'),
    'pages':number(200),'startedAt':past(4),'archivedAt':{'nullValue':None},'rewardEligible':{'booleanValue':True}})
put(root_group+'/readingState/current',{'current':text(book),'revision':number(1),'winner':text(''),
    'wheel':{'arrayValue':{'values':[]}}})
put(root_group+'/readingProgress/'+book+'_'+host,{'uid':text(host),'book':text(book),
    'mode':text('pages'),'value':number(0),'peak':number(0),'start':number(0),'revision':number(0),
    'startedAt':past(4),'completedAt':{'nullValue':None}})

put(root_group+'/readingProgress/'+book+'_'+guest,{'uid':text(guest),'book':text(book),
    'mode':text('pages'),'value':number(0),'peak':number(0),'start':number(0),'revision':number(0),
    'startedAt':past(4),'completedAt':{'nullValue':None}})

def news(page):
    page.locator('#gameShell [data-tab="buddyHome"]').click()
    return page.locator('#wcBuddyNews')

with ns['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path='/tmp/chromium',args=['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1','--disable-background-networking'])
    dark=ns['page_for'](browser,1280)
    kit['account'](dark,'host')
    review['open_buddy'](dark)
    expect(news(dark)).to_be_hidden()
    expect(dark.locator('#wcBuddyNewsComingSoon')).to_be_visible()
    dark.context.close()

    put(gate,{'enabled':{'booleanValue':True},'startsAt':past(0.25)})
    desktop,phone=ns['page_for'](browser,1280),ns['page_for'](browser,390)
    kit['account'](desktop,'host')
    review['open_buddy'](desktop)
    kit['account'](phone,'reader')
    review['open_buddy'](phone)
    author,reader=news(desktop),news(phone)
    for panel in (author,reader):
        expect(panel).to_be_visible()
        expect(panel.get_by_text('No recent Buddy Read activity.')).to_be_visible()
    def save(page,total):
        page.locator('#gameShell [data-tab="library"]').click()
        page.get_by_role('button',name='Edit reading').click()
        editing=page.get_by_role('dialog',name='Edit reading')
        editing.get_by_label('Pages read',exact=True).fill(str(total))
        editing.get_by_role('button',name='Save reading progress').click()
        expect(editing).to_be_hidden()
    save(phone,60)
    reader=news(phone)
    expect(reader.get_by_text('You reached 25% in “Fixture Volume”. +25 shared XP.',exact=True)).to_be_visible()
    author.get_by_role('button',name='Refresh activity').click()
    expect(author.locator('li')).to_have_count(1)
    save(desktop,51)
    author=news(desktop)
    expect(author.locator('li')).to_have_count(2)
    phone.locator('#gameShell [data-tab="library"]').click()
    phone.get_by_role('button',name='Check milestones').click()
    check=phone.locator('[data-panel=library] [role=status]').filter(has_text='Crossed').first
    expect(check.get_by_text('You · Crossed 25% after starting.',exact=True)).to_be_visible()
    expect(check.locator('p')).to_have_count(2)
    check.screenshot(path=str(preview/'checkpoint.png'))
    reader=news(phone)
    expect(reader.locator('li')).to_have_count(2)
    assert reader.inner_text().count('+25 shared XP')==2
    for width in (320,375,414,390):
        phone.set_viewport_size({'width':width,'height':820})
        assert reader.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    reader.locator('..').screenshot(path=str(preview/'buddy-news-mobile.png'))
    author.locator('..').screenshot(path=str(preview/'buddy-news-desktop.png'))
    phone.evaluate("window.dispatchEvent(new Event('offline'))")
    expect(reader).to_be_hidden()
    phone.evaluate("window.dispatchEvent(new Event('online'))")
    expect(reader.locator('li')).to_have_count(2)
    remove=desktop.evaluate("""async ({sdk,group,host})=>{
      const f=await import(sdk),{db}=window.wcFirebase;
      await f.updateDoc(f.doc(db,'wcGroups',group),{memberIds:[host],roles:{},adminPermissions:{}});
    }""",{'sdk':ns['sdk']+'firestore.js','group':group,'host':host})
    expect(reader).to_be_hidden()
    expect(reader.locator('li')).to_have_count(0)
    assert not ns['page_errors'],ns['page_errors']
    browser.close()
print('PASS: absent gate withheld UI, no legacy backfill, two paced saves (25.5% and 30%) posted one +25 XP entry each, host refresh and joined read agreed, 320/375/390/414/1280 fit, and roster revocation cleared the view.')
