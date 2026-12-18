// เก็บตัวแอปไว้ในเครื่อง ให้เปิดได้โดยไม่ต้องมีเน็ต
// มีเน็ตจะโหลดของใหม่เองทุกครั้ง แต่เปลี่ยนเลขนี้ทุกครั้งที่แก้ เพื่อให้หน้าที่เปิดค้างไว้รู้ว่ามีเวอร์ชันใหม่
const VERSION = 'guestbook-v22';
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

// มีเน็ต: เอาของใหม่จากเว็บก่อน (เปิดลิงก์แล้วได้เวอร์ชันล่าสุดเสมอ) แล้วเก็บไว้
// ไม่มีเน็ตหรือเน็ตช้าเกิน 4 วินาที: ใช้ตัวที่เก็บไว้ในเครื่อง
const APP_FILES = new Set(FILES.map((f) => new URL(f, self.registration.scope).href));
const NET_TIMEOUT = 4000;

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  const navigate = event.request.mode === 'navigate';
  const target = navigate ? new URL('./', self.registration.scope).href : url.origin + url.pathname;
  if (!navigate && !APP_FILES.has(target)) return; // วิดีโอและไฟล์อื่น ปล่อยให้เบราว์เซอร์จัดการเอง
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const response = await Promise.race([
        fetch(target, { cache: 'no-cache', credentials: 'same-origin' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), NET_TIMEOUT)),
      ]);
      if (response.ok) await cache.put(target, response.clone());
      return response;
    } catch {
      return (await cache.match(target)) ?? Response.error();
    }
  })());
});
