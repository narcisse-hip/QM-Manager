// Service Worker QM Manager — PWA & Notifications Push natives (Android & iOS 16.4+ PWA)

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'QM Manager — Nouvelle commande',
    body: 'Une nouvelle commande Shopify vient d’arriver.',
    url: '/?view=shopify',
    tag: 'qm-shopify-order',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    vibrate: [200, 100, 200],
    tag: payload.tag || 'qm-shopify-order',
    renotify: true,
    requireInteraction: false,
    data: {
      url: payload.url || '/?view=shopify',
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/?view=shopify';
  let targetView = 'shopify';
  try {
    const parsed = new URL(targetUrl, self.location.origin);
    targetView = parsed.searchParams.get('view') || 'shopify';
  } catch {
    targetView = 'shopify';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({ type: 'QM_OPEN_VIEW', view: targetView });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
