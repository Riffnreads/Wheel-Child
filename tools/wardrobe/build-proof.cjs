const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const baselineSha = '453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90';
const baseline = fs.readFileSync(process.argv[2], 'utf8');
if (crypto.createHash('sha256').update(baseline).digest('hex') !== baselineSha) {
  throw Error('Expected the exact Deployment 296–298 rules baseline.');
}
// Keep the deployed rules baseline intact and extend the existing care entry points.
function extendOnce(rules, needle, addition) {
  const first = rules.indexOf(needle);
  if (first < 0 || first !== rules.lastIndexOf(needle)) throw Error('Unexpected shared care rule.');
  return rules.replace(needle, addition);
}
let candidate = extendOnce(baseline,
  "allow create, update: if careHost() && careHostAfter() && carePointer(request.resource.data);",
  "allow create, update: if careHost() && careHostAfter() && carePointer(request.resource.data)\n     && wardrobeCarePointer(groupId,request.resource.data);");
candidate = extendOnce(candidate,
  "careGroupAfter().memberIds.size() >= 2\n     && careSelectedAfter(creature)",
  "(careGroupAfter().memberIds.size() >= 2 || wardrobeEarlyCare(groupId,creature))\n     && careSelectedAfter(creature)");
const close = candidate.lastIndexOf('\n }\n}');
if (close < 0) throw Error('Unexpected rules ending.');
const fragment = fs.readFileSync(path.join(__dirname, 'accrual.rules'), 'utf8');
process.stdout.write(candidate.slice(0, close) + '\n\n' + fragment + candidate.slice(close));
