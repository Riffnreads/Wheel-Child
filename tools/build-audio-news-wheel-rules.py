"""Build local audio/News rules atop the verified cumulative checkpoint."""
from hashlib import sha256
from pathlib import Path
from sys import argv, stdout
raw=Path(argv[1]).read_bytes()
assert sha256(raw).hexdigest()=="954895b47c91c5619cc9800a02227b1b93ca80912d2cd88a67d94e8aa6d7c4e0"
s=raw.decode()
def replace(a,b):
    global s
    assert s.count(a)==1, "unexpected rules anchor: "+a[:80]
    s=s.replace(a,b)
replace("   function readingStateTransition(before, after) {\n    return before.current != after.current",
"""   // An audiobook winner is consumed without putting a length-free
   // catalogue ID in the legacy print-current field.
   function readingAudioWinner(before,after) {
    let entry=get(readingWheelEntryPath(before.winner)).data;
    let title=getAfter(listenTitlePath(entry.title)).data;
    let audio=getAfter(audioCatalogPath(title.book)).data;
    return readingCan('books') && !exists(readingBookPath(before.winner))
     && audio.archived==false && readingTitleKey(entry.title)==readingTitleKey(audio.title)
     && readingTitleKey(entry.author)==readingTitleKey(audio.author)
     && (after.wheel==before.wheel || (readingCan('wheelList')
      && after.wheel==before.wheel.removeAll([before.winner])));
   }

   function readingStateTransition(before, after) {
    return (before.winner!='' && after.winner=='' && after.current==before.current
     && !exists(readingBookPath(before.winner)) && exists(readingWheelEntryPath(before.winner))
     && existsAfter(listenTitlePath(get(readingWheelEntryPath(before.winner)).data.title))
     && readingAudioWinner(before,after)) || (before.current != after.current""")
replace("       : readingCan('wheelList') && readingWheelMetadataEdit(before, after);\n   }",
        "       : readingCan('wheelList') && readingWheelMetadataEdit(before, after));\n   }")
replace("   match /readingBooks/{book} {\n    allow read: if careReader();",
"""   // Reserve new print titles as well as audio titles. Legacy print records
   // can claim their existing identity when edited; the index is not a
   // fabricated migration of records whose old IDs are unknown.
   function readingCanonicalPath(title) {
    return /databases/$(database)/documents/wcGroups/$(groupId)/readingCanonicalTitles/$(readingTitleKey(title));
   }
   match /readingCanonicalTitles/{key} {
    allow get: if careReader();
    allow create: if careReader() && readingCan('books')
     && request.resource.data.keys().hasOnly(['book']) && readingId(request.resource.data.book)
     && key==readingTitleKey(getAfter(readingBookPath(request.resource.data.book)).data.title)
     && !existsAfter(listenTitlePath(getAfter(readingBookPath(request.resource.data.book)).data.title));
   }
   match /readingBooks/{book} {
    allow read: if careReader();""")
replace("     && !existsAfter(listenTitlePath(request.resource.data.title))\n     && (",
        "     && !existsAfter(listenTitlePath(request.resource.data.title))\n     && getAfter(readingCanonicalPath(request.resource.data.title)).data.book==book\n     && (")
replace("       && !existsAfter(listenTitlePath(request.resource.data.title))\n       && request.resource.data.diff",
        "       && !existsAfter(listenTitlePath(request.resource.data.title))\n       && getAfter(readingCanonicalPath(request.resource.data.title)).data.book==book\n       && request.resource.data.diff")
replace("     && !existsAfter(readingTitlePath(request.resource.data.title))\n     && getAfter(listenTitlePath",
        "     && !existsAfter(readingTitlePath(request.resource.data.title))\n     && !existsAfter(readingCanonicalPath(request.resource.data.title))\n     && getAfter(listenTitlePath")
# Allow immutable known page length in newly-created mixed Solo listening records
replace("'meter','walletKey','creature','printTitle'])","'meter','walletKey','creature','printTitle','printPages'])")
replace("!request.resource.data.keys().hasAny(['walletKey','meter','creature','printTitle'])",
        "!request.resource.data.keys().hasAny(['walletKey','meter','creature','printTitle','printPages'])")
