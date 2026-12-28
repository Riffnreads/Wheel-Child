// Offline review only. Takes a reconciled, owner-reviewed fixture. Makes no network calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const stableId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/;
const uint = value => Number.isSafeInteger(value) && value >= 0;
function sourceVersions(scope) {
  const id = scope.group || scope.uid;
  const group = 'wcGroups/' + id;
  const fixed = scope.group ? [group, group + '/companionCare/_current']
    : ['users/' + id + '/adventures/main'];
  const byPath = new Map(scope.observed.map(entry => [entry.path,entry]));
  assert.equal(byPath.size,scope.observed.length,'Duplicate source path.');
  for (const creature of scope.creatures || []) {
    if (scope.group) fixed.push(group+'/companionCare/'+creature.id,group+'/readingRewards/'+creature.id);
  }
  if (scope.group && scope.hostSave) {
    assert(stableId.test(scope.hostSave),'Invalid host save UID.');
    fixed.push('users/'+scope.hostSave+'/adventures/main');
  }
  assert.deepEqual([...byPath.keys()].sort(),fixed.sort(),'Expected exactly the scoped documents.');
  return scope.observed.map(({path,updateTime}) => {
    if (updateTime === null) {
      assert(path.includes('/readingRewards/'),'A required source is absent.');
      return {verify:path,currentDocument:{exists:false}};
    }
    assert(typeof updateTime === 'string' && timestamp.test(updateTime) && Number.isFinite(Date.parse(updateTime)),
      'A source needs its exact Firestore updateTime.');
    return {verify:path,currentDocument:{updateTime}};
  });
}

