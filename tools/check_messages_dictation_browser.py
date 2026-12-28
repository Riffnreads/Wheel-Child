"""Local Chromium speech helper smoke with mocked SpeechRecognition; never records audio."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('WC_TEST_CHROMIUM') or None,args=['--no-proxy-server'])
 page=b.new_page()
 page.set_content('<div id="wcSocialOverlay"><form><input maxlength="1000"><button type="submit"></button></form></div>')
 page.add_script_tag(path=str(root/'scripts/messages-ui.js'))
 page.evaluate('''() => {
 class Mock {constructor(){window.fixture=this} start(){this.onstart()} stop(){this.onend()} abort(){this.aborted=true;this.onend()} say(s){this.onresult({results:[Object.assign([{transcript:s}],{isFinal:true})]})}}
 window.SpeechRecognition=Mock;
 const f=document.querySelector('form'),i=f.querySelector('input'),s=f.querySelector('button');i.value='typed';window.submits=0;f.onsubmit=e=>{e.preventDefault();window.submits++};
 WheelChildMessages.sendIcon(s);window.controller=WheelChildMessages.dictation(f,i,s)
 }''')
 page.get_by_role('button',name='Dictate message').click()
 expect(page.locator('.wc-dictation-status')).to_contain_text('browser may process')
 page.get_by_role('button',name='Start microphone').click()
 page.evaluate("fixture.say('dictated')")
 expect(page.locator('input')).to_have_value('typed')
 page.get_by_role('button',name='Stop',exact=True).click()
 expect(page.locator('input')).to_have_value('typed dictated')
 assert page.evaluate('submits')==0
 page.get_by_role('button',name='Dictate message').click();page.evaluate("fixture.say('nope')")
 page.get_by_role('button',name='Cancel').click();expect(page.locator('input')).to_have_value('typed dictated')
 page.get_by_role('button',name='Dictate message').click();page.evaluate("fixture.onerror({error:'not-allowed'});fixture.onend()")
 expect(page.locator('.wc-dictation-status')).to_contain_text('denied')
 expect(page.locator('input')).to_have_value('typed dictated')
 page.get_by_role('button',name='Dictate message').click();page.evaluate("fixture.say('late');document.querySelector('#wcSocialOverlay').hidden=true")
 page.wait_for_function('fixture.aborted')
 expect(page.locator('input')).to_have_value('typed dictated')
 page.set_content('<form><input maxlength="1000"><button type="submit"></button></form>')
 page.evaluate('''() => {window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;const f=document.querySelector('form');window.unsupported=WheelChildMessages.dictation(f,f.querySelector('input'),f.querySelector('button'))===null}''')
 assert page.evaluate('unsupported');expect(page.locator('.wc-dictation-toggle')).to_have_count(0)
 print('PASS: real Chromium helper; consent/disclosure, final text only, editable draft, explicit send, stop, cancel, denial, hidden-overlay abort, unsupported fallback; mocked speech, no recording.')
 b.close()
