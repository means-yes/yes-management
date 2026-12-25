import { useEffect } from 'react'

let lockCount = 0
let prevBodyOverflow = ''
let prevHtmlOverflow = ''

/**
 * ล็อกการเลื่อนพื้นหลัง (body/html) ระหว่างเปิด Popup/Modal
 * ใช้ตัวนับ lockCount เพื่อรองรับกรณีเปิด Modal ซ้อนกันหลายชั้นโดยไม่ปลดล็อกก่อนเวลา
 */
export default function useBodyScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined

    if (lockCount === 0) {
      prevBodyOverflow = document.body.style.overflow
      prevHtmlOverflow = document.documentElement.style.overflow
      // ใช้ overflow: clip แทน hidden เพื่อล็อกการเลื่อนโดยไม่ทำลาย position: sticky ของ .app-sidebar
      document.body.style.overflow = 'clip'
      document.documentElement.style.overflow = 'clip'
    }
    lockCount += 1

    return () => {
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) {
        document.body.style.overflow = prevBodyOverflow
        document.documentElement.style.overflow = prevHtmlOverflow
      }
    }
  }, [active])
}
