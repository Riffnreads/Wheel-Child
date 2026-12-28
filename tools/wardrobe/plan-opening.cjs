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
  for (const creature of scope.creatures) {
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

function plan(scopes) {
  const seen = new Set();
  return scopes.map(scope => {
    assert(scope.approved === true && !scope.unresolved,'Scope requires reconciliation and explicit approval.');
    assert(uint(scope.opening),'Opening must be a safe nonnegative integer.');
    const group = scope.group || '', uid = scope.uid || '';
    assert(Boolean(group) !== Boolean(uid),'Use exactly one account or group.');
    assert(group ? stableId.test(group) : stableId.test(uid) && stableId.test(scope.adventure), 'Invalid scope.');
    const id = group ? 'g~'+group : 's~'+uid+'~'+scope.adventure;
    assert(!seen.has(id),'Scope repeats in the cutover.');
    seen.add(id);
    assert(scope.creatures.length && new Set(scope.creatures.map(source => source.id)).size === scope.creatures.length,
      'Source creatures must have distinct, stable IDs.');
    const wallet = 'wcWardrobeWallets/'+id;
    const creates = [{path:wallet,data:{group,uid,opening:scope.opening,earned:0,spent:0,revision:0,source:'',product:'',
      provenance:'grandfathered',stage:'closed'}}];
    for (const source of scope.creatures) {
      assert(stableId.test(source.id) && source.id !== '_current' && uint(source.xp),'Invalid creature checkpoint.');
      const data = {xp:source.xp};
      if (group) {
        assert(uint(source.careAt) && uint(source.readAt),'Missing shared authoritative cursors.');
        Object.assign(data,{xpAt:source.xp,careAt:source.careAt,readAt:source.readAt});
      } else {
        assert(['pet','play','feed'].every(key => uint(source.care?.[key])),'Missing Solo care timestamps.');
        Object.assign(data,{care:source.care,action:'',book:''});
      }
      creates.push({path:wallet+'/sources/'+source.id,data});
    }
    return {scope:id,opening:scope.opening,conditions:sourceVersions(scope),
      creates:creates.map(write => ({...write,currentDocument:{exists:false}}))};
  });
}

module.exports = plan;
if (require.main === module) {
  const scopes = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  process.stdout.write(JSON.stringify({dryRun:true,commits:plan(scopes)},null,2)+'\n');
}
