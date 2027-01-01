// On-device storage. Books and audio in IndexedDB, API keys encrypted.
let opening;
const db = () => opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('seed-audiobook', 1);
  r.onupgradeneeded = () => ['kv', 'books', 'jobs', 'audio'].forEach(s => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
// Automatic saving listens here for anything worth keeping.
export const changes = new EventTarget();
// Other tabs hear what was saved here.
const wire = 'BroadcastChannel' in globalThis ? new BroadcastChannel('audiobook-studio') : null;
export const others = fn => { if (wire) wire.onmessage = e => fn(e.data); };
function saved(list, gone) {
  if (list.some(([s, k]) => s !== 'kv' && s !== 'jobs' || ['sounds', 'settings'].includes(k))) changes.dispatchEvent(new Event('change'));
  for (const [store, key] of list) if (store !== 'jobs') wire?.postMessage({store, key, gone});
}

// ---------- two tabs, one book ----------
// What every tab keeps in memory and writes as a whole. A tab that fell behind must not undo what another one saved,
// so each save looks at what is there now and brings in whatever changed since this tab last saw it.
const shared = (s, k) => s === 'books' || s === 'kv' && ['settings', 'sounds', 'spent', 'draft', 'places'].includes(k);
const seen = new Map(), slot = (s, k) => s + ' ' + k;
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  // A field that is undefined is the same as one that is missing.
  return Array.isArray(a) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => same(a[k], b[k]));
}
// What tells the entries of a list apart, or null when they can only be taken together.
function names(list) {
  let breaks = 0;
  const ids = list.map(x => typeof x === 'string' ? x : x?.id ?? x?.key ?? x?.file ?? x?.name ?? (x?.break != null ? 'break ' + breaks++ : null));
  return ids.every(x => x != null) && new Set(ids).size === ids.length ? ids : null;
}
const sameModel = (a, b) => ['type', 'base', 'model'].every(k => a[k] === b[k]);
// Changes `mine` in place, as the screens hold on to its parts. Where both sides changed the same thing, the latest save counts. Costs add up.
export function merge(was, mine, now, sum = false) {
  // A chosen model and its service belong together, so they are never mixed.
  if (plain(mine) && plain(now) && 'base' in mine && 'base' in now && !sameModel(mine, now)) return plain(was) && sameModel(mine, was) ? now : mine;
  if (plain(mine) && plain(now)) {
    for (const k of new Set([...Object.keys(mine), ...Object.keys(now)])) {
      const x = merge(was?.[k], mine[k], now[k], sum || k === 'spent');
      if (x === undefined) delete mine[k]; else mine[k] = x;
    }
    return mine;
  }
  if (Array.isArray(mine) && Array.isArray(now)) {
    const old = Array.isArray(was) ? was : [], [a, b, c] = [old, mine, now].map(names);
    if (a && b && c) {
      const at = (ids, list) => new Map(ids.map((id, i) => [id, list[i]])), had = at(a, old), here = at(b, mine), there = at(c, now);
      // Gone on one side means gone. New on either side means kept.
      const order = (same(a, b) ? [...c, ...b] : [...b, ...c]).filter(id => here.has(id) && there.has(id) || !had.has(id));
      const all = [...new Set(order)].map(id => !here.has(id) ? there.get(id) : !there.has(id) ? here.get(id) : merge(had.get(id), here.get(id), there.get(id)));
      mine.splice(0, mine.length, ...all);
      return mine;
    }
  }
  if (sum && typeof mine === 'number' && typeof now === 'number') return mine + now - (was || 0);
  return same(mine, was) ? now : mine;
}

