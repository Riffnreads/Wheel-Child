"""Build a local cumulative candidate from the pinned catalog rules."""
import sys,hashlib
from pathlib import Path
s=Path(sys.argv[1]).read_text()
assert hashlib.sha256(s.encode()).hexdigest()=='b44bd450d0b3afe23ed8ce8f801182f034c77e06c029442217a41cef72ccbfff'
def edit(a,b):
 global s
 assert s.count(a)==1,a
 s=s.replace(a,b)
def inject(a,b):edit(a,b+'\n'+a)
inject('  function listeningTitle(data)', '''  function audioBonus(minutes) {
   return minutes<180?25:minutes<360?75:minutes<720?150:minutes<1080?200:minutes<1440?250:300;
  }
  function audioUnits(minutes) {
   return minutes<=450?1:minutes<1080?2:minutes<1440?3:4;
  }
  function audioMax(a,b) { return a>b?a:b; }
  function audioPace(m,data,finish) {
   let seconds=(request.time-m.clock).seconds();
   let limit=m.origin*20+seconds;
   return m.origin*4>m.length*3 ||
    (data.minutes*20<=limit && data.minutes*m.length*20<=limit*data.duration
     && (!finish || (seconds>=60 && seconds>=(m.length-m.origin)*20)));
  }
  function audioMeter(before,d,printFloor,eligible,bonus) {
   let prev=before.get('meter',null);
   let m=d.meter;
   let active=d.format=='audio' && !d.paused && !d.get('archived',false);
   let moving=prev!=null && active && before.format=='audio' && !before.paused
    && !before.get('archived',false) && d.duration==before.duration;
   let finish=m.done!=null;
   let floor=audioMax(prev==null?0:prev.marks,printFloor);
   let marks=audioMax(floor,int(d.minutes*4 / d.duration));
   let base=prev==null?{'length':d.duration,'clock':request.time,'origin':d.minutes}:prev;
   let pay=moving && eligible && base.origin*4<=base.length*3;
   return (prev==null || prev.done==null)
    && (!finish || (moving && d.minutes==d.duration && before.minutes==d.minutes))
    && (!pay || audioPace(base,d,finish))
    && m=={'clock':base.clock,'origin':base.origin,'length':base.length,'marks':marks,
     'paid':pay?25*(marks-floor)+(finish?bonus:0):0,'done':finish?request.time:null};
  }
  function audioValid(before,d,floor,eligible,bonus) {
   return d.duration==null ? d.meter==null && before.get('meter',null)==null
    : audioMeter(before,d,floor,eligible,bonus);
  }''')
inject('   function readingXP(before, after, pages)', '''   function audioPath(book) {
    return /databases/$(database)/documents/wcGroups/$(groupId)/readingAudio/$(book+'_'+self());
   }
   function audioCatalogPath(book) {
    return /databases/$(database)/documents/wcGroups/$(groupId)/readingAudioBooks/$(book);
   }
   function printPermitted(book) {
    let path=audioPath(book);
    return !existsAfter(path) || (getAfter(path).data.format=='print'
     && getAfter(path).data.revision==get(path).data.revision);
   }''')
edit('    return 25*(readingMilestones(after.peak,pages)-readingMilestones(before.peak,pages))', '''    let path=audioPath(before.book);
    let m=exists(path)?get(path).data.get('meter',null):null;
    let floor=audioMax(m==null?0:m.marks,readingMilestones(before.peak,pages));
    return m!=null && m.origin*4>m.length*3 ? 0 : 25*audioMax(0,readingMilestones(after.peak,pages)-floor)''')
edit('     && readingStartProgress(request.resource.data,progressId);','     && printPermitted(request.resource.data.book) && readingStartProgress(request.resource.data,progressId);')
edit("     && (('dnf' in resource.data", "     && printPermitted(resource.data.book) && (('dnf' in resource.data")
inject('   match /readingRewards/{creature} {', '''   function audioReward(creature,next) {
    let path=audioPath(next.book);
    let entry=getAfter(path).data;
    let old=readingRewardBefore(readingRewardPath(creature));
    let marker=readingEvolutionPath(next.book);
    let first=entry.meter.done==request.time && !exists(marker);
    let units=listeningId(next.book)?audioUnits(get(audioCatalogPath(next.book)).data.reference)
     :readingEvolutionUnits(get(readingBookPath(next.book)).data.pages);
    return entry.uid==self() && entry.book==next.book && entry.revision==get(path).data.revision+1
     && entry.meter.paid>0 && careSelected(creature) && careSelectedAfter(creature)
     && (!first || getAfter(marker).data=={'uid':self(),'creature':creature})
     && next=={'baseline':readingRewardBaseline(old),'book':next.book,'audio':true,
      'serial':old.serial+1,'xp':old.xp+entry.meter.paid,'completed':old.completed+(first?1:0),
      'units':old.units+(first?units:0)};
   }
   function audioMarker(book,creature) {
    let path=audioPath(book);
    let data=getAfter(path).data;
    return data.meter.done==request.time && data.meter.paid>0
     && data.revision==get(path).data.revision+1 && careSelected(creature)
     && getAfter(readingRewardPath(creature)).data.get('audio',false)
     && readingRewardLinked(book,creature);
   }''')
