import { useEffect, useId } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDateTime } from '../../pages/attendanceFormat.js'
import { EmployeeAvatar, ErrorMessage, InternTag } from '../common/index.js'
import '../../pages/admin/approvals.css'

/**
 * หน้าต่างรายละเอียดคำขอของแผงอนุมัติ (ใบลานักศึกษาฝึกงาน · ออกก่อนเวลา · ลาออก) รูปแบบเดียวกับรายละเอียดใบลาในหน้าอนุมัติ
 * - tone: leave / early / resign = สีกล่องประเภทคำขอ · facts: [{ key, label, value }] · children: หัวข้อย่อยใต้ตารางข้อมูล
 * - closeOnEscape: ปิดไว้ระหว่างเปิดหน้าต่างยืนยันซ้อน เพื่อไม่ให้ Escape ปิดทั้งสองหน้าต่าง
 * - editedAt: เวลาที่ผู้ยื่นแก้คำขอล่าสุด แสดงเฉพาะเมื่อมีค่า (25 ธ.ค. 2569)
 * - title: ชื่อหน้าต่าง (ไม่ระบุ = รายละเอียดคำขอ) · ไม่ส่ง employee = คำขอของตนเอง ไม่แสดงชื่อผู้ยื่น (25 ธ.ค. 2569)
 */
export default function RequestDetailModal({
  title,
  employee,
  submittedText,
  editedAt = null,
  statusBadge,
  tone,
  typeLabel,
  typeName,
  facts,
  error,
  onDismissError,
  closeOnEscape = true,
  onClose,
  actions,
  children,
}) {
  const { t } = useLang()
  const titleId = useId()

  useBodyScrollLock(true)

  useEffect(() => {
    if (!closeOnEscape) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeOnEscape, onClose])

  return (
    <div
      className="apr-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="apr-modal">
        <div className="apr-modal__head">
          <div>
            <h2 id={titleId} className="att-card__title">
              {title || t('approvals.detailTitle')}
            </h2>
            {employee && (
              <>
                <p className="apr-person">
                  <span className="apr-person__name">
                    <EmployeeAvatar employeeId={employee.id} name={employee.name} size="sm" />
                    {employee.name || '-'}
                  </span>
                  <span className="apr-person__code">{employee.employee_code}</span>
                </p>
                <InternTag employeeId={employee.id} />
              </>
            )}
          </div>
          <button
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.close')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {error && (
          <ErrorMessage error={error} title={t('approvals.detailErrorTitle')} showCode onDismiss={onDismissError} />
        )}

        <div className="att-punch">
          <div className="apr-modal__meta">
            <div className="att-cell">
              <span className="att-cell__sub">{submittedText}</span>
              {editedAt && (
                <span className="att-cell__sub">{t('requestEdit.editedAt', { date: formatDateTime(editedAt) })}</span>
              )}
            </div>
            {statusBadge}
          </div>

          <div className={`apr-leave-hero apr-leave-hero--${tone}`}>
            <span className="apr-leave-hero__label">{typeLabel}</span>
            <span className="apr-leave-hero__type">{typeName}</span>
          </div>

          <dl className="apr-leave-facts">
            {facts.map((f) => (
              <div key={f.key} className="apr-leave-facts__row">
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>

          {children}

          {actions && <div className="apr-modal__foot">{actions}</div>}
        </div>
      </div>
    </div>
  )
}

/** หัวข้อย่อยในหน้าต่างรายละเอียด (เหตุผล ไฟล์แนบ ความเห็นผู้อนุมัติ ประวัติ) */
export function RequestDetailSection({ title, children }) {
  return (
    <section className="apr-leave-section">
      <h3 className="apr-leave-section__title">{title}</h3>
      {children}
    </section>
  )
}
