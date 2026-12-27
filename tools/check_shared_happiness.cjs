// Historical Deployment 286 regression. Executes the published 286 functions
// with independent host/reader contexts and a mock Firestore, never real accounts or network.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const vm = require('node:vm');
// The current entry uses a separate authoritative care ledger. See
// check_shared_care_browser.py for the equivalent two-role regression on it.
const html = execFileSync('git', ['show', '8bcb95a97cfbc706d359679b1bc579c0de5dcf04:index(1).html'],
  {cwd: path.join(__dirname, '..'), encoding: 'utf8'});
const lines = html.split('\n');
const line = start => {
  const matches = lines.filter(l => l.startsWith(start));
  assert.equal(matches.length, 1, start);
  return matches[0];
};
const block = (start, end) => {
  const from = html.indexOf(start), to = html.indexOf(end, from + start.length);
  assert(from >= 0 && to > from, start);
  return html.slice(from, to);
};
const KEY = 'wheel-child-prototype-v01', REG = 'wheel-child-companions-v01', ACTIVE = 'wheel-child-active-companion-v01';
const NOW = 1800000000000, DAY = 86400000;
class FixedDate extends Date { static now() { return NOW; } }
const original = {happiness:100, happinessUpdated:NOW - 0.7 * DAY, xp:42, rewardCycle:1,
  tokens:7, books:2, otterEvolvedStage:1, happinessEvolutionUnlocked:1, activeCreatureId:'c1',
  care:{pet:NOW - 3000}, careHappiness:{'pet:buddy1':NOW - 3000}, title:'Test book', page:18,
  creatures:[{id:'c1',species:'otter',name:'Ozzy',happiness:100,happinessUpdated:NOW - 0.7 * DAY,books:2,otterEvolvedStage:1},
    {id:'c2',species:'cat',name:'Una',happiness:80}], appearance:{hat:'fixture'}};
