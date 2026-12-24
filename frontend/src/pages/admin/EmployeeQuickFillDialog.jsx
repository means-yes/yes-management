import { useEffect, useId, useRef, useState } from 'react'
import { FormField } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'

/**
 * Pop up วางข้อมูลรวมของฟอร์มเพิ่มพนักงาน (16 ธ.ค. 2569)
 * ใช้สไตล์เดียวกับ ConfirmDialog (dialog-backdrop / dialog-panel) ขนาดกลาง
 * onApply(text) คืนจำนวนช่องที่กรอกได้ · ได้ 0 ช่องแสดงคำแนะนำในหน้าต่างและไม่ปิด
 */
export default function EmployeeQuickFillDialog({ open, onApply, onClose }) {
  if (!open) return null
  return <QuickFillContent onApply={onApply} onClose={onClose} />
}

function QuickFillContent({ onApply, onClose }) {
  const { t } = useLang()
  const titleId = useId()
  const textId = useId()
  const textRef = useRef(null)
  const [text, setText] = useState('')
  const [noMatch, setNoMatch] = useState(false)
  useBodyScrollLock(true)
  // ปิดเมื่อกดและปล่อยเมาส์ที่พื้นหลังเท่านั้น · ลากเลือกข้อความจากในกรอบแล้วปล่อยนอกกรอบต้องไม่ปิด (18 ธ.ค. 2569)
  const pressedOnBackdropRef = useRef(false)

  useEffect(() => {
    textRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  function handleApply() {
    const count = onApply?.(text) ?? 0
    setNoMatch(count === 0)
  }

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
        if (pressedOnBackdrop && event.target === event.currentTarget) onClose?.()
      }}
    >
      <div className="dialog-panel dialog-panel--md" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dialog-panel__head">
          <h2 id={titleId} className="dialog-panel__title">
            {t('employees.createForm.quickFillTitle')}
          </h2>
          <button type="button" className="dialog-panel__close" onClick={onClose} aria-label={t('common.close')}>
            ×
          </button>
        </div>
        <p className="dialog-panel__description">{t('employees.createForm.quickFillHelper')}</p>

        <FormField label={t('employees.createForm.quickFillLabel')} htmlFor={textId}>
          <textarea
            ref={textRef}
            id={textId}
            className="input-control emp-quickfill__text"
            rows={10}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setNoMatch(false)
            }}
            placeholder={t('employees.createForm.quickFillPlaceholder')}
          />
        </FormField>

        {noMatch && (
          <div className="emp-warn-note" role="status">
            {t('employees.createForm.quickFillNone')}
          </div>
        )}

        <div className="dialog-panel__actions">
          <button type="button" className="btn btn-ghost" onClick={() => setText('')} disabled={!text}>
            {t('employees.createForm.quickFillClear')}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleApply} disabled={!text.trim()}>
            {t('employees.createForm.quickFillApply')}
          </button>
        </div>
      </div>
    </div>
  )
}
