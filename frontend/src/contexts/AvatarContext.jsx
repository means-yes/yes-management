import { useEffect, useMemo, useState } from 'react'
import { isDevMockEnabled } from '../api/auth.js'
import { clearAvatarImages, listAvatars } from '../api/avatars.js'
import { useAuth } from './authContextValue.js'
import { AvatarContext } from './avatarContextValue.js'

const EMPTY = []

/**
 * โหลดรายการรูปโปรไฟล์ครั้งเดียวหลังเข้าสู่ระบบ ใช้ร่วมกันทุกที่ที่มีชื่อพนักงาน (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 * โหลดใหม่เมื่อเปลี่ยนผู้ใช้หรือผู้ใช้ตั้งรูปใหม่ · โหลดไม่สำเร็จยังแสดงอักษรย่อจากชื่อได้
 */
export function AvatarProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const ownUrl = user?.avatar_url || ''
  const [loaded, setLoaded] = useState({ userId: null, rows: EMPTY })

  useEffect(() => clearAvatarImages, [userId])

  useEffect(() => {
    if (userId === null || isDevMockEnabled) return undefined
    let cancelled = false
    listAvatars()
      .then((res) => {
        if (!cancelled) setLoaded({ userId, rows: Array.isArray(res?.data) ? res.data : EMPTY })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId, ownUrl])

  // ข้อมูลของผู้ใช้คนก่อนต้องไม่แสดงกับผู้ใช้คนใหม่
  const rows = loaded.userId === userId ? loaded.rows : EMPTY
  const value = useMemo(
    () => ({
      byId: new Map(rows.map((r) => [r.employee_id, r])),
      byCode: new Map(rows.map((r) => [r.employee_code, r])),
    }),
    [rows],
  )

  return <AvatarContext.Provider value={value}>{children}</AvatarContext.Provider>
}