const sharedPath = 'wcGroups/host_p/companion/current';
const group = {id:'host_p',hostId:'host',memberIds:['host','reader']};
let firestore = {species:'otter',name:'Ozzy',stage:1,xp:42,level:2,happiness:100};
const listeners = new Set(), writes = [];
let rejectNext = false;
function element(tag = 'div') {
  return {tag, children:[], dataset:{}, style:{}, textContent:'', isConnected:true,
    append(...children){this.children.push(...children)}, replaceChildren(...children){this.children=children},
    cloneNode(){return element(tag)}, setAttribute(){}, addEventListener(){},
    querySelector(){return element()}, querySelectorAll(){return []}};
}
function fixture(uid, mode = 'buddy', withActive = true, state = original) {
  const profile = {id:'p', mode, species:'otter', name:'Ozzy', group:'Test group',data:{[KEY]:JSON.stringify(state)}};
  if (mode === 'joined') profile.sharedGroupId = group.id;
  const entries = withActive ? {[REG]:JSON.stringify([profile]),[ACTIVE]:'p',[KEY]:JSON.stringify(state)} : {[REG]:'[]'};
  const storage = new Map(Object.entries(entries)), els = new Map(), panels = new Map();
  const $ = id => {if (!els.has(id)) els.set(id, element()); return els.get(id)};
  const shell = $('gameShell');
  shell.querySelector = selector => {if(!panels.has(selector)) panels.set(selector,element());return panels.get(selector)};
  const doc = (_db,...parts) => parts.join('/');
  const env = {KEY,REG,ACTIVE,DATA:[KEY],Date:FixedDate,structuredClone,console:{warn(){},error(...args){console.error(...args)}},
    profiles:withActive?[profile]:[],active:withActive?'p':null,s:structuredClone(state),
    read:(k,f)=>JSON.parse(storage.get(k)??'null')??f,localStorage:{getItem:k=>storage.get(k)??null,
      setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
    sessionStorage:{getItem:()=> '1',setItem(){}},document:{body:{dataset:{},inert:false},
      documentElement:{classList:{remove(){}}},createElement:element,getElementById:$,addEventListener(){}},
    $,window:{scrollTo(){},dispatchEvent(){},wc247gSharedArt:()=>element()}, CustomEvent:class{},
    user:{uid},auth:{currentUser:{uid}},ready:false,mode:'signin',timer:null,lastSerialized:'',
    gate:element(),status:element(),me:{uid},groups:[group],db:{},doc, serverTimestamp:()=>NOW,
    setInterval:()=>1,clearInterval(){},claimUsername:async()=>{},location:{reload(){throw Error('unexpected reload')}},
    getDoc:async ref=>({exists:()=>true,data:()=>ref===`users/${uid}`?{username:uid}:{snapshot:entries}}),
    setDoc:async (ref,data)=>{if(rejectNext){rejectNext=false;throw Error('offline')}
      writes.push({uid,ref,data:structuredClone(data)});if(ref===sharedPath){firestore=structuredClone(data);for(const fn of listeners)fn(firestore)}},
    onSnapshot:(ref,callback)=>{assert.equal(ref,sharedPath);const fn=data=>callback({exists:()=>true,data:()=>data});listeners.add(fn);fn(firestore);return()=>listeners.delete(fn)},
    wc197CloudStatus(){},flush(){}};
  vm.createContext(env);
  const run = code=>vm.runInContext(code,env);
  const persistLine = lines.find(l=>l.includes('const persist=()=>'));
  run(persistLine.slice(persistLine.indexOf('const persist='),persistLine.indexOf('const say=')));
  run([line('const wc196Defaults='),line('window.wc196Capture='),line('window.wc196Load='),line('function isSoloAdventure('),line('window.wc286HostedProfile='),line('window.wc247gCompanionSnapshot='),line('window.wc247bActiveBuddy='),line('function updateHappiness('),
    block('function wcRenderCompanionMeters(', 'function render(){wc185Readers'),
    line('const localSnapshot='),line('let wc286HostedHydrated='),line('window.wc286CompanionAccountReady='),line('function restore('),line('const emptySnapshot='),line('function begin(){'),
    line('let wc197Write='),line('async function wc197Drain(){'),block('async function setupAccount(u){','\ntry{await getRedirectResult(auth)}'),
    block('function wc247gGroupId(', 'function wc247cGroup()')].join('\n'));
  env.window.wc247gEnterHub = null;
  run(block('<script id="wc247g-unified-hub-script">','</script>').replace('<script id="wc247g-unified-hub-script">',''));
  const hostText=()=> $('happyText').textContent;
  const getState=()=>JSON.parse(storage.get(KEY));
  return {env,run,storage,entries,els,$,panels,hostText,getState};
}
(async()=>{
  const host=fixture('host'), reader=fixture('reader','buddy',false);
  host.run('updateHappiness();persist();wcRefreshPersonalCompanionState();wcRenderCompanionMeters({xp:s.xp,target:125,nextTokens:1,happiness:s.happiness,tokens:s.tokens});');
  assert.equal(host.hostText(),'93%');
  assert.equal(host.getState().happiness,93);
  reader.run('window.wc247gEnterHub(groups[0], {species:"otter",name:"Ozzy",stage:1,xp:42,level:2,happiness:100})');
  const box=reader.panels.get('[data-panel="home"]').children[0];
  const meter = name => box.children.find(e=>e.children[0]?.textContent===name).children[1].textContent;
  assert.equal(meter('Happiness'),'100%');
  await host.run('wcPublishActiveCompanion()');assert.equal(writes.length,0,'Do not publish before hydration');
  await host.run('setupAccount(user)');
  const reconciled=host.getState();
  assert.equal(host.hostText(),'93%');assert.equal(reconciled.happiness,93);
  const expected=structuredClone(original);expected.happiness=93;expected.happinessUpdated=NOW;expected.creatures[0].happiness=93;expected.creatures[0].happinessUpdated=NOW;
  assert.deepEqual(reconciled,expected,'Only active happiness and timestamp may change');
  await host.run('wc197Drain()');
  assert.equal(writes.length,1);assert.equal(writes[0].ref,'users/host/adventures/main');
  assert.deepEqual(JSON.parse(writes[0].data.snapshot[KEY]),expected);
  rejectNext=true;await host.run('wcPublishActiveCompanion()');assert.equal(meter('Happiness'),'100%');
  await host.run('wcPublishActiveCompanion()');
  assert.equal(writes.length,2);assert.equal(writes[1].ref,sharedPath);
  assert.equal(meter('Happiness'),'93%');assert.equal(meter('Reward XP'),'42 / 125 XP');
  assert.equal(host.$('xpText').textContent,'42 / 125 XP · Next: 1 tokens');
  await host.run('wcPublishActiveCompanion()');await host.run('wc197Drain()');
  assert.equal(writes.length,2,'Unchanged snapshots do not add writes');
  // Another pass over the already reconciled data should not apply the original elapsed decay again.
  assert.equal(host.run('window.wc286ReconcileHostedHappiness()'),true);assert.equal(host.getState().happiness,93);
  host.run('const switched=JSON.parse(localStorage.getItem(KEY));window.wc196Load(switched,switched.creatures[0]);s.happiness=switched.happiness;s.happinessUpdated=switched.happinessUpdated;updateHappiness()');
  assert.equal(host.env.s.happiness,93,'Switching back to the active creature must not decay the same elapsed time again');
  await reader.run('wcPublishActiveCompanion()');assert.equal(writes.length,2,'Joined reader cannot publish');
  const solo=fixture('host','solo');await solo.run('setupAccount(user)');assert.deepEqual(solo.getState(),original);
  await solo.run('wcPublishActiveCompanion()');assert.equal(writes.length,2,'Solo saves are excluded');
  const joined=fixture('reader','joined');await joined.run('setupAccount(user)');assert.deepEqual(joined.getState(),original);
  await joined.run('wcPublishActiveCompanion()');assert.equal(writes.length,2,'Joined profiles are excluded');
  host.env.auth.currentUser={uid:'different'};host.env.s.happiness=90;
  host.storage.set(KEY,JSON.stringify({...expected,happiness:90}));await host.run('wcPublishActiveCompanion()');
  assert.equal(writes.length,2,'Mismatched account cannot publish');
  console.log('PASS: 93%/100% converges automatically; XP, tokens, evolution, books, care, other creature preserved; retry, dedupe, role/account exclusions pass.');
})().catch(error=>{console.error(error);process.exitCode=1});
