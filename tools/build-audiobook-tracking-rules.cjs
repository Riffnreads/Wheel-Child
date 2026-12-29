const fs = require('node:fs');
const {createHash} = require('node:crypto');
const baseline = fs.readFileSync(process.argv[2], 'utf8');
if (createHash('sha256').update(baseline).digest('hex') !==
    '3fa85b3e2e4dd6ddc19b10cf43dc4e77f550725fa83969159177b8c1f753e55f') {
  throw Error('Expected the complete on-hold personal DNF candidate rules.');
}
const anchor = '   // Shared Lounge. Legacy browser discussions and group posts keep their existing paths.';
if (baseline.split(anchor).length !== 2) throw Error('Unexpected Lounge anchor.');
process.stdout.write(baseline.replace(anchor, () => `   // Optional audiobook display data is separate from reward inputs and legacy progress.
   function readingAudioShape(data,id) {
    return data.keys().hasOnly(['book','uid','format','minutes','duration','paused','revision'])
     && data.keys().hasAll(['book','uid','format','minutes','duration','paused','revision'])
     && readingId(data.book) && data.uid == self() && id == data.book+'_'+self()
     && data.format in ['audio','print'] && data.minutes is int && data.minutes >= 0 && data.minutes <= 60000
     && (data.duration == null || (data.duration is int && data.duration > 0
      && data.duration <= 60000 && data.minutes <= data.duration))
     && data.paused is bool && (data.format == 'audio' || data.paused == false)
     && data.revision is int && readingVisibleBook(data.book) && readingParticipates(data.book,self());
   }

   function readingAudioChange(data,before) {
    let progress = /databases/$(database)/documents/wcGroups/$(groupId)/readingProgress/$(data.book+'_'+self());
    return (!existsAfter(progress) || (getAfter(progress).data.completedAt == null
      && (!getAfter(progress).data.get('dnf',false) || data.format == 'print')))
     && (before == null ? data.revision == 1 && data.format == 'audio' && data.paused == false
      : data.book == before.book && data.uid == before.uid && data.revision == before.revision+1
       && ((data.format == 'print' || data.paused != before.paused || data.paused)
        ? data.minutes == before.minutes && data.duration == before.duration
        : data.format == 'audio'));
   }

   match /readingAudio/{id} {
    allow read: if careReader();
    allow create: if careReader() && careReaderIn(careGroupAfter())
     && readingAudioShape(request.resource.data,id) && readingAudioChange(request.resource.data,null);
    allow update: if careReader() && careReaderIn(careGroupAfter())
     && readingAudioShape(request.resource.data,id) && readingAudioChange(request.resource.data,resource.data);
   }

${anchor}`));
