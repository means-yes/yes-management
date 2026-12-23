/**
 * icon ของช่องปฏิทินแบบหน้าลงเวลา (att-hm-*) ใช้ร่วมกันระหว่างหน้าลงเวลาและหน้าจัดการวันหยุด (Feature 4, 9)
 * type: ok, out, outEarly, late, half (ขาดครึ่งเช้า), bad (ขาดงาน), leave, holiday, team (วันหยุดของสมาชิกทีม), birthday, notRequired (ไม่ต้องลงเวลา), today (ค่าอื่น = จุด)
 */
export default function CalendarIcon({ type }) {
  if (type === 'ok' || type === 'out') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    )
  }
  // ออกก่อนเวลาใช้ไอคอนออกจากประตู (ลูกศรออก) แยกจากติ๊กถูกของการออกงานตรงเวลา
  if (type === 'outEarly') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <polyline points="16 17 21 12 16 7" />
        <line x1="21" y1="12" x2="9" y2="12" />
      </svg>
    )
  }
  if (type === 'late') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15 14" />
      </svg>
    )
  }
  // ขาดครึ่งเช้า: วงกลมครึ่งดวง = มาทำงานแล้วแต่ถูกนับขาดครึ่งวันเช้า · กากบาท (bad) ใช้กับขาดงานทั้งวันเท่านั้น (21 ธ.ค. 2569)
  if (type === 'half') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" />
      </svg>
    )
  }
  if (type === 'bad') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    )
  }
  if (type === 'holiday') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 22V4" />
        <path d="M4 4h12l-2 4 2 4H4" />
      </svg>
    )
  }
  if (type === 'team') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M16 14.2c2.9.4 5 2.9 5 5.8" />
      </svg>
    )
  }
  if (type === 'birthday') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="11" width="16" height="9" rx="1" />
        <path d="M12 11V7" />
        <path d="M12 7c-1-1-1-3 0-4 1 1 1 3 0 4z" />
      </svg>
    )
  }
  // ไม่ต้องลงเวลา: ขีดกลาง = ไม่มีเวลาเข้าออก (หน้าลงเวลาพนักงาน · 23 ธ.ค. 2569)
  if (type === 'notRequired') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    )
  }
  if (type === 'leave') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
    </svg>
  )
}
