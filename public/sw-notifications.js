// Service Worker extension for Ikirezi App home-screen & desktop notifications + icon badge
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const action = event.action || 'open';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'IKIREZI_NOTIFICATION_CLICK',
            action,
            data,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        const params = new URLSearchParams();
        if (data.type === 'message' && data.actorId) {
          params.set('chat', String(data.actorId));
        } else if ((data.type === 'like' || data.type === 'comment') && data.postId) {
          params.set('post', String(data.postId));
        } else if (data.type === 'announcement') {
          params.set('tab', 'notifications');
        }
        const qs = params.toString();
        return self.clients.openWindow(qs ? `/?${qs}` : '/');
      }
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Ikirezi App', body: event.data ? event.data.text() : 'New update' };
  }
  const title = payload.title || 'Ikirezi App';
  const body = payload.body || 'You have a new message on Ikirezi App.';
  const count = Number(payload.badgeCount || 0);

  const tasks = [
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag || 'ikirezi_push',
      renotify: true,
      data: payload.data || {},
    }).catch(() => {}),
  ];

  try {
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      const p = count > 0 ? self.navigator.setAppBadge(count) : self.navigator.setAppBadge();
      if (p && typeof p.catch === 'function') tasks.push(p.catch(() => {}));
    }
  } catch {
    // Ignore unsupported badging API
  }

  event.waitUntil(Promise.all(tasks));
});
