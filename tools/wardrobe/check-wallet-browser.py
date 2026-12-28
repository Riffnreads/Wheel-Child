from pathlib import Path
import sys
import os
from urllib.request import Request, urlopen
import hashlib

if len(sys.argv) != 5:
    raise SystemExit('Usage: check-wallet-browser.py BROWSER_KIT NODE_MODULES PROOF_RULES PREVIEWS')
source=Path(__file__).resolve().parents[1]/'check_library_home_browser.py'
req=Request('http://127.0.0.1:9105/emulator/v1/projects/demo-wheel-child-297/accounts',method='DELETE')
with urlopen(req,timeout=10) as response: assert response.status==200
old='e6dc966cf16dbe5766c5a4ff51a56c503e523a0d1409b64b820f499c9a2074a6'
new=hashlib.sha256(Path(sys.argv[3]).read_bytes()).hexdigest()
code=source.read_text().replace(old,new)
for value in ["runner.read_text()", "(root/'tools/seed_shared_reading_emulators.cjs').read_text()"]:
    assert code.count(value)==1
    code=code.replace(value,value+".replace('8787','8795').replace('9099','9105').replace('demo-wheel-child-287','demo-wheel-child-297')")
extra = """      await Promise.all([
        setDoc(doc(db,'wcFriendEdges',ids.host+'_'+ids.reader),{owner:ids.host,friend:ids.reader}),
        setDoc(doc(db,'wcFriendEdges',ids.reader+'_'+ids.host),{owner:ids.reader,friend:ids.host})
      ]);
      const groupWallet='g~'+id;
      const opening={group:id,uid:'',opening:650,spent:0,earned:0,revision:0,source:'',product:'',stage:'open'};
      await setDoc(doc(db,'wcWardrobeSettings','cutover'),{enabled:true,enroll:true,purchases:true});
      await setDoc(doc(db,'wcWardrobeWallets',groupWallet),opening);
      await setDoc(doc(db,'wcWardrobeWallets',groupWallet,'sources','cat'),{xp:0,xpAt:0,careAt:0,readAt:0});
"""
if os.environ.get("WC_BROWSER_AURAS") == "1":
    extra = extra.replace('opening:650','opening:1000')
needle = "seed=seed.replace("
code = code.replace(needle, "seed=seed.replace("+repr("      const id=ids.host+'_buddy';")+","+repr("      const id=ids.host+'_buddy';\n"+extra)+",1)\n"+needle,1)
scenario = "wallet-browser-scenario.py"
if os.environ.get("WC_BROWSER_LIFECYCLE") == "1":
    scenario = "lifecycle-browser-scenario.py"
if os.environ.get("WC_BROWSER_EMOTES") == "1":
    scenario = "emotes-browser-scenario.py"
if os.environ.get("WC_BROWSER_SHARED_CHAPTER") == "1":
    scenario = "shared-chapter-browser-scenario.py"
if os.environ.get("WC_BROWSER_AURAS") == "1":
    scenario = "auras-browser-scenario.py"
code = code.split("with namespace['sync_playwright']() as playwright:")[0]+Path(__file__).with_name(scenario).read_text()
exec(compile(code,str(source),"exec"),{"__file__":str(source)})