replace("      || soloListenValid(adventure,book,{},request.resource.data));",
        "      || soloListenValid(adventure,book,{},request.resource.data));")
replace("     : !book.done && d.printTitle==book.title && book==getAfter(path).data)",
        "     : !book.done && d.printTitle==book.title && d.get('printPages',book.pages)==book.pages && book==getAfter(path).data)")
replace("['format','minutes','duration','paused','revision','peakMinutes','archived','creature','meter']",
        "['format','minutes','duration','paused','revision','peakMinutes','archived','creature','meter','printPages']")
replace("    && audioValid(prior,d,floor,standalone||book.start<=book.pages*750,bonus)",
        "    && (standalone ? !('printPages' in d) : d.get('printPages',book.pages)==book.pages)\n    && (!('printPages' in prior) || d.printPages==prior.printPages)\n    && audioValid(prior,d,floor,(standalone||book.start<=book.pages*750)&&wardrobeRetiredMarks(wallet,key)<4,bonus)")
replace("   function readingAudioShape(data,id) {",
        """   function archivedAudioToggle(data,before) {
    let standalone=listeningId(data.book);
    let book=standalone?getAfter(audioCatalogPath(data.book)).data:getAfter(readingBookPath(data.book)).data;
    return before!=null && before.format=='audio' && data.format=='audio'
     && data.paused!=before.paused && data.minutes==before.minutes && data.duration==before.duration
     && (before.get('meter',null)==null || before.meter.done==null)
     && (standalone?book.archived:book.startedAt is timestamp && book.archivedAt is timestamp
      && book.get('removedAt',null)==null && book.get('deletedAt',null)==null && readingParticipates(data.book,self()));
   }
   function readingAudioShape(data,id,before) {""")
replace("     && data.revision is int && (listeningId(data.book)",
        "     && data.revision is int && (archivedAudioToggle(data,before) || (listeningId(data.book)")
replace("      : readingVisibleBook(data.book) && readingParticipates(data.book,self()));",
        "      : readingVisibleBook(data.book) && readingParticipates(data.book,self())));")
replace("readingAudioShape(request.resource.data,id) && readingAudioChange(request.resource.data,null)",
        "readingAudioShape(request.resource.data,id,null) && readingAudioChange(request.resource.data,null)")
replace("readingAudioShape(request.resource.data,id) && readingAudioChange(request.resource.data,resource.data)",
        "readingAudioShape(request.resource.data,id,resource.data) && readingAudioChange(request.resource.data,resource.data)")
# Rule-proven eligibility is exposed for truthful tracking-only copy.

replace("data.keys().hasOnly(['format','minutes','duration','paused','revision','peakMinutes','credited','title','author','archived','meter','walletKey','creature','printTitle','printPages'])",
        "data.keys().hasOnly(['format','minutes','duration','paused','revision','peakMinutes','credited','title','author','archived','meter','walletKey','creature','printTitle','printPages','rewardEligible'])")
replace("!request.resource.data.keys().hasAny(['walletKey','meter','creature','printTitle','printPages'])",
        "!request.resource.data.keys().hasAny(['walletKey','meter','creature','printTitle','printPages','rewardEligible'])")
replace("'archived','creature','meter','printPages'])", "'archived','creature','meter','printPages','rewardEligible'])")
replace("!request.resource.data.keys().hasAny(['meter','creature'])",
        "!request.resource.data.keys().hasAny(['meter','creature','rewardEligible'])")
replace("   let floor=standalone?wardrobeRetiredMarks(wallet,key):book.marks;",
        "   let floor=standalone?wardrobeRetiredMarks(wallet,key):book.marks;\n   let eligible=(standalone||book.start<=book.pages*750)&&wardrobeRetiredMarks(wallet,key)<4;")
replace("    && audioValid(prior,d,floor,(standalone||book.start<=book.pages*750)&&wardrobeRetiredMarks(wallet,key)<4,bonus)",
        "    && d.get('rewardEligible',eligible)==eligible\n    && (!('rewardEligible' in prior) || d.rewardEligible==prior.rewardEligible)\n    && audioValid(prior,d,floor,eligible,bonus)")
stdout.write(s)
