"""Focused actual-app Messages QA. Requires loopback Auth/Firestore demo emulators with deployed rules.
Usage: python tools/check_messages_ui_browser.py SDK_DIRECTORY PREVIEW_DIRECTORY
SDK_DIRECTORY must be Firebase npm package's root (containing firebase-*.js).
"""
import functools, http.server, pathlib, re, sys, threading, shutil, os
from playwright.sync_api import sync_playwright, expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
SDK=pathlib.Path(sys.argv[1]).resolve()
PREVIEW=pathlib.Path(sys.argv[2]).resolve(); PREVIEW.mkdir(exist_ok=True,parents=True)
BASE='https://www.gstatic.com/firebasejs/11.10.0/'
AUTH='http://127.0.0.1:9117'
FS_PORT=8817
PROJECT='demo-wheel-child-messages'
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
URL=f'http://127.0.0.1:{server.server_port}'
entry=(ROOT/'index(1).html').read_text()
# Only intercepted document is altered, all production endpoints proactively excluded.
entry=entry.replace("const app=initializeApp(config),auth=getAuth(app),db=getFirestore(app);",f"""const app=initializeApp({{...config,projectId:'{PROJECT}',authDomain:'localhost',apiKey:'demo-key'}}),auth=getAuth(app),db=getFirestore(app);
connectAuthEmulator(auth,'{AUTH}',{{disableWarnings:true}});connectFirestoreEmulator(db,'127.0.0.1',{FS_PORT});""",1)
entry=entry.replace('import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword','import {connectAuthEmulator,getAuth,onAuthStateChanged,createUserWithEmailAndPassword',1).replace('import {getFirestore,doc,getDoc,getDocFromServer,setDoc,serverTimestamp,runTransaction}','import {connectFirestoreEmulator,getFirestore,doc,getDoc,getDocFromServer,setDoc,serverTimestamp,runTransaction}',1)
assert 'import {connectFirestoreEmulator,' in entry and 'connectFirestoreEmulator(db' in entry and 'connectAuthEmulator(auth' in entry
MOCK="""() => {
 localStorage.setItem('wc236TutorialEnabled','off');
 class FakeSpeech {
   constructor(){ window.speechFixture=this }
   start(){ this.onstart?.() }
   abort(){ this.aborted=true; this.onend?.() }
   stop(){ this.stopped=true; this.onend?.() }
   say(text,final=true){this.onresult?.({results:[Object.assign([{transcript:text}],{isFinal:final})]})}
   deny(){this.onerror?.({error:'not-allowed'});this.onend?.()}
 }
 Object.defineProperty(window,'SpeechRecognition',{value:FakeSpeech,configurable:true});
 Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined,configurable:true});
}"""
NO_MOCK="""() => {localStorage.setItem('wc236TutorialEnabled','off');Object.defineProperty(window,'SpeechRecognition',{value:undefined,configurable:true});Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined,configurable:true});}"""
expect.set_options(timeout=18000)
errors=[]
def page_for(browser,width,supported=True):
    ctx=browser.new_context(viewport={'width':width,'height':900 if width==1280 else 780},permissions=['clipboard-read','clipboard-write'])
    ctx.add_init_script(script=f"({MOCK if supported else NO_MOCK})()")
    def route(r):
        url=r.request.url
        if url.startswith(URL) and ('index%281%29.html' in url or 'index(1).html' in url):
            r.fulfill(status=200,content_type='text/html',body=entry)
        elif url.startswith(BASE):
            file=SDK/url.split('/')[-1]
            if file.is_file(): r.fulfill(status=200,headers={'access-control-allow-origin':'*'},content_type='application/javascript',body=file.read_bytes())
            else: r.abort()
        elif url.startswith((URL,AUTH,f'http://127.0.0.1:{FS_PORT}')):
            r.continue_()
        else: r.abort()
    ctx.route('**/*',route)
    p=ctx.new_page();p.set_default_timeout(20000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(URL+'/index%281%29.html',wait_until='domcontentloaded')
    p.wait_for_function('!!window.wcFirebase?.auth')
    assert p.evaluate('Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)')==supported
    return p

def register(p,name,create=True):
    if create:p.locator('#wcAuthSwitch').click()
    p.locator('#wcAuthEmail').fill(name+'@fixture.test'); p.locator('#wcAuthPassword').fill('sample-password')
    if create:p.locator('#wcAuthConfirm').fill('sample-password')
    p.locator('#wcAuthSubmit').click()
    if create:
        expect(p.locator('#wcChooseUsername')).to_be_visible(timeout=60000)
        p.locator('#wcNewUsername').fill(name);p.locator('#wcSaveUsername').click()
    expect(p.locator('#wcAccountGate')).to_be_hidden(timeout=80000)
    expect(p.locator('#wcSignedInAs')).to_have_text('Signed in as: '+name)
    print('Authenticated',name,flush=True)
    if p.locator('#wc236Otto').is_visible(): p.locator('#wc236Skip').click()

def messages(p):
    if p.locator('#wc236Otto').is_visible(): p.locator('#wc236Skip').click()
    p.locator('#wcGameInbox').click()
    expect(p.locator('#wcMessageInbox')).to_be_visible()

def category(p,cat):
    p.locator(f'#wcSocialNav [data-wc-view="{cat}"]').click()
    expect(p.locator('#wcMessageInbox')).to_be_visible()

def create_chat(p,names,group=None):
    p.locator('#wcSocialNav [data-wc-view=newchat]').click()
    search=p.locator('input[placeholder="Search username"]')
    for name in names:
        search.fill(name);p.get_by_role('button',name='Find Username').click()
        p.locator('.wc-recipient-row').filter(has_text=name).click()
    if group:p.locator('input[placeholder="Group name (optional)"]').fill(group)
    p.get_by_role('button',name='Start Group Chat' if group else 'Start Chat',exact=True).click()
    expect(p.locator('.wc-chathead')).to_be_visible()

def text_input(p):return p.get_by_role('textbox',name='Write a message')
def send(p,text):
    text_input(p).fill(text);p.get_by_role('button',name='Send',exact=True).click()
    expect(p.locator('#wcChatMessages')).to_contain_text(text.strip())
def line(p,text):return p.locator('.wc-chatline').filter(has_text=text).last
def action(p,text,action):
    line(p,text).get_by_role('button',name='Message actions').click()
    p.locator('.wc-action-pop').get_by_role('button',name=action,exact=True).click()
def back(p):p.locator('.wc-message-back').click();expect(p.locator('#wcMessageInbox')).to_be_visible()
def assert_layout(p,width,thread=True):
    modal=p.locator('#wcSocialWindow')
    assert modal.evaluate("e=>{const s=getComputedStyle(e);return ['shell','text','accent'].every((k,i)=>s.getPropertyValue('--message-'+k).trim()===s.getPropertyValue('--wc-ui-'+['surface','text','accent'][i]).trim()&&s.getPropertyValue('--message-'+k).trim())}")
    if width>=840: assert p.locator("#wcSocialNav button:not([aria-pressed=true])").first.evaluate("e=>getComputedStyle(e).backgroundColor==='rgb(51, 45, 49)'")
    box=modal.bounding_box(); assert box['x']>=0 and box['x']+box['width']<=width+1,box
    if thread:
        expect(p.locator('#wcChatMessages')).to_be_visible()
        btn=p.get_by_role('button',name='Send',exact=True).bounding_box()
        assert btn['width']>=44 and btn['height']>=44
        if width>=840: expect(p.locator('#wcMessageInbox')).to_be_visible()
        else: expect(p.locator('#wcMessageInbox')).to_be_hidden()
    assert p.evaluate('document.documentElement.scrollWidth===innerWidth'),width

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('WC_TEST_CHROMIUM') or None,args=['--no-proxy-server','--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessPermissionPrompt,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults'])
    a=page_for(b,1280);register(a,'fixture_alice')
    r=page_for(b,390,False);register(r,'fixture_bob')
    c=page_for(b,375,False);register(c,'fixture_carol')
    messages(a);create_chat(a,['fixture_bob']);print('Direct conversation opened',flush=True)
    expect(a.locator('.wc-message-empty')).to_have_count(0)
    assert_layout(a,1280);send(a,'Hello Bob')
    messages(r);category(r,'requests')
    expect(r.locator('#wcMessageInbox')).to_contain_text('fixture_alice')
    r.locator('.wc231-inbox').first.click()
    expect(r.locator('.wc-request-panel')).to_be_visible()
    r.get_by_role('button',name='Accept',exact=True).click()
    expect(text_input(r)).to_be_visible();expect(r.locator('.wc-dictation-toggle')).to_have_count(0)
    assert_layout(r,390)
    send(r,'Hello Alice');print('Direct request accepted and send/receive passed',flush=True)
    expect(a.locator('#wcChatMessages')).to_contain_text('Hello Alice')
    action(a,'Hello Alice','Reply');expect(a.locator('.wc-replybar')).to_contain_text('Hello Alice')
    send(a,'Quoted reply');expect(r.locator('.wc-quote')).to_contain_text('Hello Alice')
    action(a,'Quoted reply','Edit');expect(a.get_by_role('button',name='Save edited message')).to_be_visible()
    text_input(a).fill('Edited reply');a.get_by_role('button',name='Save edited message').click()
    expect(r.locator('#wcChatMessages')).to_contain_text('Edited reply')
    expect(line(r,'Edited reply')).to_contain_text('Edited')
    action(r,'Edited reply','Copy');expect(r.locator('.wc-action-pop')).to_have_count(0)
    assert r.evaluate('navigator.clipboard.readText()')=='Edited reply'
    action(r,'Edited reply','❤️');expect(line(a,'Edited reply').locator('.wc-reaction-count')).to_contain_text('❤️')
    print('Quote/edit/copy/reaction passed',flush=True);action(r,'Edited reply','Reply');r.locator('.wc-replybar').get_by_role('button',name='×').click();expect(r.locator('.wc-replybar')).to_be_hidden()
    # Dictation: disclosure, no auto-send and existing text still editable.
    text_input(a).fill('Typed draft')
    a.get_by_role('button',name='Dictate message').click()
    expect(a.locator('.wc-dictation-status')).to_contain_text('browser may process')
    a.get_by_role('button',name='Start microphone').click()
    expect(a.locator('.wc-dictation-status')).to_contain_text('Listening')
    a.evaluate("speechFixture.say('spoken addendum');")
    expect(text_input(a)).to_have_value('Typed draft')
    a.get_by_role('button',name='Stop',exact=True).click()
    expect(text_input(a)).to_have_value('Typed draft spoken addendum')
    expect(r.locator('#wcChatMessages')).not_to_contain_text('spoken addendum')
    a.get_by_role('button',name='Dictate message').click();a.evaluate("speechFixture.say('discard me')")
    a.get_by_role('button',name='Cancel',exact=True).click()
    expect(text_input(a)).to_have_value('Typed draft spoken addendum')
    a.get_by_role('button',name='Dictate message').click();a.evaluate("speechFixture.deny()")
    expect(a.locator('.wc-dictation-status')).to_contain_text('denied')
    expect(text_input(a)).to_have_value('Typed draft spoken addendum')
    a.get_by_role('button',name='Dictate message').click();a.evaluate("speechFixture.say('late speech')")
    back(a);assert a.evaluate('speechFixture.aborted')
    a.locator('.wc231-inbox').first.click();expect(text_input(a)).to_have_value('Typed draft spoken addendum')
    text_input(a).fill('Explicit send');a.get_by_role('button',name='Send',exact=True).click();expect(r.locator('#wcChatMessages')).to_contain_text('Explicit send')
    print('Dictation and explicit send passed',flush=True)
    send(a,'A long book recommendation '+('fable '*35))
    a.locator('#wcSocialWindow').screenshot(path=str(PREVIEW/'messages-desktop.png'))
    r.locator('#wcSocialWindow').screenshot(path=str(PREVIEW/'messages-mobile.png'))
    for width in (320,375,414):r.set_viewport_size({'width':width,'height':720});assert_layout(r,width)
    back(r);r.locator('#wcSocialClose').click()
    send(a,'Unread on mobile');expect(r.locator('#wcGameBadge')).to_have_text('1')
    messages(r);expect(r.locator('.wc231-inbox.wc-unread')).to_have_count(1)
    r.locator('.wc231-inbox').first.click();expect(r.locator('#wcGameBadge')).to_have_text('')
    r.get_by_role('button',name='Details',exact=True).click();expect(r.locator('.wc-detail-title')).to_be_visible()
    r.get_by_role('button',name='← Back',exact=True).click();expect(text_input(r)).to_be_visible()
    # Group creation, invitation acceptance and real group messages.
    back(a);create_chat(a,['fixture_bob','fixture_carol'],'Fixture Book Club')
    send(a,'Group reading starts')
    back(r);category(r,'requests');r.locator('.wc231-inbox').filter(has_text='Fixture Book Club').click()
    r.get_by_role('button',name='Accept',exact=True).click();expect(text_input(r)).to_be_visible()
    send(r,'Group response');expect(a.locator('#wcChatMessages')).to_contain_text('Group response')
    for person,owner in [(r,False),(a,True)]:
        person.locator('.wc-chathead .wc231-head .wc-link').click()
        expect(person.locator('.wc-detail-title')).to_contain_text('Fixture Book Club')
        expect(person.get_by_role('button',name='Change Name',exact=True)).to_have_count(int(owner))
        person.get_by_role('button',name='← Back',exact=True).click()
        expect(text_input(person)).to_be_visible()
    messages(c);category(c,'requests');c.locator('.wc231-inbox').filter(has_text='Fixture Book Club').click()
    expect(c.locator('.wc-request-panel')).to_be_visible()
    expect(text_input(c)).not_to_be_visible()
    print('PASS creator vs member controls, pending group invitation, espresso theme tokens',flush=True)
    back(a);category(a,'groupchats');expect(a.locator('#wcMessageInbox')).to_contain_text('Fixture Book Club')
    # Account switch while recording must abort and clear draft.
    a.locator('.wc231-inbox').filter(has_text='Fixture Book Club').click()
    text_input(a).fill('Private draft');a.get_by_role('button',name='Dictate message').click()
    a.get_by_role('button',name='Start microphone').click()
    a.evaluate("speechFixture.say('private speech')")
    a.evaluate(f"""async()=>{{const f=await import('{BASE}firebase-auth.js');await f.signOut(window.wcFirebase.auth)}}""")
    expect(a.locator('#wcAccountGate')).to_be_visible();assert a.evaluate('speechFixture.aborted')
    expect(a.locator('#wcSocialOverlay')).to_be_hidden()
    register(a,'fixture_bob',False);messages(a);category(a,'groupchats')
    a.locator('.wc231-inbox').filter(has_text='Fixture Book Club').click();expect(text_input(a)).to_have_value('')
    print('PASS: actual account auth, direct and group, Requests accept, send receive, quotes, edit, copy, reaction, reply cancel, details, unread, 1280/390/320/375/414, dictation permission/stop/cancel/navigation/denial, unsupported control, account switch',flush=True)
    print('Browser page errors:',errors,flush=True)
    assert not errors,errors
    b.close()
server.shutdown()
