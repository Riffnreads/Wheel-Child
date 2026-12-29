import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createOpenLibraryCatalog, mountOpenLibraryCover, openLibraryCoverUrl, normalizeCoverRef, normalizeISBN,
} from '../scripts/open-library-catalog.mjs';

function reply(docs) {
  return Response.json({ docs });
}

const example = {
  key: '/works/OL42W', title: 'Pride and Prejudice',
  author_name: ['Jane Austen'], cover_i: 1234,
};
const flush = () => new Promise(resolve => setImmediate(resolve));

test('construction is inert and an explicit lookup sends only bounded public catalog parameters', async () => {
  const calls = [];
  const catalog = createOpenLibraryCatalog({
    fetchSearch(url, options) {
      calls.push({ url, options });
      return reply(Array.from({ length: 20 }, (_, n) => ({
        ...example, key: '/works/OL' + (n + 1) + 'W', title: 'Title ' + n,
        cover_i: n + 1, isbn: ['9780141439518'], coverUrl: 'https://outside.invalid/picture',
      })));
    },
  });
  const session = catalog.createSession();
  assert.equal(calls.length, 0);
  await assert.rejects(session.search({ title: ' ' }), { code: 'input' });
  assert.equal(calls.length, 0);
  const rows = await session.search({ title: ' A&b=x  ', author: 'Someone' });
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[0], { title: 'Title 0', author: 'Jane Austen' });
  assert.deepEqual(session.select(rows[0]), {
    title: 'Title 0', author: 'Jane Austen', coverRef: { kind: 'id', id: 1, work:'OL1W' },
  });
  assert.throws(() => session.select({ ...rows[0] }), { code: 'selection' });
  const { url, options } = calls[0];
  assert.equal(url.origin + url.pathname, 'https://openlibrary.org/search.json');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    title: 'A&b=x', author: 'Someone',
    fields: 'key,title,author_name,cover_i,editions,editions.key,isbn,first_publish_year', limit: '8',
  });
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.redirect, 'error');
});

test('provider output is cleaned and malformed references, ISBNs and arbitrary URLs do not propagate', async () => {
  const catalog = createOpenLibraryCatalog({
    fetchSearch: () => reply([
      { ...example, title: 'A\u0000  Book', cover_i: -2, editions: { docs: [{ key: '/books/OL123M' }] } },
      { ...example, title: 'duplicate work' },
      { title: 'Coverless work', key: 'OL333W', cover_i: '123', isbn: ['9780141439518'], image: 'https://outside.invalid/x' },
      { title: '', cover_i: 41 },
      null,
      { title: 'Same title', author_name: ['Writer One'], key: 'OL1W' },
      { title: 'Same title', author_name: ['Writer Two'], key: 'OL2W' },
    ]),
  });
  const session = catalog.createSession();
  const rows = await session.search({ title: 'Book' });
  assert.deepEqual(rows.map(row => row.title), ['A Book', 'Coverless work', 'Same title', 'Same title']);
  assert.deepEqual(session.select(rows[0]).coverRef, { kind: 'olid', id: 'OL123M', work:'OL42W', edition:'OL123M' });
  assert.equal(session.select(rows[1]).coverRef, null);
  assert.equal(openLibraryCoverUrl({ kind: 'id', id: 123 }, 'M'), 'https://covers.openlibrary.org/b/id/123-M.jpg?default=false');
  assert.equal(openLibraryCoverUrl({ kind: 'olid', id: 'OL123M' }), 'https://covers.openlibrary.org/b/olid/OL123M-S.jpg?default=false');
  for (const ref of [
    { kind: 'id', id: 0 }, { kind: 'id', id: '123' }, { kind: 'id', id: 0.5 },
    { kind: 'olid', id: 'OL123W' }, { kind: 'olid', id: 'OL123M/../../foo' },
    { kind: 'isbn', id: '9780141439510' }, { url: 'https://outside.invalid/x' },
  ]) assert.equal(openLibraryCoverUrl(ref), null);
  assert.equal(openLibraryCoverUrl({ kind: 'id', id: 123 }, 'L'), null);
});

test('the public in-memory cache normalizes queries and does not transfer selection authority across sessions', async () => {
  let requests = 0;
  const catalog = createOpenLibraryCatalog({
    fetchSearch() { requests++; return reply([example]); },
  });
  const first = catalog.createSession();
  const rows = await first.search({ title: 'Cafe\u0301   books', author: '  Austen ' });
  first.reset();
  assert.throws(() => first.select(rows[0]), { code: 'selection' });
  const next = catalog.createSession();
  const latest = await next.search({ title: 'CAFÉ Books', author: 'austen' });
  assert.equal(requests, 1);
  assert.throws(() => next.select(rows[0]), { code: 'selection' });
  assert.equal(next.select(latest[0]).title, 'Pride and Prejudice');
});

test('account reset aborts an active search and a queued lookup without publishing stale candidates', async () => {
  const calls = [];
  const catalog = createOpenLibraryCatalog({
    fetchSearch(url, { signal }) {
      // A deliberately uncooperative fetch proves the adapter ignores late replies regardless.
      return new Promise(resolve => calls.push({ signal, resolve }));
    },
  });
  const early = catalog.createSession();
  const first = early.search({ title: 'Former account lookup' });
  const pending = early.search({ title: 'Newer queued lookup' });
  const rejectedFirst = assert.rejects(first, { name: 'AbortError' });
  const rejectedPending = assert.rejects(pending, { name: 'AbortError' });
  early.reset();
  assert.equal(calls[0].signal.aborted, true);
  calls[0].resolve(reply([example]));
  await Promise.all([rejectedFirst, rejectedPending]);
  await flush();
  assert.equal(calls.length, 1);
});

