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
 * ระยะเวลาฝึกงานสำหรับแสดงผลเป็นเดือนเต็ม: เศษตั้งแต่ 10 วันปัดเป็นอีก 1 เดือน ต่ำกว่า 10 วันไม่นับ (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan IN34)
 * เช่น 2 เดือน 10 วัน = 3 เดือน · 2 เดือน 9 วัน = 2 เดือน · ไม่ครบ 1 เดือนคงจำนวนวันจริง · กติกาเดียวกับ Backend (InternshipPeriod::label)
 */
export function roundInternship({ months, days }) {
  if (months === 0) return { months, days }
  return { months: days >= 10 ? months + 1 : months, days: 0 }
}

/**
 * คำนวณระยะเวลาฝึกงานจากวันเริ่มและวันสิ้นสุด (YYYY-MM-DD)
 * ใช้ซ้ำได้ทั้งในฟอร์มเพิ่ม นศ.ฝึกงาน ตาราง และหน้ารายละเอียด
 * สูตรเดียวกับ Backend (InternshipPeriod::duration): นับรวมวันสุดท้าย และเดือนที่ไม่มีวันที่เดียวกันใช้วันสุดท้ายของเดือน
 * เช่น 2027-01-05 ถึง 2027-05-04 = 4 เดือน
 */
export function calculateInternshipDuration(startYmd, endYmd, lang = 'th') {
  if (!startYmd || !endYmd) return null
  const dayMs = 24 * 60 * 60 * 1000
  const start = new Date(`${startYmd}T00:00:00Z`)
  const end = new Date(`${endYmd}T00:00:00Z`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return null
  }

  const until = new Date(end.getTime() + dayMs) // วันถัดจากวันสุดท้าย
  const totalDays = Math.round((until - start) / dayMs)

  const addMonths = (count) => {
    const year = start.getUTCFullYear()
    const month = start.getUTCMonth() + count
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    return new Date(Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay)))
  }
  let months = 0
  while (addMonths(months + 1) <= until) months += 1
  const days = Math.round((until - addMonths(months)) / dayMs)

  const shown = roundInternship({ months, days })
  let label = ''
  if (lang === 'en') {
    const parts = []
    if (shown.months > 0) parts.push(`${shown.months} ${shown.months === 1 ? 'month' : 'months'}`)
    if (shown.days > 0 || parts.length === 0) parts.push(`${shown.days} ${shown.days === 1 ? 'day' : 'days'}`)
    label = `${parts.join(' ')} (${totalDays} days total)`
  } else {
    const parts = []
    if (shown.months > 0) parts.push(`${shown.months} เดือน`)
    if (shown.days > 0 || parts.length === 0) parts.push(`${shown.days} วัน`)
    label = `${parts.join(' ')} (รวม ${totalDays} วัน)`
  }

  return { totalDays, months, days, label }
}
