const prefix = 'golf-2027-' + encodeURIComponent(self.registration.scope) + '-';
const version = prefix + '5';
const assets = ['./','index.html','style.css','app.js','scene.webp','box.webp',
  'brush.ttf','manifest.webmanifest','180.png','192.png','512.png','OFL.txt'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(version).then(cache => cache.addAll(assets.map(path => new Request(path,{cache:'reload'}))))
));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== version) await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).pathname.endsWith('.zip')) return;
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(version);
    return await cache.match(e.request,{ignoreSearch:true}) || fetch(e.request);
  })());
});
