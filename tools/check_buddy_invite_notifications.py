"""Exercise rendered 291 notifications with the existing 290 loopback browser kit."""
import os
from pathlib import Path
import re
import sys

if len(sys.argv) != 4:
    raise SystemExit("Usage: python tools/check_buddy_invite_notifications.py 290_BROWSER_RUNNER NODE_MODULES EXACT_RULES")
runner, modules, rules = map(lambda arg: Path(arg).resolve(), sys.argv[1:])
root = Path(__file__).resolve().parents[1]
# Use the 290 kit's HTTP transport, Firebase SDK routing and UI helpers.
prefix, boundary, _ = runner.read_text().partition("with sync_playwright() as p:")
assert boundary, "Use the reviewed 290 browser kit"
original_args = sys.argv
fixture = """
reg = ns["REG"]
reader_saves = json.loads(seed["host"][reg])
reader_saves[0]["group"] = "My Hosted Read"
reader_saves[1]["group"] = "My Solo Read"
seed["reader"] = {**seed["reader"],reg:json.dumps(reader_saves)}
seed_script = root / "tools/seed_invite_notification_emulators.cjs"
"""
assert 'seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")' in prefix
namespace = {"__file__": str(runner)}
try:
    sys.argv = [str(runner), str(root), str(modules), str(rules)]
    configured = prefix.replace('seed_script = Path(__file__).with_name("seed_buddy_membership_emulators.cjs")', fixture)
    exec(compile(configured, str(runner), "exec"), namespace)
finally:
    sys.argv = original_args
expect = namespace["expect"]
sdk = namespace["sdk"]
ids = namespace["ids"]
preview = os.environ.get("WC_INVITE_SCREENSHOTS")


def publish(host, number, mode="send"):
    host.evaluate("""async ({sdk,to,number,mode})=>{
      const f=await import(sdk),{auth,db}=window.wcFirebase;
      const fromId=auth.currentUser.uid, groupId=fromId+'_notice'+number;
      const ref=f.doc(db,'wcBuddyInvites',groupId+'_'+to);
      if(mode==='cancel')return f.updateDoc(ref,{status:'cancelled'});
      return f.setDoc(ref,{groupId,groupName:'Invitation '+number,fromId,toId:to,status:'pending',createdAt:f.serverTimestamp()});
    }""", {"sdk": sdk+"firestore.js", "to": ids["reader"], "number": number, "mode": mode})


def assert_badge(page, selector, count):
    control = page.locator(selector)
    badge = control.locator(".wc291-invite-count")
    expect(control).to_be_visible(timeout=15000)
    expect(control).to_have_accessible_name(re.compile(rf"^{count} unread Buddy Read invitation"))
    expect(badge).to_be_visible()
    expect(badge).to_have_text(str(count))
    assert badge.evaluate("""node=>{
      const {x,y,width,height}=node.getBoundingClientRect();
      const hit=document.elementFromPoint(x+width/2,y+height/2);
      const button=node.closest('button');
      return !!hit&&button.contains(hit)&&Number(getComputedStyle(node).opacity)>0;
    }"""), selector
    if selector == "#wc291InviteDock":
        assert control.evaluate("""node=>['wcGameInbox','wcMusicToggle','wcAdventureSettingsFixed'].every(id=>{
          const neighbor=document.getElementById(id),r=neighbor?.getBoundingClientRect(),b=node.getBoundingClientRect();
          return !r||!r.width||!r.height||r.right<=b.left||r.left>=b.right||r.bottom<=b.top||r.top>=b.bottom;
        })""")
    return control


def open_inbox(control, page):
    control.click(timeout=8000)
    expect(page.locator("#wcSocialOverlay")).to_be_visible()
    expect(page.locator("#wcSocialHeading")).to_have_text("Buddy Read Invites")
    expect(page.locator("#wcSocialClose")).to_be_focused()


