const fs = require('node:fs');
const {createHash} = require('node:crypto');
let rules = fs.readFileSync(process.argv[2], 'utf8');
if (createHash('sha256').update(rules).digest('hex') !==
    '0305992b441878ba5f6e6256613a0918eb36da73e025c30262c4d48c70571cb5') {
  throw Error('Expected the complete first audiobook tracking rules.');
}
function replace(before,after) {
  if (rules.split(before).length!==2) throw Error('Unexpected rules anchor.');
  rules=rules.replace(before,()=>after);
}

replace('  match /wcUsernames/{key} {', `  function listeningTitle(data) {
   return data.title is string && data.title.size() > 0 && data.title.size() <= 120
    && data.author is string && data.author.size() <= 120;
  }

  function listeningId(id) {
   return id.matches('listen-[a-f0-9]{64}');
  }

  function listeningTime(data) {
   return data.minutes is int && data.minutes >= 0 && data.minutes <= 60000
    && (data.duration == null || (data.duration is int && data.duration > 0
     && data.duration <= 60000 && data.minutes <= data.duration))
    && data.paused is bool && data.revision is int;
  }

  // These account-private records are separate from legacy full-document adventure saves.
  match /wcSoloAudio/{uid}/adventures/{adventure}/books/{book} {
   function soloListening(data) {
    let standalone = listeningId(book);
    return data.keys().hasAll(['format','minutes','duration','paused','revision','peakMinutes','credited'])
     && data.keys().hasOnly(['format','minutes','duration','paused','revision','peakMinutes','credited','title','author','archived'])
     && (standalone ? listeningTitle(data) && data.archived is bool && data.format == 'audio'
      : !data.keys().hasAny(['title','author','archived']) && data.format in ['audio','print'])
     && listeningTime(data) && (data.format == 'audio' || !data.paused)
     && data.peakMinutes is int && data.peakMinutes >= data.minutes && data.peakMinutes <= 60000
     && data.credited == 0;
   }
   function soloListeningUpdate(before,after) {
    return after.revision == before.revision+1
     && after.diff(before).affectedKeys().hasOnly(['format','minutes','duration','paused','revision','peakMinutes','archived'])
     && after.peakMinutes == (before.peakMinutes > after.minutes ? before.peakMinutes : after.minutes)
     && ((before.get('archived',false) || after.get('archived',false) ||
       before.paused || after.paused || after.format == 'print')
      ? after.minutes == before.minutes && after.duration == before.duration : true);
   }
   allow read: if logged() && self() == uid;
   allow create: if logged() && self() == uid && soloListening(request.resource.data)
    && request.resource.data.revision == 1 && request.resource.data.format == 'audio'
    && !request.resource.data.paused && !request.resource.data.get('archived',false)
    && request.resource.data.peakMinutes == request.resource.data.minutes;
   allow update: if logged() && self() == uid && soloListening(request.resource.data)
    && soloListeningUpdate(resource.data,request.resource.data);
  }

  match /wcUsernames/{key} {`);
replace('   // Optional audiobook display data is separate from reward inputs and legacy progress.', `   // Dedicated catalogue keeps length-free titles invisible to the legacy readingBooks decoder.
   match /readingAudioBooks/{book} {
    function audioBookShape(data) {
     return data.keys().hasAll(['title','author','archived','revision'])
      && data.keys().hasOnly(['title','author','archived','revision'])
      && listeningTitle(data) && data.archived is bool && data.revision is int;
    }
    allow read: if careReader();
    allow create: if careReader() && careReaderIn(careGroupAfter()) && readingCan('books')
     && listeningId(book) && audioBookShape(request.resource.data)
     && !request.resource.data.archived && request.resource.data.revision == 1;
    allow update: if careReader() && careReaderIn(careGroupAfter()) && readingCan('books')
     && audioBookShape(request.resource.data)
     && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['archived','revision'])
     && request.resource.data.revision == resource.data.revision+1
     && request.resource.data.archived != resource.data.archived;
   }

   function standaloneListening(book) {
    return listeningId(book)
     && getAfter(/databases/$(database)/documents/wcGroups/$(groupId)/readingAudioBooks/$(book)).data.archived == false;
   }

   // Optional audiobook display data is separate from reward inputs and legacy progress.`);
replace("     && readingId(data.book) && data.uid == self() && id == data.book+'_'+self()",
        "     && (readingId(data.book) || listeningId(data.book)) && data.uid == self() && id == data.book+'_'+self()");
replace("     && data.revision is int && readingVisibleBook(data.book) && readingParticipates(data.book,self());",
        `     && data.revision is int && (listeningId(data.book)
      ? data.format == 'audio' && standaloneListening(data.book)
      : readingVisibleBook(data.book) && readingParticipates(data.book,self()));`);
process.stdout.write(rules);
