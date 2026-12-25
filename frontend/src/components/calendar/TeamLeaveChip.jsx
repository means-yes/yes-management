import { EmployeeAvatar } from '../common/index.js'
import CalendarIcon from './CalendarIcon.jsx'

const MAX_AVATARS = 2

/**
 * ป้ายวันลาของสมาชิกทีมในช่องปฏิทินหน้าลงเวลา (ผู้ใช้สั่ง 25 ธ.ค. 2569)
 * ลาคนเดียว = ไอคอนใบลา รูป และชื่อเล่น · ลาหลายคน = ไอคอนใบลา รูปซ้อนกัน และ +จำนวนที่เหลือ ไม่มีชื่อเล่น
 */
export default function TeamLeaveChip({ leaves }) {
  // คนเดียวลา 2 ใบในวันเดียวกันได้ (ครึ่งเช้าและครึ่งบ่าย) จึงนับเป็นคน ไม่นับเป็นใบ
  const people = [...new Map(leaves.map((e) => [e.employee_id, e])).values()]
  const hidden = people.length - MAX_AVATARS

  return (
    <span className="att-hm-leave">
      <span className="att-hm-leave__who">
        <CalendarIcon type="leave" />
        <span className="att-hm-leave__avatars">
          {people.slice(0, MAX_AVATARS).map((e) => (
            <EmployeeAvatar key={e.employee_id} employeeId={e.employee_id} name={e.name} size="sm" />
          ))}
        </span>
      </span>
      <span className="att-hm-leave__text">
        {people.length === 1 && <span className="att-hm-leave__name">{people[0].nickname}</span>}
        {hidden > 0 && <span>+{hidden}</span>}
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <polyline points="9 6 15 12 9 18" />
        </svg>
      </span>
    </span>
  )
}
