/**
 * วันสิ้นสุดการฝึกงาน = วันเริ่ม + (จำนวนวัน − 1) นับวันเริ่มเป็นวันที่ 1 สูตรเดียวกับทดลองงานและ Backend (InternshipPeriod::window)
 * ใช้แสดงตัวอย่างบนหน้าจอก่อนบันทึกเท่านั้น · ค่าจริงคำนวณที่ Backend จาก SYSTEM_SETTING.internship_days ทุกครั้ง
 * คืนค่าว่างเมื่อยังไม่มีวันเริ่มหรือยังไม่ได้ตั้งจำนวนวัน
 */
export function internshipEndDate(startYmd, days) {
  const count = Number(days)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd || '') || !Number.isInteger(count) || count < 1) return ''
  const [year, month, day] = startYmd.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + count - 1)).toISOString().slice(0, 10)
}

/**
 * คำนวณระยะเวลาฝึกงานจากวันเริ่มและวันสิ้นสุด (YYYY-MM-DD)
 * ใช้ซ้ำได้ทั้งในฟอร์มเพิ่ม นศ.ฝึกงาน ตาราง และหน้ารายละเอียด
 */
export function calculateInternshipDuration(startYmd, endYmd, lang = 'th') {
  if (!startYmd || !endYmd) return null
  const start = new Date(`${startYmd}T00:00:00`)
  const end = new Date(`${endYmd}T00:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return null
  }

  const totalDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1

  let months =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth())
  const anchor = new Date(start)
  anchor.setMonth(anchor.getMonth() + months)
  if (anchor > end) {
    months -= 1
    anchor.setMonth(anchor.getMonth() - 1)
  }
  const days = Math.round((end.getTime() - anchor.getTime()) / (1000 * 60 * 60 * 24))

  let label = ''
  if (lang === 'en') {
    const parts = []
    if (months > 0) parts.push(`${months} ${months === 1 ? 'month' : 'months'}`)
    if (days > 0 || parts.length === 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`)
    label = `${parts.join(' ')} (${totalDays} days total)`
  } else {
    const parts = []
    if (months > 0) parts.push(`${months} เดือน`)
    if (days > 0 || parts.length === 0) parts.push(`${days} วัน`)
    label = `${parts.join(' ')} (รวม ${totalDays} วัน)`
  }

  return { totalDays, months, days, label }
}
