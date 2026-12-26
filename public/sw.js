// Offline support: the app shell and built files are cached; data (Supabase) always goes to the network.
const CACHE = 'union-app-v5';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/logo.svg', '/favicon.svg', '/theme.js', '/icon-192.png'];
// Filled in at build time with every built JS/CSS file (see vite.config.ts).
const PRECACHE = [];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...SHELL, ...PRECACHE])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase and other APIs: never cached

  // Pages: try the network first so a new version shows up at once; offline, use the cached shell.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // Keep the last good shell: an error page (e.g. a 503) must not replace it.
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/index.html', copy));
            return res;
          }
          return caches.match('/index.html').then((hit) => hit || res);
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }

  // Built files have a hash in their name and never change: cache first.
  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname) || /\.(png|svg|jpg|webp)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req, { ignoreVary: true }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

// Notifications sent by the server (supabase/functions/push). iPhones stop a site that receives one without showing it.
self.addEventListener('push', (e) => {
  let n = {};
  try {
    n = e.data.json();
  } catch {
    // shown with the default text below
  }
  e.waitUntil(
    Promise.all([
      self.registration.showNotification(n.title || 'اتحاد الشاغلين', {
        body: n.body || 'فيه جديد في عمارتك.',
        icon: '/icon-192.png',
        badge: '/badge-96.png',
        lang: 'ar',
        dir: 'rtl',
        tag: n.tag || undefined,
        data: { url: n.url || '/' },
      }),
      self.navigator.setAppBadge?.().catch(() => {}),
      // Open pages refresh their list.
      self.clients.matchAll({ type: 'window' }).then((pages) => pages.forEach((p) => p.postMessage('push'))),
    ]),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((pages) => {
      const open = pages.find((p) => !new URL(p.url).pathname.startsWith('/demo'));
      if (!open) return self.clients.openWindow(url);
      return open
        .focus()
        .then((p) => p.navigate(url))
        .catch(() => self.clients.openWindow(url));
    }),
  );
});
