// Public, user-driven lookup only. Create one catalog per page and one session
// per open search surface. Profile storage and account state stay with the caller.
const SEARCH_URL = 'https://openlibrary.org/search.json';
const COVER_ROOT = 'https://covers.openlibrary.org/b/';
const RESULT_LIMIT = 8;
const CACHE_SIZE = 32;
const CACHE_MS = 15 * 60 * 1000;
const START_GAP_MS = 1100;
const REQUEST_MS = 10000;

class CatalogError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'OpenLibraryError';
    this.code = code;
  }
}

const clean = value => typeof value === 'string'
  ? value.normalize('NFC').replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').replace(/\s+/gu, ' ').trim()
  : '';
const editionId = value => typeof value === 'string'
  ? value.match(/^(?:\/books\/)?(OL[1-9]\d{0,14}M)$/u)?.[1]
  : undefined;
const coverId = value => Number.isSafeInteger(value) && value > 0;
const workId = value => typeof value === 'string'
  ? value.match(/^(?:\/works\/)?(OL[1-9]\d{0,14}W)$/u)?.[1] : undefined;
export function normalizeISBN(value) {
  const isbn=clean(value).replace(/[ -]/gu,'').toUpperCase();
  if (/^\d{9}[\dX]$/u.test(isbn)) {
    const sum=Array.from(isbn).reduce((total,digit,index)=>total+(digit==='X'?10:Number(digit))*(10-index),0);
    return sum%11===0?isbn:null;
  }
  if (/^\d{13}$/u.test(isbn)) {
    const sum=Array.from(isbn).reduce((total,digit,index)=>total+Number(digit)*(index%2?3:1),0);
    return sum%10===0?isbn:null;
  }
  return null;
}
export function normalizeCoverRef(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)||
      Object.keys(value).some(key=>!['kind','id','work','edition'].includes(key)))return null;
  let id;
  if(value.kind==='id'&&coverId(value.id))id=value.id;
  else if(value.kind==='olid'&&editionId(value.id)===value.id)id=value.id;
  else if(value.kind==='isbn'&&normalizeISBN(value.id)===value.id)id=value.id;
  if(id==null)return null;
  const work=value.work===undefined?undefined:workId(value.work);
  const edition=value.edition===undefined?undefined:editionId(value.edition);
  if((value.work!==undefined&&work!==value.work)||(value.edition!==undefined&&edition!==value.edition))return null;
  return {kind:value.kind,id,...(work?{work}:{}),...(edition?{edition}:{})};
}

function summarize(payload,isbn=null) {
  if (!Array.isArray(payload?.docs)) {
    throw new CatalogError('response', 'The catalog returned an unreadable response.');
  }
  const books = [];
  const seen = new Set();
  for (const item of payload.docs.slice(0, RESULT_LIMIT)) {
    const title = clean(item?.title).slice(0, 150);
    if (!title) continue;
    const author = Array.isArray(item.author_name)
      ? item.author_name.slice(0, 4).map(clean).filter(Boolean).join(', ').slice(0, 120)
      : '';
    const work = workId(item.key);
    const editions=item.editions?.docs;
    const edition=editionId(item.key)||(Array.isArray(editions)&&editions.length===1?editionId(editions[0]?.key):undefined);
    const isbnMatched=isbn&&Array.isArray(item.isbn)&&item.isbn.some(value=>normalizeISBN(value)===isbn);
    if(isbn&&!isbnMatched)continue;
    const key = work || edition;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    let coverRef = null;
    // Do not infer an ISBN or a cover from arbitrary URLs/edition arrays.
    // A confirmed ISBN has an explicit reference, even if its image is missing.
    if(isbnMatched)coverRef={kind:'isbn',id:isbn};
    else if(coverId(item.cover_i))coverRef={kind:'id',id:item.cover_i};
    else if(edition)coverRef={kind:'olid',id:edition};
    if(coverRef)coverRef=Object.freeze({...coverRef,...(work?{work}:{}),...(edition?{edition}:{})});
    const year=Number.isInteger(item.first_publish_year)&&item.first_publish_year>0&&item.first_publish_year<10000?item.first_publish_year:null;
    books.push(Object.freeze({ title, author, coverRef, detail:[year,work||edition].filter(Boolean).join(' · ') }));
  }
  return Object.freeze(books);
}

