import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// หน้าแยกไฟล์ (code splitting): หลัง deploy ใหม่ ไฟล์ของเวอร์ชันเก่าที่แท็บค้างไว้อ้างถึงจะไม่มีแล้ว
// รีเฟรชหน้า 1 ครั้งเพื่อโหลดเวอร์ชันใหม่ · จำเวลาไว้กันรีเฟรชวนซ้ำถ้าไฟล์หายจริง
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('chunk-reload-at') || 0)
  if (Date.now() - last < 10000) return
  event.preventDefault()
  sessionStorage.setItem('chunk-reload-at', String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// ลงทะเบียน Lightweight Service Worker เพื่อให้ติดตั้งเป็น PWA ได้ (ไม่แคช /api/* และ /sanctum/*)
if (
  'serviceWorker' in navigator &&
  (import.meta.env.PROD || ['localhost', '127.0.0.1'].includes(window.location.hostname))
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
  })
}
