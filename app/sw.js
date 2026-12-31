// Makes the app installable and usable offline. Never touches provider requests.
// Every file of this version with its fingerprint.
const SHELL = 'app-__VERSION__', DEMOS = 'demos', FILES = __FILES__;
const print = async r => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
// A version is taken whole or not at all. Files that did not change come from the version before.
async function fill(cache, [file, want]) {
  const had = await caches.match(file);
  if (had && await print(had) === want) return cache.put(file, had);
  const r = await fetch(`${file}?v=${want.slice(0, 12)}`, {cache: 'reload'});
  if (!r.ok || await print(r) !== want) throw Error(`${file} is not the right version yet`);
  await cache.put(file, r);
}
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(SHELL);
  await Promise.all(Object.entries(FILES).map(f => fill(cache, f)));
  // Apps from before updates could wait do not know how to ask for this one.
  if ((await caches.keys()).some(k => k.startsWith('shell-'))) await self.skipWaiting();
})()));
// The page says when. See update.js.
self.addEventListener('message', e => { if (e.data === 'use') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (/^(shell|app)-/.test(k) && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    if (url.pathname.endsWith('.mp3')) {
      const cache = await caches.open(DEMOS), hit = await cache.match(url.href);
      if (hit) return hit;
      const r = await fetch(url.href);
      if (r.status === 200) await cache.put(url.href, r.clone());
      return r;
    }
    return await (await caches.open(SHELL)).match(e.request, {ignoreSearch: true}) || fetch(e.request);
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window'}).then(c => c[0] ? c[0].focus() : self.clients.openWindow('./')));
});