function wait(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

function retryDelay(header) {
  if (/^\d{1,10}$/u.test(header ?? '')) return Number(header) * 1000;
  const date = Date.parse(header ?? '');
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 60000;
}

export function createOpenLibraryCatalog({ fetchSearch = globalThis.fetch } = {}) {
  const cache = new Map();
  let startAfter = 0;
  let limitedUntil = 0;

  async function request(params,signal,isbn=null) {
    while (true) {
      signal.throwIfAborted();
      const now=performance.now();
      if(now<limitedUntil)throw new CatalogError('rate-limit','The catalog is temporarily limiting searches. Try again later or enter the book manually.');
      if(now>=startAfter){startAfter=now+START_GAP_MS;break;}
      await wait(startAfter-now,signal);
    }
    const url=new URL(SEARCH_URL);
    for(const [key,value] of Object.entries(params))if(value)url.searchParams.set(key,value);
    url.searchParams.set('fields','key,title,author_name,cover_i,editions,editions.key,isbn,first_publish_year');
    url.searchParams.set('limit',String(RESULT_LIMIT));
    const deadline=new AbortController();
    const timeout=setTimeout(()=>deadline.abort(new CatalogError('timeout','The catalog did not respond in time. You can enter the book manually.')),REQUEST_MS);
    const request=AbortSignal.any([signal,deadline.signal]);
    try {
      const response=await fetchSearch(url,{signal:request,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',headers:{Accept:'application/json'}});
      request.throwIfAborted();
      if(response.status===429){
        limitedUntil=Math.max(limitedUntil,performance.now()+Math.max(START_GAP_MS,retryDelay(response.headers.get('Retry-After'))));
        throw new CatalogError('rate-limit','The catalog is temporarily limiting searches. Try again later or enter the book manually.');
      }
      if(!response.ok)throw new CatalogError('http','The catalog is unavailable. You can enter the book manually.');
      const books=summarize(await response.json(),isbn);
      request.throwIfAborted();return books;
    }catch(error){
      request.throwIfAborted();
      if(error instanceof CatalogError)throw error;
      throw new CatalogError('response','The catalog could not be reached or read. You can enter the book manually.');
    }finally{clearTimeout(timeout);}
  }

  async function lookup(titleInput,authorInput,isbnInput,signal){
    const title=clean(titleInput),author=clean(authorInput),rawISBN=clean(isbnInput);
    const isbn=rawISBN?normalizeISBN(rawISBN):null;
    if(rawISBN&&!isbn)throw new CatalogError('input','Enter a valid ISBN-10 or ISBN-13, or leave ISBN blank.');
    if((!isbn&&title.length<2)||title.length>150||author.length>120)
      throw new CatalogError('input','Enter a book title (2–150 characters) or a valid ISBN. An optional author can be up to 120 characters.');
    const key=JSON.stringify([title.toLowerCase(),author.toLowerCase(),isbn]);
    const hit=cache.get(key);
    if(hit&&hit.expiresAt>Date.now()){cache.delete(key);cache.set(key,hit);return hit.books;}
    cache.delete(key);
    let books=isbn?await request({isbn},signal,isbn):[];
    if(!books.length&&title.length>=2)books=await request({title,author},signal);
    // A normal combined query is useful for separately indexed authors/titles.
    // It is deliberately limited to one fallback, not recursive scraping.
    if(!books.length&&title.length>=2&&author)books=await request({q:title+' '+author},signal);
    signal.throwIfAborted();
    cache.set(key,{books,expiresAt:Date.now()+CACHE_MS});
    if(cache.size>CACHE_SIZE)cache.delete(cache.keys().next().value);
    return books;
  }

  function createSession() {
    let active = null;
    let selections = new WeakMap();

    function reset() {
      active?.abort();
      active = null;
      selections = new WeakMap();
    }

    return {
      reset,
      async search({ title='', author='', isbn='' } = {}) {
        reset();
        const controller = new AbortController();
        active = controller;
        try {
          const books = await lookup(title, author, isbn, controller.signal);
          controller.signal.throwIfAborted();
          // Only plain labels reach the picker. Selecting a live row reveals its cover reference.
          return Object.freeze(books.map(book => {
            const duplicate=books.some(other=>other!==book&&other.title.toLowerCase()===book.title.toLowerCase()&&other.author.toLowerCase()===book.author.toLowerCase());
            const row=Object.freeze({title:book.title,author:book.author,...(duplicate&&book.detail?{detail:book.detail}:{})});
            selections.set(row, book);
            return row;
          }));
        } finally {
          if (active === controller) active = null;
        }
      },
      select(row) {
        if (!selections.has(row)) throw new CatalogError('selection', 'Choose a book from the current search results.');
        const {title,author,coverRef}=selections.get(row);return Object.freeze({title,author,coverRef});
      },
    };
  }

  return {createSession,clearCache:()=>cache.clear()};
}

export function openLibraryCoverUrl(ref, size = 'S') {
  if (size !== 'S' && size !== 'M') return null;
  const selected=normalizeCoverRef(ref);
  return selected?COVER_ROOT+selected.kind+'/'+selected.id+'-'+size+'.jpg?default=false':null;
}

// Mount only on a visible, authorized shelf or history page. Use a dedicated
// container with the book title beside it, which makes the cover decorative.
export function mountOpenLibraryCover(container, ref, size = 'S', fallbackTitle='Cover unavailable') {
  const doc = container.ownerDocument;
  const fallback = () => {
    const placeholder = doc.createElement('span');
    placeholder.className = 'wc-book-cover-fallback';
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.textContent = fallbackTitle;
    container.replaceChildren(placeholder);
  };
  const url = openLibraryCoverUrl(ref, size);
  if (!url) {
    fallback();
    return;
  }
  const image = doc.createElement('img');
  image.className = 'wc-book-cover-image';
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    if (image.parentNode === container) fallback();
  }, { once: true });
  image.src = url;
  container.replaceChildren(image);
}
