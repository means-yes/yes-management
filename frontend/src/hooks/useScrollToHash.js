import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * เลื่อนไปยังส่วนที่ id ตรงกับ # ใน URL หนึ่งครั้งต่อการเปิดลิงก์ (เช่น /leave#leave-history จากแจ้งเตือนส่วนตัว)
 * ready: ข้อมูลของส่วนที่อยู่เหนือปลายทางโหลดครบแล้ว ตำแหน่งจึงไม่ขยับหลังเลื่อน
 */
export default function useScrollToHash(ready) {
  const { hash, key } = useLocation()
  const doneKey = useRef(null)

  useEffect(() => {
    if (!hash || !ready || doneKey.current === key) return
    const target = document.getElementById(hash.slice(1))
    if (!target) return
    doneKey.current = key
    target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [hash, key, ready])
}