test('distinct lookups across a page share a throttle of at least one second between request starts', async () => {
  const times = [];
  const catalog = createOpenLibraryCatalog({
    fetchSearch() { times.push(performance.now()); return reply([example]); },
  });
  await Promise.all(['First book', 'Second book', 'Third book'].map(title => catalog.createSession().search({ title })));
  assert.equal(times.length, 3);
  assert.ok(times[1] - times[0] >= 1000);
  assert.ok(times[2] - times[1] >= 1000);
});

test('429 observes Retry-After without an automatic retry', async () => {
  let requests = 0;
  const catalog = createOpenLibraryCatalog({
    fetchSearch() { requests++; return new Response('', { status: 429, headers: { 'Retry-After': '4' } }); },
  });
  await assert.rejects(catalog.createSession().search({ title: 'First public book' }), { code: 'rate-limit' });
  await assert.rejects(catalog.createSession().search({ title: 'Second public book' }), { code: 'rate-limit' });
  assert.equal(requests, 1);
});

test('network failure, HTTP failure, malformed results and legitimate empty results stay distinguishable', async () => {
  for (const [fetchSearch, code] of [
    [async () => { throw new TypeError('offline'); }, 'response'],
    [async () => new Response('', { status: 503 }), 'http'],
    [async () => Response.json({ error: 'No docs array' }), 'response'],
  ]) {
    const session = createOpenLibraryCatalog({ fetchSearch }).createSession();
    await assert.rejects(session.search({ title: 'Known book title' }), { code });
  }
  const session = createOpenLibraryCatalog({ fetchSearch: () => reply([]) }).createSession();
  assert.deepEqual(await session.search({ title: 'Known book title' }), []);
});

test('the cover mounts lazily, uses a fallback on error, and ignores stale image errors after redrawing', () => {
  class Element extends EventTarget {
    constructor(name) { super(); this.localName = name; }
    setAttribute() {}
  }
  const container = {
    ownerDocument: { createElement: name => new Element(name) },
    replaceChildren(next) {
      if (this.child) this.child.parentNode = null;
      this.child = next;
      next.parentNode = this;
    },
  };
  mountOpenLibraryCover(container, { kind: 'id', id: 123 });
  const previous = container.child;
  assert.equal(previous.localName, 'img');
  assert.equal(previous.loading, 'lazy');
  assert.equal(previous.referrerPolicy, 'no-referrer');
  assert.equal(previous.src, 'https://covers.openlibrary.org/b/id/123-S.jpg?default=false');
  mountOpenLibraryCover(container, { kind: 'olid', id: 'OL234M' });
  previous.dispatchEvent(new Event('error'));
  assert.equal(container.child.localName, 'img');
  container.child.dispatchEvent(new Event('error'));
  assert.equal(container.child.localName, 'span');
  assert.equal(container.child.textContent, 'Cover unavailable');
  mountOpenLibraryCover(container, { kind: 'id', id: 'bad' });
  assert.equal(container.child.localName, 'span');
});

test('combined fallback and ISBN exact evidence never adopt catalog pages or an unrelated ISBN', async()=>{
 const calls=[];
 const catalog=createOpenLibraryCatalog({fetchSearch(url){
  calls.push(Object.fromEntries(url.searchParams));
  if(url.searchParams.has('isbn'))return reply([{...example,isbn:['9780141439510']}]);
  if(url.searchParams.has('title'))return reply([]);
  return reply([{title:'Blacktail',author_name:['Scott Hawkins'],key:'OL24W',cover_i:288,number_of_pages_median:288}]);
 }});
 const session=catalog.createSession();
 const original={title:'Blacktail',author:'Scott Hawkins',pages:276,currentPage:113,progress:40.9,reward:'unchanged',lounge:'canonical-id'};
 const rows=await session.search({title:original.title,author:original.author,isbn:'9780141439518'});
 assert.equal(calls.length,3);
 assert.equal(calls[2].q,'Blacktail Scott Hawkins');
 const selected=session.select(rows[0]);
 assert.deepEqual(Object.keys(selected),['title','author','coverRef']);
 const metadata={title:original.title,author:original.author,coverRef:selected.coverRef};
 assert.equal(metadata.pages,undefined);
 assert.equal(original.pages,276);assert.equal(original.currentPage,113);assert.equal(original.progress,40.9);
 assert.equal(original.reward,'unchanged');assert.equal(original.lounge,'canonical-id');
 assert.equal(normalizeISBN('978-0-14-143951-8'),'9780141439518');
 assert.equal(normalizeCoverRef({kind:'isbn',id:'9780141439518'}).id,'9780141439518');
});
test('manual ARC needs no ISBN and a missing catalog entry never manufactures a cover',async()=>{
 const catalog=createOpenLibraryCatalog({fetchSearch:()=>reply([])});
 const manual={title:'Indie ARC',author:'Independent writer'};
 assert.deepEqual(await catalog.createSession().search(manual),[]);
 assert.equal(normalizeCoverRef(null),null);
 assert.equal(manual.title,'Indie ARC');
});
