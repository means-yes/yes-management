import { useLang } from '../../contexts/languageContextValue.js'
import { timeCorrectionParts } from '../../utils/timeCorrectionDisplay.js'
import '../../pages/admin/approvals.css'

/**
 * บรรทัดเวลาของคำขอ ใช้ร่วมกันในหน้าลงเวลาของผู้ยื่นและหน้ารออนุมัติ (ผู้ใช้สั่ง 25 ธ.ค. 2569)
 * เวลาที่ขอเป็นตัวหนา เวลาเดิมหรือเวลาจริงเป็นสีรอง · ต้องอยู่ใน .apr-summary
 */

/** คำขอแก้เวลา: เข้างาน / ออกงานคนละบรรทัด · detail: { current_check_in, current_check_out, new_check_in, new_check_out } */
export function CorrectionTimeLines({ detail }) {
  const { t } = useLang()
  return timeCorrectionParts(detail, t).map((p) => (
    <span key={p.key} className="att-note">
      {p.label}{' '}
      {p.changed ? (
        <>
          {p.fromText} → <strong className="apr-summary__date">{p.toText}</strong>
        </>
      ) : (
        `${p.toText} (${p.fromText})`
      )}
    </span>
  ))
}

/** คำขอออกก่อนเวลา: เวลาที่ขอออก แล้วตามด้วยเวลาออกจริง */
export function EarlyLeaveTimeLines({ leaveTime, actualCheckOut }) {
  const { t } = useLang()
  return (
    <>
      <span className="apr-summary__main">{t('earlyLeave.requestedAt', { time: leaveTime })}</span>
      <span className="att-note">
        {actualCheckOut ? t('earlyLeave.actualAt', { time: actualCheckOut }) : t('earlyLeave.notCheckedOut')}
      </span>
    </>
  )
}
