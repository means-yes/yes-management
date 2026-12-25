import { useLang } from '../../contexts/languageContextValue.js'
import { passedStepText, waitingStepText } from '../../utils/approvalStep.js'
import { StatusBadge } from '../common/index.js'

function stepVariant(approvers) {
  if (approvers.includes('LEAD')) return 'warning'
  return approvers.includes('HR') || approvers.includes('ADMIN') ? 'info' : 'purple'
}

/**
 * ขั้นอนุมัติของคำขอ: ขั้นที่รออยู่ และผู้ที่อนุมัติขั้นก่อนหน้าแล้ว ใช้ร่วมกันทุกประเภทคำขอ (25 ธ.ค. 2569 · ADR-0009)
 * approval = ข้อมูลที่ Backend คำนวณจากลำดับขั้นในหน้าตั้งค่าระบบ · approvers เป็น null เมื่อคำขอจบแล้ว
 */
export default function ApprovalStep({ approval, isOwn = false }) {
  const { t } = useLang()
  const passed = approval?.passed ?? []
  if (!approval?.approvers && passed.length === 0) return '-'

  return (
    <div className="att-cell">
      {approval.approvers && (
        <span>
          <StatusBadge
            variant={stepVariant(approval.approvers)}
            showDot={false}
            label={waitingStepText(approval.approvers, approval.number, t)}
          />
        </span>
      )}
      {passed.map((step, index) => (
        <span key={index} className="att-cell__sub">
          {passedStepText(step, t)}
        </span>
      ))}
      {approval.approvers && !approval.can_decide && (isOwn || approval.total > 1) && (
        <span className="att-cell__sub">{isOwn ? t('approvals.ownRequest') : t('approvals.intern.waitingOther')}</span>
      )}
    </div>
  )
}
