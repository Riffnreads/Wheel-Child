// Generate the complete Shop delegation rules from the verified Deployment 300 rules.
const fs = require('node:fs');
const crypto = require('node:crypto');

let rules = fs.readFileSync(process.argv[2], 'utf8');
const baseline = '8c8f625302a4390135a0cf27f48b7ac8a127f231d75b9b903e7dea94e0c1bedb';
if (crypto.createHash('sha256').update(rules).digest('hex') !== baseline) {
  throw Error('Expected the exact Deployment 300 rollback rules.');
}
function change(before, after) {
  if (!rules.includes(before) || rules.indexOf(before) !== rules.lastIndexOf(before)) {
    throw Error('Expected exactly one matching rule block.');
  }
  rules = rules.replace(before, after);
}
change("['wheelList','wheel','books','invite','remove','announcement','poll']",
  "['wheelList','wheel','books','invite','remove','announcement','poll','cosmetics']");
change("|| (roles.get(group.memberIds[index], '') == 'admin'\n      && buddyValidPermissionFlags(permissions[group.memberIds[index]]))",
  "|| (buddyValidPermissionFlags(permissions[group.memberIds[index]])\n      && (roles.get(group.memberIds[index], '') == 'admin'\n       || permissions[group.memberIds[index]].keys().hasOnly(['cosmetics'])))");
change('  function wardrobeDecor(wallet,data) {', `  function wardrobeShopManager(group, roster) {
   return roster.get('closedAt',null) == null && self() in roster.memberIds
    && (roster.hostId == self()
     || roster.get('adminPermissions',{}).get(self(),{}).get('cosmetics',false) == true
      && buddyAccepted(group,self()));
  }
  function wardrobeStableShopManager(group) {
   let path = /databases/$(database)/documents/wcGroups/$(group);
   let roster = get(path).data;
   return wardrobeShopManager(group,roster) && roster == getAfter(path).data;
  }
  function wardrobeDecor(wallet,data) {`);
change('   let path = /databases/$(database)/documents/wcGroups/$(group);\n   let before = resource == null ? {} : resource.data;',
  '   let before = resource == null ? {} : resource.data;');
change(": buddyIsHost(group) && getAfter(path).data.hostId == self()\n      && self() in getAfter(path).data.memberIds && !('closedAt' in getAfter(path).data))",
  ': wardrobeStableShopManager(group))');
change(': buddyIsHost(group)\n      && getAfter(/databases/$(database)/documents/wcGroups/$(group)).data.hostId == self()\n      && get(/databases/$(database)/documents/wcGroups/$(group)/companionCare/_current).data.careId == creature',
  ': wardrobeStableShopManager(group)\n      && get(/databases/$(database)/documents/wcGroups/$(group)/companionCare/_current).data.careId == creature');
change('function wardrobeMemberAt(group,roster,at)', 'function wardrobeMemberAt(group,host,roster,at)');
change('roster[at] == self() || buddyAccepted(group,roster[at])', 'roster[at] == host || buddyAccepted(group,roster[at])');
change('now.hostId == self() && now == getAfter(path).data && self() in now.memberIds',
  'wardrobeShopManager(group,now) && now == getAfter(path).data');
for (let i = 0; i < 5; i++) {
  change('wardrobeMemberAt(group,receivers,'+i+')', 'wardrobeMemberAt(group,now.hostId,receivers,'+i+')');
}
change("allow create, update: if logged() && buddyIsHost(group)\n    && getAfter(/databases/$(database)/documents/wcGroups/$(group)).data.hostId == self()\n    && request.resource.data.keys().hasOnly(['product'])",
  "allow create, update: if logged() && wardrobeStableShopManager(group)\n    && request.resource.data.keys().hasOnly(['product'])");
process.stdout.write(rules);
