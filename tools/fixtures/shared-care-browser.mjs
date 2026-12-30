// Routed only by check_shared_care_browser.py. No SDK or production requests.
const auth = {
  onAuthStateChanged(callback){return onAuthStateChanged(this,callback)},
  get currentUser() {
    const uid = sessionStorage.getItem('fixtureUID');
    return uid ? {uid, email: uid + '@fixture.test', metadata: {}, providerData: []} : null;
  }
};
const authListeners = new Set();
export const initializeApp = () => ({});
export const getApp = initializeApp;
export const getAuth = () => auth;
export const getFirestore = () => ({});
export function onAuthStateChanged(_auth, callback) {
  authListeners.add(callback);
  queueMicrotask(() => callback(auth.currentUser));
  return () => authListeners.delete(callback);
}
export const getRedirectResult = async () => null;
export async function signInWithEmailAndPassword(_auth, email) {
  sessionStorage.setItem('fixtureUID', email.split('@')[0]);
  for (const callback of authListeners) callback(auth.currentUser);
}
export async function signOut() {
  sessionStorage.removeItem('fixtureUID');
  for (const callback of authListeners) callback(null);
}
export const createUserWithEmailAndPassword = signInWithEmailAndPassword;
export const signInWithPopup = async () => {};
export const signInWithRedirect = signInWithPopup;
export const sendPasswordResetEmail = signInWithPopup;
export const updateProfile = signInWithPopup;
export class GoogleAuthProvider {}

export const doc = (_db, ...parts) => parts.join('/');
export const collection = doc;
export const where = (...parts) => parts;
export const query = (path, ...conditions) => ({path, conditions});
export const orderBy = () => [];
export const limit = orderBy;
export const arrayUnion = (...values) => values;
export const serverTimestamp = () => Date.now();

const snapshot = (data, ref) => ({
  id: ref.split('/').at(-1), ref,
  data: () => data ?? undefined, exists: () => data != null,
  metadata: {fromCache: false}
});
export const getDoc = async ref => snapshot(await window.fixtureStore('get', ref), ref);
export async function getDocs(ref) {
  return {docs: (await window.fixtureStore('query', ref)).map(([path, data]) => snapshot(data, path))};
}
export const setDoc = (ref, data, options) => window.fixtureStore('set', [ref, data, options?.merge ?? false]);
export const updateDoc = (ref, data) => setDoc(ref, data, {merge: true});
export const addDoc = async () => {};
export const deleteDoc = async ref => window.fixtureStore('delete', ref);
export function writeBatch() {
  const operations = [];
  return {update: (ref, data) => operations.push(() => updateDoc(ref, data)),
    commit: () => Promise.all(operations.map(write => write()))};
}

export function onSnapshot(ref, options, draw, fail) {
  if (typeof options === 'function') {
    fail = draw;
    draw = options;
  }
  let last, stopped = false;
  const tick = async () => {
    try {
      const next = typeof ref === 'string' ? await getDoc(ref) : await getDocs(ref);
      if (stopped) return;
      const encoded = JSON.stringify(typeof ref === 'string' ? next.data() : next.docs.map(d => [d.id, d.data()]));
      if (encoded !== last) {
        last = encoded;
        draw(next);
      }
    } catch (error) {
      if (!stopped) fail?.(error);
    }
  };
  // Firebase lives outside this fixture. Polling only emulates the transport's notifications.
  const clock = setInterval(tick, 60);
  tick();
  return () => {stopped = true;clearInterval(clock);};
}

export async function runTransaction(_db, operation) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const reads = [], changes = [];
    const result = await operation({
      async get(ref) {
        const {version, data} = await window.fixtureStore('read', {ref, prior: reads.map(read => read[0])});
        reads.push([ref, version]);
        return snapshot(data, ref);
      },
      set(ref, data, options) {changes.push([ref, data, options?.merge ?? false]);}
    });
    if (await window.fixtureStore('commit', {reads, changes})) return result;
  }
  throw Error('Fixture transaction exhausted its retries.');
}

// Invitation transactions are exercised in the official browser emulator test.
export class FieldPath {}
export const deleteField = () => undefined;
export const getDocFromServer = getDoc;

export const getDocsFromServer = getDocs;

export const startAfter = orderBy;