def close_inbox(page):
    page.locator("#wcSocialClose").click()
    expect(page.locator("#wcSocialOverlay")).to_be_hidden()


def badge_case(host, page, number, selector, title=None):
    publish(host, number)
    control = assert_badge(page, selector, 1)
    if preview and title:
        page.screenshot(path=str(Path(preview)/(title+".png")), animations="disabled")
    open_inbox(control, page)
    expect(page.locator("#wc291InviteList")).to_contain_text(f"Invitation {number}")
    expect(page.locator("#wc291InviteAnnouncement")).to_be_empty()
    close_inbox(page)
    publish(host, number, "cancel")
    expect(page.locator("#wc291InviteDock")).to_be_hidden()


def open_settings(page):
    gear=page.locator("#wcAdventureSettingsFixed")
    if not gear.is_visible():
        gear=page.locator("#wcMusicToggle")
    gear.click()
    expect(page.locator("#wcSettingsOverlay")).to_be_visible()


def return_menu(page):
    page.locator("#returnMenu").click()
    expect(page.locator("#showExisting")).to_be_visible()


def enter(page, name, mode):
    namespace["ns"]["open_list"](page, mode)
    page.locator("#companionList .wc-save-card").filter(has_text=name).click()
    if name == "Already Shared":
        page.locator(".wc247g-joined-preview button").filter(has_text="Enter").click()
        expect(page.locator("body[data-wc-joined-hub]")).to_have_count(1)
    else:
        page.locator("#enterCompanion").click()
    expect(page.locator("#gameShell")).to_be_visible()


