import { useEffect, useId, useRef } from 'react'

/**
 * Pop up ฟอร์มเพิ่ม / แก้ไขของหน้าองค์กร (18 ธ.ค. 2569 · แทนกล่องฟอร์มในหน้า)
 * ใช้สไตล์เดียวกับ ConfirmDialog (dialog-backdrop / dialog-panel)
 * - size: 'md' = ฟอร์มทั่วไป (กว้างสูงสุด 640px) · 'xl' = ฟอร์มคู่แผนที่ของจุด Check-in
 * - busy: ระหว่างบันทึกปิดด้วยพื้นหลังหรือ Escape ไม่ได้
 * - ปิดด้วยพื้นหลังเฉพาะเมื่อกดและปล่อยเมาส์บนพื้นหลังทั้งคู่ ลากเลือกข้อความออกนอกกรอบจึงไม่ปิด
 */
export default function OrgFormDialog({ open, title, description, size = 'md', busy = false, onClose, children }) {
  if (!open) return null
  return (
    <OrgFormDialogContent title={title} description={description} size={size} busy={busy} onClose={onClose}>
      {children}
    </OrgFormDialogContent>
  )
}

function OrgFormDialogContent({ title, description, size, busy, onClose, children }) {
  const titleId = useId()
  const panelRef = useRef(null)
  const pressedOnBackdropRef = useRef(false)
  const busyRef = useRef(busy)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    busyRef.current = busy
    onCloseRef.current = onClose
  }, [busy, onClose])

  useEffect(() => {
    // โฟกัสช่องแรกของฟอร์มเมื่อเปิด
    panelRef.current?.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea')?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busyRef.current) onCloseRef.current?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        pressedOnBackdropRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        const pressedOnBackdrop = pressedOnBackdropRef.current
        pressedOnBackdropRef.current = false
        if (pressedOnBackdrop && event.target === event.currentTarget && !busy) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        className={`dialog-panel org-dialog org-dialog--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className="dialog-panel__title">
          {title}
        </h2>
        {description && <p className="dialog-panel__description">{description}</p>}
        {children}
      </div>
    </div>
  )
}
