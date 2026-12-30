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
async function run(store, mode, fn, key) {
  const tx = (await db()).transaction(store, mode);
  const req = fn(tx.objectStore(store));
  return new Promise((ok, no) => {
    tx.oncomplete = () => {
      if (mode === 'readwrite' && (store !== 'kv' && store !== 'jobs' || ['sounds', 'settings'].includes(key))) changes.dispatchEvent(new Event('change'));
      ok(req.result);
    };
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
export const get = (s, k) => run(s, 'readonly', o => o.get(k));
export const all = s => run(s, 'readonly', o => o.getAll());
export const keysOf = s => run(s, 'readonly', o => o.getAllKeys());
export const put = (s, k, v) => run(s, 'readwrite', o => o.put(v, k), k);
export const del = (s, k) => run(s, 'readwrite', o => o.delete(k));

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
