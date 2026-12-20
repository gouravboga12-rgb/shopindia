/* ShopIndia Vendor Web Push Service Worker (W3C Push API — zero Firebase) */

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (_) {
      try {
        payload = { body: event.data.text() };
      } catch (__) {
        payload = {};
      }
    }
  }

  const title = payload.title || 'New Order Received — ShopIndia';
  const body = payload.body || 'Tap to view and fulfill your order.';
  const tag = payload.tag || 'vendor-order-alert';
  const url = payload.url || '/vendor?tab=orders';
  const orderId = payload.orderId || null;

  const options = {
    body,
    icon: '/logo.png?v=2',
    badge: '/favicon.png?v=2',
    tag,
    renotify: true,
    requireInteraction: true,
    vibrate: [250, 100, 250, 100, 350],
    data: { url, orderId },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/vendor?tab=orders';
  const orderId = data.orderId || null;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.pathname.startsWith('/vendor')) {
            if ('focus' in client) client.focus();
            client.postMessage({ type: 'OPEN_VENDOR_ORDERS', orderId });
            return;
          }
        } catch (_) {}
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
