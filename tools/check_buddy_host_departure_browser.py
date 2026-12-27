"""Reproduce 292 local-only delete and exercise the host transfer in paired Chromium."""
from pathlib import Path
import sys
import tempfile

if len(sys.argv)!=6:
    raise SystemExit("Usage: python tools/check_buddy_host_departure_browser.py REPO RUNNER NODE_MODULES COMPLETE_RULES baseline|candidate")
root, runner, modules, rules = (Path(arg).resolve() for arg in sys.argv[1:5])
mode = sys.argv[5]
assert mode in ('baseline','candidate')
tool = Path(__file__).resolve().parent
prefix, boundary, _ = runner.read_text().partition('with sync_playwright() as p:')
assert boundary
prefix = prefix
prefix = prefix.replace('3de89d8c0e26d3839ad564510df5b622317783684026e07c2901416a16b31e7d',
                        'e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6' if mode=='baseline' else
                        '2442d0188b2194499da632f6cb0f1cc3fb5c8e4b3cd7ac391f35dcbfe1cc103e')
seed = (tool / 'seed_shared_reading_emulators.cjs').read_text()
if mode=='candidate':
    seed = seed.replace("['host','reader','outsider']", "['host','reader','outsider','pending']")
    key = "      await setDoc(doc(db,'wcGroups',id,'companion','current')"
    seed = seed.replace(key,'''      await updateDoc(doc(db,'wcGroups',id),{memberIds:[ids.host,ids.reader,ids.outsider],
        roles:{[ids.outsider]:'admin'},adminPermissions:{[ids.outsider]:{invite:true}}});
      await setDoc(doc(db,'wcBuddyInvites',id+'_'+ids.outsider),{groupId:id,fromId:ids.host,toId:ids.outsider,status:'accepted'});
      const orphan=ids.host+'_orphan';
      await setDoc(doc(db,'wcGroups',orphan),{name:'Orphaned Buddy Read',hostId:ids.host,
        memberIds:[ids.host,ids.reader,ids.outsider],roles:{[ids.outsider]:'admin'}});
      await setDoc(doc(db,'wcGroups',orphan,'companion','current'),
        {species:'cat',stage:0,name:'Orphan Moon',xp:5,level:1,happiness:95});
      const orphanCare={species:'cat',stage:0,name:'Orphan Moon',xp:5,level:1,happiness:95,careId:'cat',
        careXP:0,tokens:3,evolution:{progress:2,completed:1,eligible:1}};
      await setDoc(doc(db,'wcGroups',orphan,'companionCare','_current'),orphanCare);
      await setDoc(doc(db,'wcGroups',orphan,'companionCare','cat'),
        {earned:0,updated:Date.now(),happiness:95*8640000,xpAt:{},happyAt:{}});
      for(const uid of [ids.reader,ids.outsider])await setDoc(doc(db,'wcBuddyInvites',orphan+'_'+uid),{groupId:orphan,fromId:ids.host,toId:uid,status:'accepted'});
      await setDoc(doc(db,'wcBuddyInvites',id+'_'+ids.pending),{groupId:id,groupName:'Fixture Buddy Read',
        fromId:ids.outsider,toId:ids.pending,status:'pending',createdAt:Timestamp.now()});
      for(const [owner,friend] of [[ids.reader,ids.pending],[ids.pending,ids.reader]])
        await setDoc(doc(db,'wcFriendEdges',owner+'_'+friend),{owner,friend});
      await setDoc(doc(db,'wcGroups',id,'posts','existing'),{text:'Preserve this shared history.',authorId:ids.reader});
'''+key)
scope={'__file__':str(runner)}
sys.argv = [str(runner),str(root),str(modules),str(rules)]
with tempfile.TemporaryDirectory(prefix='wc-host-departure-seed-') as temp:
    seed_path = Path(temp) / 'seed.cjs'
    seed_path.write_text(seed)
    prefix=prefix.replace('seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")',
                          f'seed_script=Path({str(seed_path)!r})')
    exec(compile(prefix,str(runner),'exec'),scope)

expect, fixture, ids, group = (scope[key] for key in ('expect','ns','ids','group'))
expect.set_options(timeout=30000)
title='Fixture Buddy Read'

def sign_in(page, name):
    page.set_default_timeout(30000)
    fixture['signin'](page,name)
    expect(page.locator('#wcSignedInAs')).to_have_text('Signed in as: '+name)

def read(page, path, denied=False):
    value=page.evaluate('''async ({sdk,path})=>{
      const f=await import(sdk), {db}=window.wcFirebase;
      try{return (await f.getDocFromServer(f.doc(db,...path))).data();}
      catch(error){return {error:error.code};}
    }''',{'sdk':scope['sdk']+'firestore.js','path':path})
    if denied: assert value=={'error':'permission-denied'},value
    return value

def leave_sheet(page, successor=''):
    dialog=page.get_by_role('dialog',name='Leave '+title+'?')
    expect(dialog).to_be_visible()
    dialog.get_by_label('Next host').select_option(successor)
    dialog.get_by_role('button',name='Transfer and leave').click()

