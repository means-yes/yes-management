import { apiRequest } from './client.js'

/** GET /v1/avatars · รูปและชื่อต้นของพนักงานที่ผู้ใช้มองเห็นได้ (test-plan AV5) */
export function listAvatars() {
  return apiRequest('/v1/avatars', { method: 'GET' })
}

/**
 * รูปที่โหลดแล้วเก็บในหน่วยความจำของแท็บเท่านั้น (คีย์ = URL) เพราะ Backend ห้ามเบราว์เซอร์แคชรูปลงเครื่อง
 * รูปเดียวกันที่แสดงหลายที่จึงโหลดครั้งเดียว · ล้างเมื่อเปลี่ยนผู้ใช้หรือออกจากระบบ
 */
const images = new Map()

export function loadAvatarImage(url) {
  if (!images.has(url)) {
    const promise = fetch(url, { credentials: 'include' }).then(async (res) => {
      if (!res.ok) throw new Error(`avatar ${res.status}`)
      return URL.createObjectURL(await res.blob())
    })
    promise.catch(() => images.delete(url))
    images.set(url, promise)
  }
  return images.get(url)
}

export function clearAvatarImages() {
  for (const promise of images.values()) promise.then(URL.revokeObjectURL, () => {})
  images.clear()
}
