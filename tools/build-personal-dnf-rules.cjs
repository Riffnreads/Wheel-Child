// Build the DNF review rules from the pinned multi-read rules. No Firebase access.
const fs = require('node:fs');
const crypto = require('node:crypto');
const rules = fs.readFileSync(process.argv[2], 'utf8');
const pin = 'eb11a81396712219261512c8f4b715586c4097eba899e4f9ca15adb84a5c524e';
if (crypto.createHash('sha256').update(rules).digest('hex') !== pin) {
  throw Error('Expected the exact multi-read rules candidate.');
}
const start = rules.indexOf('   function readingParticipationChange');
const end = rules.indexOf('   // Shared Lounge.', start);
if (start < 0 || end < 0) throw Error('Expected the complete reading rule block.');
const cumulativeReadingRules = `   function readingParticipationChange(id, item) {
    let group = careGroupAfter();
    let progress = /databases/$(database)/documents/wcGroups/$(groupId)/readingProgress/$(item.book+'_'+item.uid);
    return (!exists(progress) || !get(progress).data.get('dnf',false))
     && item.keys().hasOnly(['book','uid','active'])
     && readingId(item.book) && item.uid is string && item.active is bool
     && id == item.book+'_'+item.uid
     && item.uid in group.memberIds && (item.uid == group.hostId || buddyAccepted(groupId,item.uid))
     && readingVisibleBook(item.book)
     && (item.uid == self() || readingCan('books'));
   }

   // An owner can pause or resume only an existing, unfinished read.
   // Advancing the revision invalidates stale edits without changing any reward input.
   function personalDnf(before, after, id) {
    return before.uid == self() && id == before.book+'_'+self()
     && before.completedAt == null
     && ('start' in before || before.revision != 0 || before.value != 0)
     && after.revision == before.revision+1 && after.revision is int
     && after.diff(before).affectedKeys().hasOnly(['revision','dnf'])
     && ((!('dnf' in before) && after.get('dnf',false) == true)
      || (before.get('dnf',false) == true && !('dnf' in after)))
     && readingVisibleBook(before.book);
   }

   match /readingParticipation/{id} {
    allow read: if careReader();
    allow create, update: if careReader() && careReaderIn(careGroupAfter())
     && readingParticipationChange(id,request.resource.data);
   }

   match /readingProgress/{progressId} {
    allow read: if careReader();
    allow create: if logged() && careReader() && careReaderIn(careGroupAfter()) && readingParticipates(request.resource.data.book,self())
     && readingStartProgress(request.resource.data,progressId);
    allow update: if logged() && careReader() && careReaderIn(careGroupAfter())
     && readingParticipates(resource.data.book,self())
     && (('dnf' in resource.data || 'dnf' in request.resource.data)
      ? personalDnf(resource.data,request.resource.data,progressId)
      : (readingSetBaseline(resource.data,request.resource.data,progressId)
       || (readingSaveProgress(resource.data,request.resource.data,progressId)
        && readingMustCredit(resource.data,request.resource.data))));
   }

`;
process.stdout.write(rules.slice(0,start)+cumulativeReadingRules+rules.slice(end));
