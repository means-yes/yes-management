/**
 * ระยะเวลาเป็นข้อความ เช่น "5 ปี 3 เดือน 12 วัน" · ตัดหน่วยที่เป็น 0 (ทุกหน่วยเป็น 0 = "0 วัน")
 * ใช้ทั้งอายุงานของพนักงานประจำและระยะเวลาฝึกงานของนักศึกษาฝึกงาน
 */
export function durationText({ years = 0, months = 0, days = 0 }, t) {
  const parts = [
    years > 0 && t('employees.detailModal.tenureYears', { count: years }),
    months > 0 && t('employees.detailModal.tenureMonths', { count: months }),
    days > 0 && t('employees.detailModal.tenureDays', { count: days }),
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : t('employees.detailModal.tenureDays', { count: 0 })
}
