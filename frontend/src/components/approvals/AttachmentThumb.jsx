import { useEffect, useState } from 'react'
import { fetchAttachment, openAttachment } from '../../api/approvals.js'

/**
 * รูปหลักฐานในรายละเอียดคำขอ กรอบขนาดเท่ากันทุกรูป (ผู้ใช้สั่ง 24 ธ.ค. 2569) กดเพื่อเปิดรูปเต็มในแท็บใหม่
 * โหลดรูปไม่สำเร็จจะแสดงชื่อไฟล์แทน เพื่อให้ยังกดเปิดได้
 * ผู้เรียกต้องใส่ key เป็น id ของไฟล์ เพื่อไม่ให้รูปของคำขอก่อนหน้าค้าง
 */
export default function AttachmentThumb({ attachment, onError }) {
  const { id, name } = attachment
  const [src, setSrc] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let url = null
    fetchAttachment(id, { signal: controller.signal })
      .then((blob) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])

  return (
    <button
      type="button"
      className="apr-thumb"
      title={name}
      aria-label={name}
      aria-busy={!src && !failed}
      onClick={() => openAttachment(id).catch(onError)}
    >
      {failed && <span className="att-attachment__name">{name}</span>}
      {src && !failed && <img src={src} alt="" onError={() => setFailed(true)} />}
    </button>
  )
}
