import { useEffect, useRef } from 'react'

/**
 * เรียก refresh ซ้ำเมื่อผู้ใช้กลับมาที่แท็บหรือหน้าต่าง และทุก intervalMs ขณะที่แท็บแสดงอยู่
 * ใช้กับหน้าภาพรวม (Dashboard, หน้าแรก) เพื่อให้สถานะวันนี้ตามทันการลงเวลาจากหน้าอื่นหรือแท็บอื่น
 * ไม่เรียกขณะแท็บถูกซ่อน เพื่อไม่ยิง API โดยไม่มีผู้ดู
 */
export default function useAutoRefresh(refresh, intervalMs = 60000) {
  const refreshRef = useRef(refresh)

  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  useEffect(() => {
    // กลับมาที่แท็บจะเกิดทั้ง focus และ visibilitychange จึงเว้นอย่างน้อย 5 วินาทีเพื่อไม่ยิงซ้ำ
    let lastRun = Date.now()
    const run = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRun < 5000) return
      lastRun = Date.now()
      refreshRef.current?.()
    }
    const timer = setInterval(run, intervalMs)
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [intervalMs])
}
