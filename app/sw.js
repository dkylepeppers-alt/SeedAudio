// Makes the app installable and usable offline. Never touches provider requests.
const SHELL = 'shell-__VERSION__', DEMOS = 'demos';
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(__FILES__.map(f => new Request(f, {cache: 'reload'})))));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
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