def manage(page,name):
    page.get_by_role('button',name='Manage '+name,exact=True).click()

def leave_shared(page):
    page.locator('[data-tab="buddyHome"]').click()
    page.locator('#wc247bReaders').click()
    page.get_by_role('button',name='Leave this Buddy Read',exact=True).click()

def left(page):
    expect(page.locator('#gameShell')).to_be_hidden()

with scope['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host=scope['page_for'](browser,1280)
    guest=scope['page_for'](browser,390)
    sign_in(host,'host')
    sign_in(guest,'reader')
    fixture['joined_enter'](guest)
    original=read(guest,['wcGroups',group,'companion','current'])
    fixture['open_list'](host,'Buddy')
    manage(host,title)
    if mode=='baseline':
        host.get_by_role('button',name='Delete Buddy Read',exact=True).click()
        host.get_by_role('button',name='Delete permanently',exact=True).click()
        expect(host.locator('#companionList')).not_to_contain_text(title)
        assert read(guest,['wcGroups',group])['hostId']==ids['host']
        guest.locator('#returnMenu').click()
        fixture['joined_enter'](guest)
        expect(guest.locator('#activeBuddyGroupName')).to_have_text(title)
        assert read(guest,['wcGroups',group,'companion','current'])==original
        print('292 reproduced: host card disappears, unchanged roster permits recipient reopen.',flush=True)
    else:
        host.get_by_role('button',name='Leave Buddy Read',exact=True).click()
        leave_sheet(host)
        expect(host.locator('#companionList')).not_to_contain_text(title)
        read(host,['wcGroups',group],denied=True)
        assert read(guest,['wcGroups',group])['hostId']==ids['outsider']
        assert read(guest,['wcGroups',group,'companion','current'])==original
        assert read(guest,['wcGroups',group,'posts','existing'])['text']=='Preserve this shared history.'
        print('Automatic assignment promoted the accepted admin over the earlier regular member.',flush=True)

        successor=scope['page_for'](browser,1280)
        sign_in(successor,'outsider')
        fixture['joined_enter'](successor)
        successor.locator('#gameShell [data-tab="wheel"]').click()
        expect(successor.get_by_role('button',name='Add +',exact=True)).to_be_visible()
        observer=scope['page_for'](browser,390)
        sign_in(observer,'pending')
        expect(observer.locator('#wc291InviteDock')).to_be_visible()
        leave_shared(successor)
        leave_sheet(successor,ids['reader'])
        left(successor)
        assert read(guest,['wcGroups',group])['hostId']==ids['reader']
        read(successor,['wcGroups',group,'posts','existing'],denied=True)
        print('Inherited host opened the group, managed its Wheel, and transferred it to the explicitly selected reader.',flush=True)

        expect(observer.locator('#wc291InviteDock')).to_be_hidden()
        scope['open_readers'](guest,'Invitations')
        scope['send'](guest,'pending')
        expect(observer.locator('#wc291InviteDock')).to_be_visible()
        guest.locator('#wcSocialClose').click()
        leave_shared(guest)
        guest.get_by_role('button',name='Continue',exact=True).click()
        left(guest)
        expect(observer.locator('#wc291InviteDock')).to_be_hidden()
        read(observer,['wcGroups',group,'companion','current'],denied=True)
        assert read(observer,['wcGroups',group,'lifecycle','closed'])['closedAt']
        print('Last host closed the group, expiring the pending notification and access.',flush=True)

        expect(host.locator('#companionList')).to_contain_text('Orphaned Buddy Read')
        manage(host,'Orphaned Buddy Read')
        host.get_by_role('button',name='Leave this Buddy Read',exact=True).click()
        recovery=host.locator('dialog[open]').filter(has_text='Next host')
        recovery.get_by_label('Next host').select_option(ids['reader'])
        recovery.get_by_role('button',name='Transfer and leave').click()
        expect(host.locator('#companionList')).not_to_contain_text('Orphaned Buddy Read')
        orphan=read(guest,['wcGroups',ids['host']+'_orphan'])
        assert orphan['hostId']==ids['reader'] and ids['host'] not in orphan['memberIds'],orphan
        orphan_path=['wcGroups',ids['host']+'_orphan']
        assert read(guest,[*orphan_path,'companion','current'])['name']=='Orphan Moon'
        before=read(guest,[*orphan_path,'companionCare','_current'])
        fixture['open_list'](guest,'Buddy')
        guest.locator('#companionList .wc-save-card',has_text='Orphaned Buddy Read').click()
        guest.locator('.wc247g-joined-preview').get_by_role('button',name='Enter',exact=False).click()
        fixture['open_companion_tab'](guest)
        expect(guest.locator('#speciesDisplay')).to_have_text('Mystic Cat · Stage 2')
        after=read(guest,[*orphan_path,'companionCare','_current'])
        assert after=={**before,'stage':1},(before,after)
        print('Recovered an orphaned shared group and evolved its inherited companion without changing the care or reward checkpoint.',flush=True)
    assert not scope['page_errors'],scope['page_errors']
    browser.close()
