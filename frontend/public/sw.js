// Lightweight Service Worker — Yes Attendance
// กฎความปลอดภัย: ห้ามแคช /api/*, /sanctum/* และทุกคำขอที่ไม่ใช่ GET เด็ดขาด (Network-only เสมอ)

const CACHE_PREFIX = 'yes-attendance-'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // ห้ามแคช API และ Sanctum cookie/CSRF เด็ดขาด
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/sanctum/')) {
    return
  }

  // Lightweight passthrough: ปล่อยผ่านไป network เสมอเพื่อไม่ให้ได้หน้า/ข้อมูลเก่าหลัง deploy
  event.respondWith(fetch(request))
})
