import { useMemo, useState } from 'react'
import {
  expandDateRange,
  formatIsoDate,
  formatThaiDateLabel,
  formatThaiMonthYear,
  getDaysInMonth,
  getWeekdayOfDate,
  parseIsoDate,
  shiftYearMonth,
} from '../../api/leaves.js'
import './leave-quota.css'

const DOW_LABELS = [
  { label: 'อา', isWeekend: true },
  { label: 'จ', isWeekend: false },
  { label: 'อ', isWeekend: false },
  { label: 'พ', isWeekend: false },
  { label: 'พฤ', isWeekend: false },
  { label: 'ศ', isWeekend: false },
  { label: 'ส', isWeekend: true },
]

/**
 * ปฏิทินการลาของทีม 7 คอลัมน์ (อา–ส) + วันหยุดบริษัท (อ้างอิง mockup leave.html SECTION 2)
 * คำนวณวันที่ด้วย pure integer math (อิงวันที่จากเซิร์ฟเวอร์)
 */
export default function TeamLeaveCalendar({
  // วันที่ปัจจุบันจากเซิร์ฟเวอร์ (YYYY-MM-DD) ผู้เรียกต้องส่งเมื่อโหลดแล้ว เพราะเดือนเริ่มต้นอ่านครั้งเดียว
  serverDate,
  myLeaves = [],
  teamLeaves = [],
  holidays = [],
  onSelectDate = null,
}) {
  const initialParsed = parseIsoDate(serverDate)
  const [viewYear, setViewYear] = useState(initialParsed?.year ?? 0)
  const [viewMonth, setViewMonth] = useState(initialParsed?.month ?? 1)

  const myLeaveDateMap = useMemo(() => {
    const map = new Map()
    for (const leave of myLeaves) {
      if (leave.status === 'rejected' || leave.status === 'cancelled') continue
      for (const iso of expandDateRange(leave.start_date, leave.end_date)) {
        map.set(iso, leave.leave_type_name || 'ลาของฉัน')
      }
    }
    return map
  }, [myLeaves])

  const teamLeaveDateMap = useMemo(() => {
    const map = new Map()
    for (const leave of teamLeaves) {
      if (leave.status === 'rejected' || leave.status === 'cancelled') continue
      for (const iso of expandDateRange(leave.start_date, leave.end_date)) {
        const current = map.get(iso) || []
        current.push(leave.employee_label || 'เพื่อนร่วมทีม')
        map.set(iso, current)
      }
    }
    return map
  }, [teamLeaves])

  const holidayMap = useMemo(() => {
    const map = new Map()
    for (const h of holidays) {
      if (h.date) map.set(h.date, h.name || 'วันหยุดบริษัท')
    }
    return map
  }, [holidays])

  const cells = useMemo(() => {
    const firstDow = getWeekdayOfDate(viewYear, viewMonth, 1)
    const daysCount = getDaysInMonth(viewYear, viewMonth)
    const result = []

    for (let i = 0; i < firstDow; i += 1) {
      result.push({ key: `empty-${i}`, empty: true })
    }

    for (let day = 1; day <= daysCount; day += 1) {
      const iso = formatIsoDate(viewYear, viewMonth, day)
      const dow = (firstDow + day - 1) % 7
      const isWeekend = dow === 0 || dow === 6
      const isToday = iso === serverDate
      const myLeaveName = myLeaveDateMap.get(iso) || null
      const teamList = teamLeaveDateMap.get(iso) || []
      const holidayName = holidayMap.get(iso) || null

      result.push({
        key: iso,
        empty: false,
        day,
        iso,
        isWeekend,
        isToday,
        myLeaveName,
        teamList,
        holidayName,
      })
    }

    return result
  }, [viewYear, viewMonth, serverDate, myLeaveDateMap, teamLeaveDateMap, holidayMap])

  const upcomingHolidays = useMemo(() => {
    return holidays
      .filter((h) => h.date && h.date >= serverDate)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5)
  }, [holidays, serverDate])

  // ไม่มีวันที่จากเซิร์ฟเวอร์ จึงไม่แสดงเดือนที่อาจผิด (ตรวจหลังเรียก hook ครบตามกติกาของ React)
  if (!initialParsed) return null

  function handleShiftMonth(delta) {
    const next = shiftYearMonth(viewYear, viewMonth, delta)
    setViewYear(next.year)
    setViewMonth(next.month)
  }

  return (
    <section className="card card-stack" aria-label="ปฏิทินการลาของทีมและวันหยุดบริษัท">
      <div className="lq-cal-head">
        <div>
          <h3 className="lq-toolbar__title">ปฏิทินการลาของทีม</h3>
          <p className="lq-page-head__sub">
            แสดงวันลาของตนเอง เพื่อนร่วมทีม และวันหยุดบริษัท (ไม่เปิดเผยเหตุผลการลาของเพื่อนร่วมทีม)
          </p>
        </div>

        <div className="lq-cal-nav">
          <button
            type="button"
            className="btn btn-secondary lq-cal-nav-btn"
            onClick={() => handleShiftMonth(-1)}
            aria-label="เดือนก่อนหน้า"
          >
            ‹
          </button>
          <span className="lq-cal-month-title">{formatThaiMonthYear(viewYear, viewMonth)}</span>
          <button
            type="button"
            className="btn btn-secondary lq-cal-nav-btn"
            onClick={() => handleShiftMonth(1)}
            aria-label="เดือนถัดไป"
          >
            ›
          </button>
        </div>
      </div>

      <div className="lq-cal-legend" aria-label="คำอธิบายสัญลักษณ์ปฏิทิน">
        <span className="lq-cal-legend__item">
          <span className="lq-cal-dot lq-cal-dot--me" />
          วันลาของฉัน
        </span>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-dot lq-cal-dot--team" />
          เพื่อนร่วมทีมลา
        </span>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-dot lq-cal-dot--holiday" />
          วันหยุดบริษัท
        </span>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-dot lq-cal-dot--wknd" />
          วันหยุดสุดสัปดาห์
        </span>
      </div>

      <div className="lq-cal-grid" role="grid" aria-label={formatThaiMonthYear(viewYear, viewMonth)}>
        {DOW_LABELS.map((d) => (
          <div
            key={d.label}
            role="columnheader"
            className={`lq-cal-dow${d.isWeekend ? ' lq-cal-dow--wknd' : ''}`}
          >
            {d.label}
          </div>
        ))}

        {cells.map((cell) => {
          if (cell.empty) {
            return <div key={cell.key} className="lq-cal-cell lq-cal-cell--empty" aria-hidden="true" />
          }

          const hasOverlap = Boolean(cell.myLeaveName && cell.teamList.length > 0)
          const classNames = ['lq-cal-cell']
          if (cell.isWeekend) classNames.push('lq-cal-cell--wknd')
          if (cell.isToday) classNames.push('lq-cal-cell--today')
          if (hasOverlap) classNames.push('lq-cal-cell--overlap')
          else if (cell.holidayName) classNames.push('lq-cal-cell--holiday')
          else if (cell.myLeaveName) classNames.push('lq-cal-cell--me')
          else if (cell.teamList.length > 0) classNames.push('lq-cal-cell--team')

          const isClickable = !cell.isWeekend && typeof onSelectDate === 'function'

          return (
            <button
              key={cell.key}
              type="button"
              className={classNames.join(' ')}
              disabled={!isClickable}
              onClick={() => isClickable && onSelectDate(cell.iso)}
              title={
                [
                  formatThaiDateLabel(cell.iso),
                  cell.holidayName ? `วันหยุด: ${cell.holidayName}` : null,
                  cell.myLeaveName ? `วันลาของฉัน: ${cell.myLeaveName}` : null,
                  cell.teamList.length > 0 ? `เพื่อนร่วมทีมลา ${cell.teamList.length} คน` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              }
            >
              <div className="lq-cal-cell__top">
                <span className="lq-cal-cell__num">{cell.day}</span>
                {cell.isToday && <span className="lq-cal-today-pill">วันนี้</span>}
              </div>

              <div className="lq-cal-cell__tags">
                {cell.holidayName && (
                  <span className="lq-cal-chip lq-cal-chip--holiday">วันหยุด</span>
                )}
                {cell.myLeaveName && (
                  <span className="lq-cal-chip lq-cal-chip--me">ฉันลา</span>
                )}
                {cell.teamList.length > 0 && (
                  <span className="lq-cal-chip lq-cal-chip--team">
                    ทีม {cell.teamList.length}
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>

      {upcomingHolidays.length > 0 && (
        <div className="lq-holiday-box">
          <h4 className="lq-holiday-box__title">วันหยุดบริษัทที่ใกล้จะถึง</h4>
          <div className="lq-holiday-list">
            {upcomingHolidays.map((h) => (
              <div key={h.id ?? h.date} className="lq-holiday-chip">
                <span>{h.name}</span>
                <span className="lq-holiday-chip__date">{formatThaiDateLabel(h.date)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