async function run(store, mode, fn) {
  const tx = (await db()).transaction(store, mode), req = fn(tx.objectStore(store));
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
export async function get(s, k) {
  const x = await run(s, 'readonly', o => o.get(k));
  // Nothing there counts as seen too: another tab may save the first one.
  if (shared(s, k)) seen.set(slot(s, k), structuredClone(x));
  return x;
}
export async function all(s) {
  const list = await run(s, 'readonly', o => o.getAll());
  if (s === 'books') for (const b of list) seen.set(slot(s, b.id), structuredClone(b));
  return list;
}
export const keysOf = s => run(s, 'readonly', o => o.getAllKeys());
// Saves everything in `list`, as [store, key, value], or nothing at all. `over` replaces what is there, whatever it is.
export async function putAll(list, over = false) {
  const tx = (await db()).transaction([...new Set(list.map(x => x[0]))], 'readwrite'), done = [];
  let wrong = null;
  for (const [s, k, v] of list) {
    const o = tx.objectStore(s), id = slot(s, k);
    if (!shared(s, k)) { o.put(v, k); continue; }
    const q = o.get(k);
    q.onsuccess = () => {
      try {
        const now = q.result, was = seen.get(id);
        if (!over && seen.has(id)) {
          if (now === undefined && was !== undefined && s === 'books') throw Object.assign(Error(`“${v.title}” was deleted in another tab.`), {gone: k});
          if (now !== undefined && !same(now, was)) { seen.set(id, structuredClone(now)); merge(was, v, now); }
        }
        const copy = structuredClone(v);
        o.put(copy, k);
        done.push([id, copy]);
      } catch (e) { wrong = e; tx.abort(); }
    };
  }
  return new Promise((ok, no) => {
    tx.oncomplete = () => { for (const [id, x] of done) seen.set(id, x); saved(list); ok(); };
    tx.onerror = tx.onabort = () => no(wrong || tx.error);
  });
}
export const put = (s, k, v, over) => putAll([[s, k, v]], over);
export async function del(s, k) {
  await run(s, 'readwrite', o => o.delete(k));
  seen.delete(slot(s, k));
  saved([[s, k]], true);
}
// Takes it away only if it is still the one meant, in one step, so another tab cannot put a new one there in between.
export async function delIf(s, k, test) {
  const o = (await db()).transaction(s, 'readwrite').objectStore(s), q = o.get(k);
  return new Promise((ok, no) => {
    q.onsuccess = () => { if (q.result !== undefined && test(q.result)) o.delete(k); };
    o.transaction.oncomplete = () => ok();
    o.transaction.onerror = o.transaction.onabort = () => no(o.transaction.error);
  });
}
// Brings in what another tab saved. Answers whether it is still there.
export async function pull(s, k, mine) {
  const now = await run(s, 'readonly', o => o.get(k)), id = slot(s, k);
  // What was seen stays known, so a late save cannot bring back what another tab deleted.
  if (now === undefined) return false;
  const was = seen.get(id);
  if (!same(now, was)) { seen.set(id, structuredClone(now)); merge(was, mine, now); }
  return true;
}

const text = new TextEncoder();
const rand = n => crypto.getRandomValues(new Uint8Array(n));

async function seal(key, keys) {
  const iv = rand(12);
  return {iv, data: await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, text.encode(JSON.stringify(keys)))};
}
async function open(key, box) {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: box.iv}, key, box.data)));
}
async function deviceKey() {
  let k = await get('kv', 'device-key');
  if (!k) {
    k = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
    await put('kv', 'device-key', k);
  }
  return k;
}
async function passkeyKey(lock) {
  const cred = await navigator.credentials.get({publicKey: {
    challenge: rand(32), userVerification: 'required',
    allowCredentials: [{type: 'public-key', id: lock.id}],
    extensions: {prf: {eval: {first: lock.salt}}},
  }});
  const secret = cred.getClientExtensionResults().prf?.results?.first;
  if (!secret) throw Error('This phone or browser cannot lock keys with a passkey.');
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: lock.salt, info: text.encode('api-keys')},
    base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}

export const vault = {
  keys: {}, lock: null, locked: false, wrap: null,
  async load() {
    this.lock = await get('kv', 'lock') || null;
    const box = await get('kv', 'keys');
    this.locked = !!(this.lock && box);
    if (box && !this.lock) this.keys = await open(await deviceKey(), box).catch(() => ({}));
  },
  async unlock() {
    if (!this.locked) return;
    this.wrap = await passkeyKey(this.lock);
    this.keys = await open(this.wrap, await get('kv', 'keys'));
    this.locked = false;
  },
  async save(keys) {
    await this.unlock();
    this.keys = keys;
    if (this.lock) this.wrap ??= await passkeyKey(this.lock);
    await put('kv', 'keys', await seal(this.lock ? this.wrap : await deviceKey(), keys));
  },
  async setLock(on) {
    await this.unlock();
    if (on === !!this.lock) return;
    let lock = null, wrap = null;
    if (on) {
      const cred = await navigator.credentials.create({publicKey: {
        challenge: rand(32), rp: {name: 'Audiobook Studio'},
        user: {id: rand(16), name: 'Audiobook Studio keys', displayName: 'Audiobook Studio keys'},
        pubKeyCredParams: [{type: 'public-key', alg: -7}, {type: 'public-key', alg: -257}],
        authenticatorSelection: {residentKey: 'preferred', userVerification: 'required'},
        extensions: {prf: {}},
      }});
      lock = {id: cred.rawId, salt: rand(32)};
      wrap = await passkeyKey(lock);
    }
    const box = await seal(on ? wrap : await deviceKey(), this.keys);
    // One transaction, so a crash cannot leave keys paired with the wrong lock.
    await run('kv', 'readwrite', o => { o.put(lock, 'lock'); return o.put(box, 'keys'); });
    this.lock = lock; this.wrap = wrap;
  },
  async forget() {
    await run('kv', 'readwrite', o => { o.delete('lock'); return o.delete('keys'); });
    Object.assign(this, {keys: {}, lock: null, locked: false, wrap: null});
  },
};
