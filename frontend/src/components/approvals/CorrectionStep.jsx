import { useLang } from '../../contexts/languageContextValue.js'
import { StatusBadge } from '../common/index.js'

const STEPS = {
  lead: { variant: 'warning', label: 'approvals.intern.stepLead' },
  hr: { variant: 'info', label: 'approvals.intern.stepHr' },
  sa: { variant: 'purple', label: 'approvals.timeCorrection.stepSa' },
}

/**
 * ขั้นอนุมัติของคำขอแก้เวลา 3 ขั้น (24 ธ.ค. 2569): ขั้นที่รออยู่ และผู้ที่อนุมัติขั้นก่อนหน้าแล้ว
 * ใช้ร่วมกันในแผงของ Lead, HR / Admin และหน้ารออนุมัติของ Super admin
 */
export default function CorrectionStep({ row }) {
  const { t } = useLang()
  const step = row.is_open ? STEPS[row.approval_step] : null
  if (!step && !row.lead_approver && !row.hr_approver) return '-'

  return (
    <div className="att-cell">
      {step && (
        <span>
          <StatusBadge variant={step.variant} showDot={false} label={t(step.label)} />
        </span>
      )}
      {row.lead_approver && <span className="att-cell__sub">{t('approvals.intern.leadApprovedBy', { name: row.lead_approver })}</span>}
      {row.hr_approver && <span className="att-cell__sub">{t('approvals.timeCorrection.hrApprovedBy', { name: row.hr_approver })}</span>}
      {row.is_open && !row.can_decide && (
        <span className="att-cell__sub">{row.employee?.is_own ? t('approvals.ownRequest') : t('approvals.intern.waitingOther')}</span>
      )}
    </div>
  )
}
