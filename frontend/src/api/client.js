// ตัวเรียก API กลางของทั้งแอป (ADR-0004, ADR-0005)
// - ส่ง cookie ทุกครั้ง เพราะใช้ Laravel Sanctum แบบ SPA (ADR-0003)
// - ขอ CSRF cookie ก่อนคำขอที่แก้ข้อมูลครั้งแรก
// - แปลง error ทุกแบบให้อยู่ในรูป { status, message, code, errors } เพื่อให้ทุกหน้าจัดการเหมือนกัน

const API_URL = import.meta.env.VITE_API_URL || '/api'
const UNSAFE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE']

let csrfReady = false

function readCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

async function ensureCsrfCookie() {
  if (csrfReady && readCookie('XSRF-TOKEN')) return
  await fetch('/sanctum/csrf-cookie', { credentials: 'include' })
  csrfReady = true
}

export class ApiError extends Error {
  constructor({ status, message, code, errors }) {
    super(message)
    this.status = status
    this.code = code
    this.errors = errors || {}
  }
}

export async function apiRequest(path, { method = 'GET', body, headers = {} } = {}) {
  const upper = method.toUpperCase()
  if (UNSAFE_METHODS.includes(upper)) await ensureCsrfCookie()

  const isForm = body instanceof FormData
  const response = await fetch(`${API_URL}${path}`, {
    method: upper,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      ...(readCookie('XSRF-TOKEN') ? { 'X-XSRF-TOKEN': readCookie('XSRF-TOKEN') } : {}),
      ...headers,
    },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  })

  if (response.status === 204) return null
  const data = await response.json().catch(() => null)

  if (!response.ok) {
    if (response.status === 419) csrfReady = false
    // 502–504 มาจาก proxy (Vite หรือ NGINX) เมื่อ Laravel ไม่ได้ทำงาน จึงไม่มี JSON ตาม ADR-0004
    const backendDown = [502, 503, 504].includes(response.status) && !data
    throw new ApiError({
      status: response.status,
      message:
        data?.message ||
        (backendDown
          ? 'ระบบหลังบ้านไม่ได้ทำงาน กรุณาตรวจสอบว่าเปิด Laravel (php artisan serve) แล้ว'
          : 'ระบบไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง'),
      code: data?.code || (backendDown ? 'BACKEND_UNAVAILABLE' : 'UNKNOWN_ERROR'),
      errors: data?.errors,
    })
  }
  return data
}

export const api = {
  get: (path) => apiRequest(path),
  post: (path, body) => apiRequest(path, { method: 'POST', body }),
  put: (path, body) => apiRequest(path, { method: 'PUT', body }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
  delete: (path) => apiRequest(path, { method: 'DELETE' }),
}
