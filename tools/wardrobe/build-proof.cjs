const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const baselineSha = '453481c639227f2b14c52f79d381d614c6fb0a52a550c5f6bd2946e5b9224d90';
const baseline = fs.readFileSync(process.argv[2], 'utf8');
if (crypto.createHash('sha256').update(baseline).digest('hex') !== baselineSha) {
  throw Error('Expected the exact Deployment 296–298 rules baseline.');
}
const close = baseline.lastIndexOf('\n }\n}');
if (close < 0) throw Error('Unexpected rules ending.');
const fragment = fs.readFileSync(path.join(__dirname, 'accrual.rules'), 'utf8');
process.stdout.write(baseline.slice(0, close) + '\n\n' + fragment + baseline.slice(close));
