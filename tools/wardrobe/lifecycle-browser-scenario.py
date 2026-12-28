import json
import urllib.parse
from urllib.request import Request, urlopen

def demo_doc(path):
    uri='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'+urllib.parse.quote(path,safe='/~')
    with urlopen(Request(uri,headers={'Authorization':'Bearer owner'}),timeout=5) as response:
        return json.load(response)['fields']

with namespace['sync_playwright']() as playwright:
    browser=playwright.chromium.launch(executable_path=fixture['shutil'].which('chromium'),args=['--no-proxy-server'])
    host=namespace['page_for'](browser,390)
    account(host,'host')
    host.wait_for_function("window.wcWardrobeStore?.enrollmentEnabled()")
    host.locator('#showStartReading').click()
    host.locator('#startBuddyAdventure').click()
    host.locator('#groupName').fill('Enrollment Club')
    host.locator('#newPetName').fill('First Paw')
    host.locator('#createCompanion').click()
    expect(host.locator('#companionName')).to_have_text('First Paw')
    host.locator('#gameShell [data-tab="home"]').click()
    try:
        host.wait_for_function("window.wcWardrobeVisibleBalance?.()===0",timeout=18000)
    except Exception:
        print('Wallet diagnostics',host.evaluate('''()=>({scope:window.wcWardrobeStore?.currentScope(),
          enrollment:window.wcWardrobeStore?.enrollmentEnabled(),balance:window.wcWardrobeVisibleBalance?.(),
          message:document.getElementById('message').textContent})'''),flush=True)
        raise
    expect(host.locator('#pet')).to_be_enabled()
    host.locator('#pet').click()
    expect(host.locator('#message')).to_contain_text('+5 XP')
    scope=host.evaluate('window.wcWardrobeStore.currentScope()')
    assert demo_doc('wcWardrobeWallets/'+scope['id'])['opening']['integerValue']=='0'
    assert demo_doc('wcGroups/'+scope['group']+'/companionCare/creature-original')['earned']['integerValue']=='5'

    host.locator('#newGroupCreature').click()
    host.locator('#newCreatureSpecies').select_option('wolf')
    host.locator('#newCreatureName').fill('Second Paw')
    host.locator('#confirmNewCreature').click()
    expect(host.locator('#speciesDisplay')).to_contain_text('Wolf Pup')
    expect(host.locator('#feed')).to_be_enabled()
    host.locator('#feed').click()
    expect(host.locator('#message')).to_contain_text('+15 XP')
    second=host.evaluate('window.wcWardrobeStore.currentScope().creature')
    assert second!='creature-original'
    assert demo_doc('wcGroups/'+scope['group']+'/companionCare/'+second)['earned']['integerValue']=='15'
    host.locator('#selectGroupCreature').click()
    host.locator('#creatureChoiceList button',has_text='First Paw').click()
    expect(host.locator('#companionName')).to_have_text('First Paw')
    expect(host.locator('#pet')).to_be_enabled()
    assert demo_doc('wcGroups/'+scope['group']+'/companionCare/creature-original')['earned']['integerValue']=='5'
    expect(host.locator('#wc-care-status-pet')).to_contain_text('XP in')
    print('Phone Buddy creation: zero opening while alone, Pet earned 5, new Wolf earned 15, first companion kept its identity and cooldown.',flush=True)

    reader=namespace['page_for'](browser,1280)
    account(reader,'reader')
    namespace['open_readers'](host,'Invitations')
    namespace['send'](host,'reader')
    reader.locator('#wc291InviteDock').click()
    invitation=reader.locator('#wc291InviteList .wc-row',has_text='Enrollment Club')
    invitation.get_by_role('button',name='Accept',exact=True).click()
    expect(invitation).to_have_count(0)
    reader.locator('#wcSocialClose').click()
    fixture['open_list'](reader,'Buddy')
    card=reader.locator('#companionList .wc-save-card',has_text='Enrollment Club')
    card.click()
    reader.locator('.wc247g-joined-preview .wc-joined-enterCompanion').click()
    reader.locator('#gameShell [data-tab="home"]').click()
    expect(reader.locator('#companionName')).to_have_text('First Paw')
    expect(reader.locator('#tokensText')).to_have_text('0')
    expect(reader.locator('#newGroupCreature')).to_be_hidden()
    host.locator('#wcSocialClose').click()
    host.locator('#gameShell [data-tab="home"]').click()
    reader.locator('#play').click()
    expect(reader.locator('#message')).to_contain_text('+10 XP')
    expect(host.locator('#xpText')).to_contain_text('15')
    assert demo_doc('wcGroups/'+scope['group']+'/companionCare/creature-original')['earned']['integerValue']=='15'
    print('Paired 390/1280 UI: a new host invited a mutual friend, reader accepted, and joined Play extended the first source from 5 to 15 XP. Reader could not create creatures.',flush=True)

    def fixture_history(completed):
        # Provide a synthetic already-earned history. Exercise the real stage projection and switching UI.
        base={'xp':0,'level':1,'tokens':0,'careXP':0,'stage':0,
              'evolution':{'progress':0,'completed':0,'eligible':0}}
        def field(value):
            if isinstance(value,dict): return {'mapValue':{'fields':{key:field(val) for key,val in value.items()}}}
            if isinstance(value,int): return {'integerValue':str(value)}
            return {'stringValue':value}
        data={'baseline':base,'book':'fixture-history','serial':completed,'xp':completed*175,
              'completed':completed,'units':completed*2}
        uri='http://127.0.0.1:8795/v1/projects/demo-wheel-child-297/databases/(default)/documents/'
        uri+='wcGroups/'+urllib.parse.quote(scope['group'])+'/readingRewards/creature-original'
        req=Request(uri,method='PATCH',headers={'Authorization':'Bearer owner','Content-Type':'application/json'},
                    data=json.dumps({'fields':{key:field(value) for key,value in data.items()}}).encode())
        with urlopen(req,timeout=5) as response: assert response.status==200

    fixture_history(2)
    expect(host.locator('#speciesDisplay')).to_have_text('Mystic Cat · Stage 2')
    fixture_history(4)
    expect(host.locator('#speciesDisplay')).to_have_text('Nekomata · Stage 3')
    expect(host.locator('#petPlaceholder img')).to_have_attribute('src', './assets/Creature_models/cat/Nekomata-idle.png')
    host.locator('#selectGroupCreature').click()
    host.locator('#creatureChoiceList button',has_text='Second Paw').click()
    expect(host.locator('#speciesDisplay')).to_have_text('Wolf Pup · Stage 1')
    host.locator('#selectGroupCreature').click()
    host.locator('#creatureChoiceList button',has_text='First Paw').click()
    expect(host.locator('#speciesDisplay')).to_have_text('Nekomata · Stage 3')
    host.screenshot(path=str(preview/'lifecycle-final-form-phone.png'),animations='disabled')
    print('Phone first and final stages: synthetic verified history painted Stage 2 and final Nekomata, retained after switching to the separate Stage 1 Wolf and back.',flush=True)

    host.locator('#returnMenu').click()
    host.locator('#showStartReading').click()
    host.locator('#startSoloAdventure').click()
    host.locator('#newPetName').fill('Offline Paw')
    host.locator('#createCompanion').click()
    expect(host.locator('#companionName')).to_have_text('Offline Paw')
    host.locator('#gameShell [data-tab="home"]').click()
    try:
        host.wait_for_function("window.wcWardrobeVisibleBalance?.()===0",timeout=18000)
    except Exception:
        print('Wallet diagnostics',host.evaluate('''()=>({scope:window.wcWardrobeStore?.currentScope(),
          enrollment:window.wcWardrobeStore?.enrollmentEnabled(),balance:window.wcWardrobeVisibleBalance?.(),
          message:document.getElementById('message').textContent})'''),flush=True)
        raise
    host.context.set_offline(True)
    host.locator('#pet').click()
    expect(host.locator('#message')).to_contain_text('Offline care is saved locally')
    host.locator('#gameShell [data-tab="library"]').click()
    host.locator('#wcAddActiveRead').click()
    host.get_by_role('button',name='Add New Book',exact=True).click()
    host.locator('#title').fill('Offline Opening')
    host.locator('#title').press('Enter')
    expect(host.locator('#wcBookStartDialog')).to_be_visible()
    host.locator('#wcStartTotal').fill('90')
    host.locator('#wcStartPage').fill('0')
    host.locator('#wcStartConfirm').click()
    expect(host.locator('#wcBookStartDialog')).to_be_hidden()
    if host.locator('#page').is_hidden():
        host.locator('#wc183Edit').click()
    host.locator('#page').fill('45')
    host.locator('#saveBook').click()
    expect(host.locator('#percent')).to_have_text('50%')
    expect(host.locator('#readingNotice')).to_contain_text('saved on this device')
    host.context.set_offline(False)
    host.wait_for_function("""() =>
       !window.wcWardrobeStore.hasPending(window.wcWardrobeStore.currentScope(),'Offline Opening')
    """)
    solo=host.evaluate('window.wcWardrobeStore.currentScope()')
    book=demo_doc('wcWardrobeWallets/'+solo['id']+'/books/b~offline opening')
    assert book['start']['integerValue']=='45000'
    assert demo_doc('wcWardrobeWallets/'+solo['id']+'/sources/creature-original')['xp']['integerValue']=='0'
    expect(host.locator('#percent')).to_have_text('50%')
    print('Phone Solo offline: normal care and 50% reading saved locally, reconnect enrolled that page as baseline, protected XP stayed zero.',flush=True)
    assert not namespace['page_errors'],namespace['page_errors']
    browser.close()
