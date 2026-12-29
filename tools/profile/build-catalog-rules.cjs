// Extend exact deployed RC320, without altering prior reward/News/profile rules.
const fs=require('node:fs'),crypto=require('node:crypto');
const [source,destination]=process.argv.slice(2);
if(!source||!destination)throw Error('Usage: node build-catalog-rules.cjs BASE.rules CANDIDATE.rules');
const baseline=fs.readFileSync(source,'utf8');
const sha=crypto.createHash('sha256').update(baseline).digest('hex');
if(sha!=='d07b9c45ef5180ec69ed24da1e4e9e69ad8d23259375f5744944703d074d9e32')throw Error('Wrong deployed RC320 rules');
const anchor='  // Visitor projection holds only the explicitly shared shelf.';
if(baseline.split(anchor).length!==2)throw Error('Unexpected rules structure');
const addition=String.raw`  // Separate owner-only optional cover metadata, never visitor evidence.
  match /wcBookCatalogConfig/{id} {
   allow get: if logged() && id == 'availability';
  }
  function validCatalogRef(ref) {
   return ref is map && ref.keys().hasAll(['kind','id'])
    && ref.keys().hasOnly(['kind','id','work','edition'])
    && (ref.kind == 'id' && ref.id is int && ref.id > 0 && ref.id <= 9007199254740991
     || ref.kind == 'olid' && ref.id is string && ref.id.matches('^OL[1-9][0-9]{0,14}M$')
     || ref.kind == 'isbn' && ref.id is string && ref.id.matches('^([0-9]{9}[0-9X]|[0-9]{13})$'))
    && (!('work' in ref) || ref.work is string && ref.work.matches('^OL[1-9][0-9]{0,14}W$'))
    && (!('edition' in ref) || ref.edition is string && ref.edition.matches('^OL[1-9][0-9]{0,14}M$'));
  }
  match /wcReaderBookCatalog/{uid}/books/{book} {
   function owner() { return logged() && self() == uid && book.matches('^[a-f0-9]{64}$'); }
   function enabled() {
    return get(/databases/$(database)/documents/wcBookCatalogConfig/availability).data.enabled == true;
   }
   function valid(data) {
    return data.keys().hasOnly(['title','author','coverRef'])
     && data.title is string && data.title.size() >= 1 && data.title.size() <= 150
     && data.author is string && data.author.size() <= 120 && validCatalogRef(data.coverRef);
   }
   allow get, delete: if owner();
   allow create, update: if owner() && enabled() && valid(request.resource.data);
  }

`;
fs.writeFileSync(destination,baseline.replace(anchor,()=>addition+anchor));
