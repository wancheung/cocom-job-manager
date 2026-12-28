// Service worker - mạng ưu tiên: luôn lấy bản mới nhất, chỉ dùng cache khi offline
const CACHE = 'cocom-jm-v3';
const ASSETS = ['/', '/index.html', '/style.css', '/app.js', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('push', e => {
  let data = { title: 'COCOM Job Manager', body: 'Bạn có cập nhật mới' };
  try { data = e.data.json(); } catch (err) { try { data.body = e.data.text(); } catch (e2) {} }
  e.waitUntil(self.registration.showNotification(data.title || 'COCOM Job Manager', {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    vibrate: [200, 100, 200]
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.includes(location.origin)) return c.focus();
    return self.clients.openWindow('/');
  }));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return; // API luôn qua mạng
  // Network-first: thử mạng trước, lỗi mới dùng cache (đảm bảo luôn có bản mới)
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && url.origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || caches.match('/')))
  );
});
