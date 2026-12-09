// Feature 4 · ลงเวลาและแก้เวลา (สัญญา API: docs/postman โฟลเดอร์ F04)
import { apiRequest } from './client.js'

// เครื่องมือทดสอบ (ใช้ได้เฉพาะ npm run dev และ Backend APP_ENV=local): เวลาที่ส่งเป็น header X-Dev-Now
// รูปแบบ YYYY-MM-DD HH:mm:ss · null = ใช้เวลาเซิร์ฟเวอร์จริง
let devNow = null

export function setDevNow(value) {
  devNow = import.meta.env.DEV && value ? value : null
}

function call(path, method = 'GET', body) {
  return apiRequest(path, { method, body, headers: devNow ? { 'X-Dev-Now': devNow } : {} })
}

const api = {
  get: (path) => call(path),
  post: (path, body) => call(path, 'POST', body),
}

const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

export const attendanceApi = {
  today: () => api.get('/v1/attendances/today'),
  checkIn: (latitude, longitude) => api.post('/v1/attendances/check-in', { latitude, longitude }),
  checkOut: () => api.post('/v1/attendances/check-out'),
  mine: (params = {}) => api.get(`/v1/attendances/me${qs(params)}`),
  list: (params = {}) => api.get(`/v1/attendances${qs(params)}`),
  exempt: (id, reason) => api.post(`/v1/attendances/${id}/exempt`, { reason }),
  corrections: () => api.get('/v1/time-corrections'),
  requestCorrection: (body) => api.post('/v1/time-corrections', body),
  devResetToday: () => api.post('/v1/dev/attendances/reset-today'),
}

/** ขอพิกัดจากเบราว์เซอร์ (ต้องเปิดผ่าน localhost หรือ https) */
export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('เบราว์เซอร์นี้ไม่รองรับการอ่านตำแหน่ง'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => reject(new Error('ไม่ได้รับอนุญาตให้อ่านตำแหน่ง')),
      { enableHighAccuracy: true, timeout: 10000 },
    )
  })
}
