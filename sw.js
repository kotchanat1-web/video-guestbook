// เก็บตัวแอปไว้ในเครื่อง ให้เปิดได้โดยไม่ต้องมีเน็ต
// แก้ไฟล์ใดก็ตามในแอปแล้ว ต้องเปลี่ยนเลขเวอร์ชันนี้ด้วย iPad ถึงจะโหลดของใหม่
const VERSION = 'guestbook-v13';
const FILES = [
  './', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/cloud.js', 'js/db.js', 'js/hook.js', 'js/media.js', 'js/qr.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting())); // ไม่ต้องรอปิดทุกแท็บ เปิดใหม่หรือรีเฟรชก็ได้ของใหม่เลย
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('guestbook-') && key !== VERSION) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const key = event.request.mode === 'navigate' ? './' : event.request;
    return (await cache.match(key)) ?? fetch(event.request);
  })());
});
