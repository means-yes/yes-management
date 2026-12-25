import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { EmployeeAvatar, FormModal, InternTag } from '../common/index.js'
import { eventKey, leaveText } from './useCalendarEvents.js'
import '../leave/leave-quota.css'

/**
 * รายชื่อลูกทีมที่ลาในวันที่เลือก (หน้าลงเวลาของหัวหน้าทีม · 25 ธ.ค. 2569) หน้าตาเดียวกับปฏิทินการลาของทีมในหน้าวันลา
 * day = { iso, leaves } จาก GET /calendar/events ซึ่งไม่ส่งเหตุผลการลา
 */
export default function TeamLeaveDayModal({ day, onClose }) {
  const { t, lang } = useLang()
  if (!day) return null

  return (
    <FormModal open size="sm" title={t('leave.calendar.teamModalTitle', { date: formatDate(day.iso, lang) })} onClose={onClose}>
      <ul className="lq-cal-team-list">
        {day.leaves.map((e) => (
          <li key={eventKey(e)} className="lq-cal-team-item">
            <div className="lq-cal-team-item__left">
              <EmployeeAvatar employeeId={e.employee_id} name={e.name} size="sm" />
              <div className="lq-cal-team-item__meta">
                <span>
                  <strong>{e.name}</strong> <InternTag employeeId={e.employee_id} />
                </span>
                <span className="lq-sub-note">{leaveText(e, t)}</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </FormModal>
  )
}
