// Emberlane offline helper: the page always comes from the network when online (so updates show at once);
// models and pictures are served from cache and refreshed in the background.
const C = 'emberlane-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.indexOf('/emberlane/go') >= 0) return; // invite page: never cached as the game's offline page
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' }).then(n => { const c = n.clone(); caches.open(C).then(x => x.put('./', c)); return n; })
      .catch(() => caches.match('./')));
    return;
  }
  if (/\.(glb|jpg|png)$/.test(u.pathname)) {
    e.respondWith(caches.open(C).then(x => x.match(r).then(hit => {
      const net = fetch(r).then(n => { if (n.ok) x.put(r, n.clone()); return n; }).catch(() => hit);
      return hit || net;
    })));
  }
});