with namespace["sync_playwright"]() as playwright:
    browser=playwright.chromium.launch(executable_path=namespace["ns"]["shutil"].which("chromium"),
                                      args=["--no-proxy-server"])
    page_for=namespace["page_for"]
    account=namespace["account"]
    host=page_for(browser,1280)
    desktop=page_for(browser,1280)
    phone=page_for(browser,390)
    account(host,"host")
    account(desktop,"reader")
    desktop.bring_to_front()
    badge_case(host,desktop,0,"#wc291InviteDock","desktop-menu")
    open_settings(desktop)
    badge_case(host,desktop,0,"#wc291SettingsInvites","desktop-settings")
    expect(desktop.locator("#wcSettingsOverlay")).to_be_visible()
    desktop.locator("#wcSettingsClose").click()
    desktop.context.close()

    account(phone,"reader")
    phone.bring_to_front()
    badge_case(host,phone,0,"#wc291InviteDock","mobile-menu")
    namespace["ns"]["open_list"](phone,"Buddy")
    badge_case(host,phone,0,"#wc291InviteDock")
    phone.locator("#backToAdventures").click()
    phone.locator("#adventuresPanel [data-menu-back]").click()
    open_settings(phone)
    phone.locator("#wc206AudioTab").click()
    badge_case(host,phone,0,"#wc291SettingsInvites","mobile-settings")
    expect(phone.locator("#wcSettingsOverlay")).to_be_visible()
    phone.locator("#wc206SettingsTab").click()
    phone.locator("#wcSettingsProfile").click()
    badge_case(host,phone,0,"#wc247gIncoming","mobile-profile")
    expect(phone.locator("#wcProfileOverlay")).to_be_visible()
    phone.locator("#wcProfileClose").click()
    phone.locator("#wcGameInbox").click()
    badge_case(host,phone,0,"#wc291SocialInvites")

    enter(phone,"My Solo Read","Solo")
    badge_case(host,phone,0,"#wc291InviteDock","mobile-solo")
    phone.locator('[data-tab="library"]').click()
    badge_case(host,phone,0,"#wc291InviteDock")
    return_menu(phone)
    enter(phone,"My Hosted Read","Buddy")
    phone.locator('[data-tab="buddyHome"]').click()
    badge_case(host,phone,0,"#wc291InviteDock")
    phone.locator('[data-tab="wheel"]').click()
    badge_case(host,phone,0,"#wc291InviteDock")
    open_settings(phone)
    badge_case(host,phone,0,"#wc291SettingsInvites")
    expect(phone.locator("#wcSettingsOverlay")).to_be_visible()
    phone.locator("#wcSettingsClose").click()
    return_menu(phone)
    enter(phone,"Already Shared","Buddy")
    phone.locator('[data-tab="home"]').click()
    badge_case(host,phone,0,"#wc291InviteDock","mobile-joined")
    phone.locator('[data-tab="buddyHome"]').click()
    phone.locator("#wc247bReaders").click()
    badge_case(host,phone,0,"#wc291SocialInvites")
    return_menu(phone)

    # Opening a long inbox must not acknowledge cards below its viewport.
    for number in range(1,17):
        publish(host,number)
    open_inbox(assert_badge(phone,"#wc291InviteDock",16),phone)
    first=phone.locator("#wc291InviteList .wc-row").first
    expect(first).to_be_visible()
    phone.wait_for_function("""()=>{
      const stored=JSON.parse(localStorage.getItem('wc290InviteSeen:'+window.wcFirebase.auth.currentUser.uid)||'[]');
      return Array.from(document.querySelectorAll('#wc291InviteList .wc-row')).some(row=>stored.includes(row.dataset.wc291InviteToken));
    }""")
    last=phone.locator("#wc291InviteList .wc-row").last
    assert not last.evaluate("""row=>JSON.parse(localStorage.getItem('wc290InviteSeen:'+window.wcFirebase.auth.currentUser.uid)||'[]').includes(row.dataset.wc291InviteToken)""")
    last.scroll_into_view_if_needed()
    phone.wait_for_function("""()=>{
      const row=document.querySelector('#wc291InviteList .wc-row:last-child');
      const stored=JSON.parse(localStorage.getItem('wc290InviteSeen:'+window.wcFirebase.auth.currentUser.uid)||'[]');
      return row&&stored.includes(row.dataset.wc291InviteToken);
    }""")
    close_inbox(phone)
    for number in range(1,17):
        publish(host,number,"cancel")
    expect(phone.locator("#wc291InviteDock")).to_be_hidden()

    # Arrival while this account is disconnected and while another account is open.
    phone.context.set_offline(True)
    publish(host,19)
    expect(phone.locator("#wc291InviteDock")).to_be_hidden()
    phone.context.set_offline(False)
    assert_badge(phone,"#wc291InviteDock",1)
    phone.evaluate("() => window.wcFirebase.auth.signOut()")
    expect(phone.locator("#wcAccountGate")).to_be_visible()
    expect(phone.locator("#wc291InviteDock")).to_be_hidden()
    account(phone,"outsider")
    expect(phone.locator("#wc291InviteDock")).to_be_hidden()
    phone.evaluate("() => window.wcFirebase.auth.signOut()")
    expect(phone.locator("#wcAccountGate")).to_be_visible()
    account(phone,"reader")
    open_inbox(assert_badge(phone,"#wc291InviteDock",1),phone)
    phone.locator("#wc291InviteList").get_by_role("button",name="Decline",exact=True).click()
    expect(phone.locator("#wc291InviteList")).to_contain_text("No pending")
    close_inbox(phone)
    publish(host,19)
    open_inbox(assert_badge(phone,"#wc291InviteDock",1),phone)
    phone.locator("#wc291InviteList").get_by_role("button",name="Accept",exact=True).click()
    expect(phone.locator("#wc291InviteList")).to_contain_text("No pending")
    close_inbox(phone)
    expect(phone.locator("#wc291InviteDock")).to_be_hidden()
    assert not namespace["page_errors"], namespace["page_errors"]
    assert namespace["seen"]=={"127.0.0.1:9099","127.0.0.1:8787"}
    print("Rendered 291 notifications passed on desktop and mobile, including visible route, scroll acknowledgement, reconnect, reissue and account switch.")
    browser.close()
