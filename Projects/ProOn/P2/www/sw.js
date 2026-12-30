const C = 'kwh-test-1';
const FILES = ['./','index.html','css/style.css','js/app.js','data/config.json','data/weather-codes.json','manifest.json','icon.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES))));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return; // APIs go to network
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
