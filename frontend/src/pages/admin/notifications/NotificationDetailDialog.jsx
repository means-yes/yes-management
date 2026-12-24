import { useEffect, useId, useRef, useState } from 'react'
import { getNotification } from '../../../api/notifications.js'
import { ErrorMessage, LoadingState, StatusBadge } from '../../../components/common/index.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../../hooks/useBodyScrollLock.js'
import { formatDate, formatDateTime } from '../../attendanceFormat.js'

const DATE_KEYS = ['start_date', 'end_date', 'work_date', 'resign_date']
const DATE_TIME_KEYS = ['new_check_in', 'new_check_out']
/** ช่องที่ Backend ส่งเป็นรหัส → กลุ่มคำแปลที่มีอยู่แล้ว */
const CODE_LABELS = {
  period: 'leave.period',
  request_status: 'leave.status',
  asset_request_type: 'assets.requestTypes',
  end_reason: 'employeeOptions.end_reasons',
}

/** รายละเอียดการแจ้งเตือน 1 รายการ: ข้อมูลการส่ง และข้อมูลของเรื่องที่แจ้งจากระบบ (24 ธ.ค. 2569 · test-plan NT15) */
export default function NotificationDetailDialog({ row, statusVariant, reasonText, onClose }) {
  const { t, lang } = useLang()
  const titleId = useId()
  const closeRef = useRef(null)
  const [details, setDetails] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  useBodyScrollLock(true)

  useEffect(() => {
    let cancelled = false
    getNotification(row.id)
      .then((response) => !cancelled && setDetails(response.data.details))
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [row.id, reloadKey])

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  function valueText({ key, value }) {
    if (DATE_KEYS.includes(key)) return formatDate(value)
    if (DATE_TIME_KEYS.includes(key)) return formatDateTime(value)
    if (CODE_LABELS[key]) return t(`${CODE_LABELS[key]}.${value}`)
    if (key === 'leave_type' && lang === 'en') return details.find((item) => item.key === 'leave_type_en')?.value ?? value
    return value
  }

  const delivery = [
    ['event', t('notifications.col.event'), t(`notifications.events.${row.event}`)],
    ['channel', t('notifications.col.channel'), t(`notifications.channels.${row.channel}`)],
    [
      'status',
      t('notifications.col.status'),
      <StatusBadge key="status" variant={statusVariant} label={t(`notifications.statuses.${row.status}`)} />,
    ],
    ['recipient', t('notifications.col.recipient'), row.recipient?.name ?? t('notifications.companyChannel')],
    ...(row.recipient ? [['email', t('notifications.detail.email'), row.recipient.email]] : []),
    ['company', t('notifications.company'), row.company?.name ?? '-'],
    ['queued', t('notifications.detail.queuedAt'), formatDateTime(row.created_at)],
    ['sent', t('notifications.detail.sentAt'), formatDateTime(row.sent_at)],
    ...(reasonText ? [['error', t('notifications.detail.failReason'), reasonText]] : []),
  ]

  const renderGrid = (items) => (
    <div className="diff-meta-grid">
      {items.map(([key, label, value]) => (
        <div key={key} className="diff-meta-item">
          <span className="diff-meta-label">{label}</span>
          <span className="diff-meta-val">{value}</span>
        </div>
      ))}
    </div>
  )

  return (
    <div
      className="diff-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="diff-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="diff-modal__head">
          <h2 id={titleId} className="diff-modal__title">
            {row.subject}
          </h2>
          <button ref={closeRef} type="button" className="dialog-panel__close" onClick={onClose} aria-label={t('common.close')}>
            ×
          </button>
        </div>

        <div className="diff-modal__body">
          {renderGrid(delivery)}
          {error ? (
            <ErrorMessage
              error={error}
              onRetry={() => {
                setError(null)
                setReloadKey((prev) => prev + 1)
              }}
            />
          ) : details === null ? (
            <LoadingState compact />
          ) : (
            details.length > 0 && (
              <section className="notification-detail">
                <h3 className="settings-section-title">{t('notifications.detail.matter')}</h3>
                {renderGrid(
                  details
                    .filter((item) => item.key !== 'leave_type_en')
                    .map((item) => [item.key, t(`notifications.detail.fields.${item.key}`), valueText(item)]),
                )}
              </section>
            )
          )}
        </div>
      </div>
    </div>
  )
}
