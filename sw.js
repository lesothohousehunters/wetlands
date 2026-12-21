/* Wetlands Monitoring, Evaluation and Learning: keeps the site usable without internet.
   Data never goes through here: records wait in the page's own storage and are sent by the page. */
const SHELL = 'wetlands-shell-v1', TILES = 'wetlands-tiles-v1', MAX_TILES = 2500;
const CORE = ['./', 'index.html', 'districts.json', 'manifest.json', 'icon-192.png',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const isTile = u => /basemaps\.cartocdn\.com|arcgisonline\.com/.test(u);
async function trim() {
  const c = await caches.open(TILES), ks = await c.keys();
  for (let i = 0; i < ks.length - MAX_TILES; i++) await c.delete(ks[i]);
}
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.url.includes('script.google.com')) return;
  const url = new URL(r.url);
  if (isTile(r.url)) {
    e.respondWith(caches.open(TILES).then(c => c.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok || res.type === 'opaque') { c.put(r, res.clone()); trim(); } return res; }))));
    return;
  }
  if (r.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('districts.json')) {
    // newest page when online, saved copy when offline
    e.respondWith(fetch(r).then(res => { const cp = res.clone(); caches.open(SHELL).then(c => c.put(r.mode === 'navigate' ? 'index.html' : r, cp)); return res; })
      .catch(() => caches.match(r.mode === 'navigate' ? 'index.html' : r).then(m => m || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok && (url.origin === location.origin || url.host === 'cdnjs.cloudflare.com' || url.host.includes('fonts.g'))) { const cp = res.clone(); caches.open(SHELL).then(c => c.put(r, cp)); } return res; })));
});
