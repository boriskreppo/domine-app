// Minimalni Service Worker za PWA instalaciju
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  // Pass-through bez keširanja kako bi real-time Firebase radio normalno
  e.respondWith(fetch(e.request));
});

// Push notifikacije (FCM data poruke)
self.addEventListener('push', (e) => {
  let payload = {};
  try {
    const raw = e.data ? e.data.json() : {};
    payload = raw.data || raw;
  } catch {
    // ignorisemo neispravan payload
  }
  e.waitUntil(
    self.registration.showNotification(payload.title || 'Domine', {
      body: payload.body || '',
      icon: '/icon.png',
      badge: '/icon.png',
      tag: 'domine-game',
      data: { url: payload.url || '/' }
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