edit('     && readingRewardChange(creature,request.resource.data);',"""     && (request.resource.data.get('audio',false) ? audioReward(creature,request.resource.data)
      : readingRewardChange(creature,request.resource.data));""")
inject('    allow create: if readingId(book) && careReader() && careReaderIn(careGroupAfter())',"""    allow create: if careReader() && careReaderIn(careGroupAfter())
     && request.resource.data=={'uid':self(),'creature':request.resource.data.creature}
     && audioMarker(book,request.resource.data.creature);""")
edit("data.keys().hasOnly(['title','author','archived','revision'])","data.keys().hasOnly(['title','author','archived','revision','reference'])")
edit("     && !request.resource.data.archived && request.resource.data.revision == 1;", """     && !request.resource.data.archived && request.resource.data.revision == 1
     && !('reference' in request.resource.data);
    allow update: if careReader() && careReaderIn(careGroupAfter())
     && !resource.data.archived && !('reference' in resource.data)
     && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['reference'])
     && request.resource.data.reference is int && request.resource.data.reference>0
     && getAfter(audioPath(book)).data.duration==request.resource.data.reference
     && getAfter(audioPath(book)).data.meter.clock==request.time;""")
edit("data.keys().hasOnly(['book','uid','format','minutes','duration','paused','revision'])","data.keys().hasOnly(['book','uid','format','minutes','duration','paused','revision','meter'])")
inject('   match /readingAudio/{id} {',"""   function audioAccepted(d,prior) {
    let path=readingProgressPath(d.book);
    let solo=listeningId(d.book);
    let p=solo || !exists(path)?{}:get(path).data;
    let book=solo?getAfter(audioCatalogPath(d.book)).data:get(readingBookPath(d.book)).data;
    let eligible=solo || (book.get('rewardEligible',false) && p.get('start',0)<=book.pages*750);
    let bonus=solo?audioBonus(book.get('reference',0)):readingCompletionXP(book.pages);
    return (!solo || d.duration==null || book.reference>0)
     && (prior=={} || !prior.paused || d.format=='audio')
     && audioValid(prior,d,solo?0:readingMilestones(p.get('peak',0),book.pages),eligible,bonus)
     && (d.meter==null || d.meter.paid==0 || audioLinked(d.book));
   }
   function audioLinked(book) {
    let creature=get(/databases/$(database)/documents/wcGroups/$(groupId)/companionCare/_current).data.careId;
    return getAfter(readingRewardPath(creature)).data.get('audio',false)
     && readingRewardLinked(book,creature);
   }""")
edit('readingAudioChange(request.resource.data,null);','readingAudioChange(request.resource.data,null) && audioAccepted(request.resource.data,{});')
edit('readingAudioChange(request.resource.data,resource.data);','readingAudioChange(request.resource.data,resource.data) && audioAccepted(request.resource.data,resource.data);')
edit("match /readingEvolution/{book} {\n    allow get: if readingId(book)", "match /readingEvolution/{book} {\n    allow get: if (readingId(book) || listeningId(book))")
edit("    return getAfter(readingRewardPath(creature)).data.get('audio',false)\n     && readingRewardLinked(book,creature);","""    let path=readingRewardPath(creature);
    let n=getAfter(path).data;
    return n.audio==true && n.book==book && (!exists(path) || n.serial>get(path).data.serial);""")
