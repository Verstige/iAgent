const CACHE = 'iagent-reference-v1';
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache=>cache.add('/offline-reference.html'))); self.skipWaiting(); });
self.addEventListener('activate', event => { event.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('iagent-reference-')&&k!==CACHE).map(k=>caches.delete(k)))),self.clients.claim()])); });
self.addEventListener('fetch', event => {
  if(event.request.method!=='GET' || new URL(event.request.url).origin!==self.location.origin) return;
  if(event.request.mode==='navigate') event.respondWith(fetch(event.request).catch(()=>caches.match('/offline-reference.html')));
});
