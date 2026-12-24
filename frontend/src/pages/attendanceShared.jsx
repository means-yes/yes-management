// คอมโพเนนต์ที่หน้าลงเวลา (ส่วนตัว) และหน้าการลงเวลาของพนักงาน (ผู้ดูแล) ใช้ร่วมกัน · Feature 4
import { StatusBadge, Toast as CommonToast } from '../components/common/index.js'
import { useLang } from '../contexts/languageContextValue.js'
import './attendance.css'

const STATUS_VARIANTS = { on_time: 'success', late: 'warning', absent_half_morning: 'orange', leave_half_morning: 'info' }
const CORRECTION_VARIANTS = { pending: 'info', approved: 'success', rejected: 'danger' }

export function AttendanceStatusBadge({ row }) {
  const { t } = useLang()
  if (!row?.status) return <StatusBadge variant="neutral" label={t('attendance.status.noRecord')} />
  // ชื่อสถานะตามภาษาที่เลือก (attendance.status.<status>)
  const label = STATUS_VARIANTS[row.status] ? t(`attendance.status.${row.status}`) : row.status
  if (row.is_exempt) return <StatusBadge variant="info" label={t('attendance.status.exemptSuffix', { label })} />
  return <StatusBadge variant={STATUS_VARIANTS[row.status] ?? 'neutral'} label={label} />
}

export function CorrectionBadge({ status }) {
  const { t } = useLang()
  const label = CORRECTION_VARIANTS[status] ? t(`attendance.correctionStatus.${status}`) : status
  return <StatusBadge variant={CORRECTION_VARIANTS[status] ?? 'neutral'} label={label} />
}

export function Toast({ toast, onClose }) {
  const { t } = useLang()
  if (!toast) return null
  const variant = toast.type === 'error' ? 'danger' : (toast.type || 'success')
  return (
    <CommonToast
      message={toast.message}
      variant={variant}
      onClose={onClose}
      closeLabel={t('attendance.closeToast')}
    />
  )
}

export function Kpi({ label, value, hint, tone = 'neutral' }) {
  return (
    <div className={`att-kpi att-kpi--${tone}`}>
      <span className="att-kpi__label">{label}</span>
      <span className="att-kpi__value">{value}</span>
      {hint && <span className="att-kpi__hint">{hint}</span>}
    </div>
  )
}