edit("     && data.keys().hasAll(['book','uid','format','minutes','duration','paused','revision'])\n","")
edit("    return (!existsAfter(progress) || (getAfter(progress).data.completedAt == null\n      && (!getAfter(progress).data.get('dnf',false) || data.format == 'print')))\n     && (before == null ?", "    return (before == null ?")
edit("    let p=solo || !exists(path)?{}:get(path).data;", "    let p=solo || !existsAfter(path)?{}:getAfter(path).data;")
edit("    return (!solo || d.duration==null || book.reference>0)","""    return p.get('completedAt',null)==null && !p.get('dnf',false)
     && (!solo || d.duration==null || book.reference>0)""")
edit("    let progress = /databases/$(database)/documents/wcGroups/$(groupId)/readingProgress/$(data.book+'_'+self());\n    return (before == null ?", "    return (before == null ?")
for method in ['create','update']:
 edit(f'allow {method}: if careReader() && careReaderIn(careGroupAfter())\n     && readingAudioShape',f'allow {method}: if careReader() && careGroupAfter()==careGroup()\n     && readingAudioShape')
inject('  function wardrobeReadingXp(book,after) {',"""
  function soloLink(wallet,key) {
   return /databases/$(database)/documents/wcWardrobeWallets/$(wallet)/audioTitles/$(key);
  }
  function soloListen(key,id) {
   return /databases/$(database)/documents/wcSoloAudio/$(self())/adventures/$(key.split('~')[0])/books/$(id);
  }
  function soloPrintAllowed(wallet,key) {
   let link=soloLink(wallet,key);
   return !existsAfter(link) || getAfter(soloListen(key,getAfter(link).data.id)).data.format=='print';
  }
  function soloListenSource(wallet,creature,before,after) {
   let key=after.book;
   let path=soloListen(key,get(soloLink(wallet,key)).data.id);
   let d=getAfter(path).data;
   return after.action=='listen' && d.walletKey==key && d.creature==creature
    && d.revision==get(path).data.revision+1 && d.meter.paid>0
    && after.xp==before.xp+d.meter.paid
    && (before.get('species','')=='leviathan' && 'eligible' in before
     ? after.diff(before).affectedKeys().hasOnly(['action','book','xp','eligible'])
      && after.eligible==before.eligible+(d.meter.done!=null?1:0)
     : after.diff(before).affectedKeys().hasOnly(['action','book','xp']));
  }
  function soloListenPaid(wallet,d) {
   let path=wardrobeSource(wallet,d.creature);
   let source=getAfter(path).data;
   return source.action=='listen' && source.book==d.walletKey && source.xp==get(path).data.xp+d.meter.paid;
  }
  function soloListenValid(adventure,id,prior,d) {
   let wallet='s~'+self();
   let key=d.walletKey;
   let path=wardrobeSoloBook(wallet,key);
   let standalone=listeningId(id);
   let book=standalone?{}:get(path).data;
   let bonus=standalone?audioBonus(d.duration==null?0:d.meter.length):wardrobeCompletion(book.pages);
   let floor=standalone?wardrobeRetiredMarks(wallet,key):book.marks;
   return adventure==key.split('~')[0] && adventure==d.creature.split('~')[0]
    && wardrobeSoloSelected(wallet,d.creature)
    && getAfter(soloLink(wallet,key)).data.id==id
    && (standalone ? !existsAfter(path) && key==adventure+'~'+wardrobeTitle(d.title) && key!=adventure+'~b~'
     : !book.done && book==getAfter(path).data)
    && (!prior.get('paused',false) || d.format=='audio')
    && audioValid(prior,d,floor,standalone||book.start<=book.pages*750,bonus)
    && (d.meter==null || d.meter.paid==0 || soloListenPaid(wallet,d));
  }""")
edit("   match /books/{book} {","""   match /audioTitles/{key} {
    allow get: if logged() && wallet=='s~'+self();
    allow create: if logged() && wallet=='s~'+self() && request.resource.data.keys().hasOnly(['id'])
     && request.resource.data.id.matches('[a-zA-Z0-9_-]{1,128}')
     && !exists(soloListen(key,request.resource.data.id))
     && getAfter(soloListen(key,request.resource.data.id)).data.walletKey==key;
   }
   match /books/{book} {""")
edit("'credited','title','author','archived']","'credited','title','author','archived','meter','walletKey','creature']")
edit("'revision','peakMinutes','archived']","'revision','peakMinutes','archived','creature','meter']")
edit('&& request.resource.data.peakMinutes == request.resource.data.minutes;',"""&& request.resource.data.peakMinutes == request.resource.data.minutes
    && (!request.resource.data.keys().hasAny(['walletKey','meter','creature'])
      || soloListenValid(adventure,book,{},request.resource.data));""")
