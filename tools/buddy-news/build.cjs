const fs=require('node:fs'), crypto=require('node:crypto');
const source=fs.readFileSync(process.argv[2],'utf8');
if(crypto.createHash('sha256').update(source).digest('hex')!=='d4209d1ad3967767da15cd0ed4de7124ef17c1661a3f931ba7ea6d15c56840c5')throw Error('Require complete verified audio rules');
const at=source.indexOf('   match /readingProgress/{progressId}');
if(at<0)throw Error('Missing reading rules');
process.stdout.write(source.slice(0,at)+fs.readFileSync(__dirname+'/events.rules','utf8')+'\n'+source.slice(at).replace('  match /wcGroups/{groupId}/evolutionReveals/', '  match /wcBuddyNewsConfig/availability { allow get: if logged(); }\n  match /wcGroups/{groupId}/evolutionReveals/'));
