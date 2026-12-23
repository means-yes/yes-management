import { useEffect, useState } from 'react'
import { loadAvatarImage } from '../../api/avatars.js'
import { useAvatarEntry } from '../../contexts/avatarContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { getNameInitial } from '../../utils/employeeName.js'
import './common.css'

/**
 * รูปโปรไฟล์วงกลมหน้าชื่อพนักงาน ใช้ทุกที่ที่มีชื่อพนักงาน (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 * ยังไม่ตั้งรูปหรือโหลดรูปไม่ได้ = อักษรตัวแรกของชื่อตามภาษาที่เลือก ไม่รวมคำนำหน้า
 * ระบุ employeeId (รหัสแถวพนักงาน ไม่ใช่ id บัญชี) หรือ code · src ใช้เมื่อ API ส่งรูปมาเอง (เช่น กระดานข้อเสนอแนะ)
 * size: md = หน้าชื่อในตาราง · sm = หน้าชื่อในบรรทัดข้อความ · fill = เต็มกรอบที่ครอบอยู่
 */
export default function EmployeeAvatar({ employeeId, code, name, src, size = 'md' }) {
  const { lang } = useLang()
  const entry = useAvatarEntry(employeeId, code)
  const url = src || entry?.avatar_url || ''
  const [image, setImage] = useState({ url: '', src: '' })

  useEffect(() => {
    if (!url) return undefined
    let cancelled = false
    loadAvatarImage(url)
      .then((loaded) => {
        if (!cancelled) setImage({ url, src: loaded })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [url])

  const names = [entry?.first_name_th, entry?.first_name_en]
  if (lang === 'en') names.reverse()
  const firstName = names.find((n) => n?.trim()) || name

  return (
    <span className={`avatar emp-avatar emp-avatar--${size}`} aria-hidden="true">
      {url && image.url === url ? <img src={image.src} alt="" /> : getNameInitial(firstName)}
    </span>
  )
}
