const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
let baseline=fs.readFileSync(process.argv[2],'utf8');
const sha=createHash('sha256').update(baseline).digest('hex');
if(sha!=='d33781272e9027fe7dece7db81b7818d0a5da15c9f9e5c406f425fb287ca3729'){
  throw Error('Expected the exact audio/News 319 rules.');
}
const marker=baseline.indexOf('  // A reader acknowledges one already-unlocked form');
if(marker<0)throw Error('Unexpected discovery insertion point.');
const collections=fs.readFileSync(path.join(__dirname,'collections.rules'),'utf8');
baseline=baseline.slice(0,marker)+collections+'\n'+baseline.slice(marker);
if(createHash('sha256').update(collections).digest('hex')!=='a80a559ff53efd55fea3c2c0568ab89366e433691b1f0656584270dcf78ea0c9'){
  throw Error('Discovery rules mismatch.');
}
const close=baseline.lastIndexOf('\n }\n}');
if(close<0)throw Error('Unexpected Firestore rules ending.');
const fragment=fs.readFileSync(path.join(__dirname,'profile.rules'),'utf8');
process.stdout.write(baseline.slice(0,close)+'\n\n'+fragment+baseline.slice(close));