function bookPath(wallet,adventure,title,collection = 'books') {
  assert(typeof title === 'string' && title.length <= 130,'Invalid book title.');
  const key = title.trim().toLowerCase().replace(/\s+/g,' ').replace(/%/g,'%25').replace(/\//g,'%2f');
  assert(key,'A book title is required.');
  return wallet+'/'+collection+'/'+adventure+'~b~'+key;
}

function openingBooks(wallet,scope) {
  assert(scope.booksReviewed === true && Array.isArray(scope.books),'Review all Solo read history before opening.');
  const seen = new Set();
  const current = scope.books.map(data => {
    const path = bookPath(wallet,scope.adventure,data.title);
    assert(!seen.has(path),'Book title repeats. Reconcile active and historical milestone marks.');
    seen.add(path);
    const {title,pages,start,position,peak,marks,started,done} = data;
    assert(Number.isSafeInteger(pages) && pages >= 1 && pages <= 100000,'Invalid historical page count.');
    assert([start,position,peak].every(value=>uint(value) && value <= pages*1000)
      && peak >= position && peak >= start,'Invalid historical progress baseline.');
    assert(Number.isInteger(marks) && marks >= 0 && marks <= 4,'Invalid already-rewarded marks.');
    if(start <= pages*750) assert(marks >= Math.floor(peak/(pages*250)),'Historical marks omit previously crossed milestones.');
    assert(typeof done === 'boolean' && (done ? position === pages*1000 : start < pages*1000),
      'An already completed baseline cannot pay a new completion.');
    assert(typeof started === 'string' && timestamp.test(started) && Number.isFinite(Date.parse(started)),
      'Missing reconciled reading start time.');
    assert(Date.parse(started) <= Date.parse(scope.observed[0].updateTime),'Reading start is newer than its snapshot.');
    // Firestore import must encode started as timestampValue, never an untyped JSON string.
    return {path,data:{title,pages,start,position,peak,marks,started,done,revision:0,creature:''},
      timestampFields:['started']};
  });
  const retired = scope.retiredBooks ?? [];
  assert(Array.isArray(retired),'Review retired Solo title checkpoints.');
  const kept = retired.map(({title,marks}) => {
    const active = bookPath(wallet,scope.adventure,title);
    assert(!seen.has(active),'Reconcile duplicate active and retired title marks first.');
    seen.add(active);
    assert(Number.isInteger(marks) && marks >= 1 && marks <= 4,'Invalid retired milestone marks.');
    return {path:bookPath(wallet,scope.adventure,title,'retiredBooks'),data:{marks}};
  });
  return [...current,...kept];
}

function creatureCheckpoints(wallet,scope,group) {
  const {creatures,adventure}=scope;
  assert(Array.isArray(creatures) && creatures.length && new Set(creatures.map(source=>source.id)).size===creatures.length,
    'Source creatures must have distinct, stable IDs within the adventure.');
  return creatures.map(source=>{
    assert(stableId.test(source.id) && source.id !== '_current' && uint(source.xp),'Invalid creature checkpoint.');
    const data={xp:source.xp};
    if (source.species) {
      assert(['cat','otter','wolf','griffin','dragon','phoenix','leviathan','behemoth'].includes(source.species),
        'Invalid reviewed companion species.');
      data.species=source.species;
    }
    if (group) {
      assert(uint(source.careAt) && uint(source.readAt),'Missing shared authoritative cursors.');
      Object.assign(data,{xpAt:source.xp,careAt:source.careAt,readAt:source.readAt});
    } else {
      assert(['pet','play','feed'].every(key=>uint(source.care?.[key])),'Missing Solo care timestamps.');
      Object.assign(data,{care:source.care,action:'',book:''});
    }
    return {path:wallet+'/sources/'+(group?'':adventure+'~')+source.id,data};
  });
}

function plan(scopes) {
  const seen = new Set();
  return scopes.map(scope => {
    assert(scope.approved === true && !scope.unresolved,'Scope requires reconciliation and explicit approval.');
    assert(uint(scope.opening),'Opening must be a safe nonnegative integer.');
    const group = scope.group || '', uid = scope.uid || '';
    assert(Boolean(group) !== Boolean(uid) && stableId.test(group||uid),'Use exactly one account or group.');
    const id = group ? 'g~'+group : 's~'+uid;
    assert(!seen.has(id),'Scope repeats in the cutover.');
    seen.add(id);
    const wallet = 'wcWardrobeWallets/'+id;
    const creates = [{path:wallet,data:{group,uid,opening:scope.opening,earned:0,spent:0,revision:0,source:'',product:'',
      provenance:'grandfathered',stage:'closed'}}];
    const conditions=sourceVersions(scope);
    if (group) {
      creates.push(...creatureCheckpoints(wallet,scope,true));
    } else {
      assert(Array.isArray(scope.adventures) && scope.adventures.length && scope.adventures.length<=10,
        'Document the reviewed active Solo adventures in this account.');
      const ids=new Set();
      let total=0;
      for(const item of scope.adventures){
        assert(stableId.test(item.adventure)&&!ids.has(item.adventure),'Duplicate or invalid Solo adventure.');
        ids.add(item.adventure);
        assert(uint(item.opening),'Invalid reviewed Solo contribution.');
        total+=item.opening;
        const checkpoints=creatureCheckpoints(wallet,item,false);
        assert(item.creatures.some(source=>source.id===item.activeCreature),'Unknown selected companion.');
        creates.push({path:wallet+'/soloAdventures/'+item.adventure,data:{
          creature:item.activeCreature,stage:'active',provenance:'grandfathered'
        }},...checkpoints,...openingBooks(wallet,{...item,observed:scope.observed}));
      }
      assert(total===scope.opening,'Account opening must be the exact sum of reviewed Solo adventures.');
    }
    assert(creates.length+conditions.length <= 500,'The whole scope must fit in one atomic commit.');
    return {scope:id,opening:scope.opening,conditions,
      creates:creates.map(write => ({...write,currentDocument:{exists:false}}))};
  });
}

// The owner runs this after opening records exist and before enabling enrollment.
// The caller supplies exact wallet and capacity snapshots obtained by scoped reads.
function planCapacity(uid, reviewed, observed) {
  assert(stableId.test(uid) && Array.isArray(reviewed), 'Supply a reviewed account and scopes.');
  const slots = {...observed?.slots};
  const versions = new Set(Object.values(slots));
  const checks = [];
  for (const scope of reviewed) {
    assert(scope.approved === true && scope.owner === uid
      && typeof scope.updateTime === 'string' && timestamp.test(scope.updateTime), 'Capacity scope is unverified.');
    const key = scope.id;
    assert(typeof key === 'string' && (scope.group ? /^g~[A-Za-z0-9_-]+$/.test(key)
      : key.startsWith('s~'+uid+'~') && stableId.test(key.split('~')[2])), 'Invalid capacity scope ID.');
    const path=scope.group?'wcWardrobeWallets/'+key:'wcWardrobeWallets/s~'+uid+'/soloAdventures/'+key.split('~')[2];
    checks.push({verify:path,currentDocument:{updateTime:scope.updateTime}});
    if (versions.has(key)) continue;
    const kind = scope.group ? 'b' : 's';
    const slot = Array.from({length:scope.group?20:10},(_,i)=>kind+i).find(id=>!slots[id]);
    assert(slot, 'This account exceeds the matching active-adventure limit. Resolve it before cutover.');
    slots[slot] = key;
    versions.add(key);
  }
  const update = 'wcWardrobeCapacity/'+uid;
  const updateTime = observed?.updateTime;
  assert(!observed || timestamp.test(updateTime||''), 'Capacity versions must be exact.');
  return {uid,conditions:checks,update,data:{slots,slot:'',wallet:''},
    currentDocument:updateTime?{updateTime}:{exists:false}};
}

module.exports = plan;
module.exports.planCapacity = planCapacity;
if (require.main === module) {
  const input = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const output = Array.isArray(input) ? {dryRun:true,commits:plan(input)}
    : {dryRun:true,capacity:planCapacity(input.uid,input.reviewed,input.observed)};
  process.stdout.write(JSON.stringify(output,null,2)+'\n');
}