edit('&& soloListeningUpdate(resource.data,request.resource.data);',"""&& soloListeningUpdate(resource.data,request.resource.data)
    && ('walletKey' in resource.data ? soloListenValid(adventure,book,resource.data,request.resource.data)
      : !request.resource.data.keys().hasAny(['meter','creature']));""")
edit('|| wardrobeSoloReading(wallet,creature,resource.data,request.resource.data)',"""|| (request.resource.data.action=='listen' ? soloListenSource(wallet,creature,resource.data,request.resource.data)
        : wardrobeSoloReading(wallet,creature,resource.data,request.resource.data))""")
edit('&& wardrobeSoloEntry(book,request.resource.data)','&& !existsAfter(soloLink(wallet,book)) && wardrobeSoloEntry(book,request.resource.data)')
edit('&& (wardrobeProgress(resource.data,request.resource.data)','&& soloPrintAllowed(wallet,book) && (wardrobeProgress(resource.data,request.resource.data)')
edit('|| wardrobeRestart(wallet,book,resource.data,request.resource.data)','|| !existsAfter(soloLink(wallet,book)) && wardrobeRestart(wallet,book,resource.data,request.resource.data)')
edit('function wardrobeReadingXp(book,after) {\n   return book.start > book.pages*750 ? 0\n    : 25*(after.marks-book.marks)',"""function wardrobeReadingXp(wallet,key,book,after) {
   let link=soloLink(wallet,key);
   let m=exists(link)?get(soloListen(key,get(link).data.id)).data.meter:null;
   return book.start > book.pages*750 || (m!=null && m.origin*4>m.length*3) ? 0
    : 25*audioMax(0,after.marks-audioMax(book.marks,m==null?0:m.marks))""")
edit('let xp = wardrobeReadingXp(book,next);','let xp = wardrobeReadingXp(wallet,after.book,book,next);')
edit('let xp = wardrobeReadingXp(before,after);','let xp = wardrobeReadingXp(wallet,book,before,after);')
edit("   match /readingAudioBooks/{book} {","""   function listenTitlePath(title) {
    return /databases/$(database)/documents/wcGroups/$(groupId)/readingAudioTitles/$(readingTitleKey(title));
   }
   match /readingAudioTitles/{key} {
    allow get: if careReader();
    allow create: if careReader() && readingCan('books')
     && request.resource.data.keys().hasOnly(['book']) && listeningId(request.resource.data.book)
     && !exists(audioCatalogPath(request.resource.data.book))
     && key==readingTitleKey(getAfter(audioCatalogPath(request.resource.data.book)).data.title);
   }
   match /readingAudioBooks/{book} {""")
edit("&& listeningId(book) && audioBookShape(request.resource.data)","""&& listeningId(book) && audioBookShape(request.resource.data)
     && !existsAfter(readingTitlePath(request.resource.data.title))
     && getAfter(listenTitlePath(request.resource.data.title)).data.book==book""")
edit("&& readingCan('books') && readingBookShape(request.resource.data)\n     && (\n      (request.resource.data.startedAt", """&& readingCan('books') && readingBookShape(request.resource.data)
     && !existsAfter(listenTitlePath(request.resource.data.title))
     && (
      (request.resource.data.startedAt""")
edit("&& readingActiveTitle(book,request.resource.data)\n       && request.resource.data.diff", """&& readingActiveTitle(book,request.resource.data)
       && !existsAfter(listenTitlePath(request.resource.data.title))
       && request.resource.data.diff""")
edit("return space == 'general-lounge' ||","return space == 'general-lounge' || (listeningId(space) && exists(audioCatalogPath(space))) ||")
edit("get(/databases/$(database)/documents/wcGroups/$(groupId)/readingBooks/$(space)).data.get('removedAt', null) == null);","""(listeningId(space)?!getAfter(audioCatalogPath(space)).data.archived:
       get(/databases/$(database)/documents/wcGroups/$(groupId)/readingBooks/$(space)).data.get('removedAt', null) == null));""")
edit("'archived','meter','walletKey','creature']","'archived','meter','walletKey','creature','printTitle']")
edit("['walletKey','meter','creature']","['walletKey','meter','creature','printTitle']")
edit(": !book.done && book==getAfter(path).data)",": !book.done && d.printTitle==book.title && book==getAfter(path).data)")
print(s,end='')
