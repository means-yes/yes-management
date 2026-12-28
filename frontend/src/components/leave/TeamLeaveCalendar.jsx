import { useMemo, useState } from 'react'
import {
  expandDateRange,
  formatIsoDate,
  getDaysInMonth,
  getWeekdayOfDate,
  parseIsoDate,
  shiftYearMonth,
} from '../../api/leaves.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import CalendarIcon from '../calendar/CalendarIcon.jsx'
import { EmployeeAvatar, FormModal, StatusBadge } from '../common/index.js'
import { leaveDateRange, leavePeriodText, leaveStatusLabel, leaveStatusVariant } from './leaveDisplay.js'
import '../../pages/admin/attendance.css'
import './leave-quota.css'

const DOW_LABELS = {
  en: [
    { label: 'Sun', isWeekend: true },
    { label: 'Mon', isWeekend: false },
    { label: 'Tue', isWeekend: false },
    { label: 'Wed', isWeekend: false },
    { label: 'Thu', isWeekend: false },
    { label: 'Fri', isWeekend: false },
    { label: 'Sat', isWeekend: true },
  ],
  th: [
    { label: 'อา', isWeekend: true },
    { label: 'จ', isWeekend: false },
    { label: 'อ', isWeekend: false },
    { label: 'พ', isWeekend: false },
    { label: 'พฤ', isWeekend: false },
    { label: 'ศ', isWeekend: false },
    { label: 'ส', isWeekend: true },
  ],
}

const MONTHS_LONG = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  th: [
    'มกราคม',
    'กุมภาพันธ์',
    'มีนาคม',
    'เมษายน',
    'พฤษภาคม',
    'มิถุนายน',
    'กรกฎาคม',
    'สิงหาคม',
    'กันยายน',
    'ตุลาคม',
    'พฤศจิกายน',
    'ธันวาคม',
  ],
}

/** วันที่ → ใบลาที่ยังมีผลของวันนั้น */
function groupLeavesByDate(leaves) {
  const map = new Map()
  for (const leave of leaves) {
    if (leave.status === 'rejected' || leave.status === 'cancelled') continue
    for (const iso of expandDateRange(leave.start_date, leave.end_date)) {
      map.set(iso, [...(map.get(iso) || []), leave])
    }
  }
  return map
}

/** คนเดียวลา 2 ใบในวันเดียวกันได้ (ครึ่งเช้าและครึ่งบ่าย) จึงนับเป็นคน ไม่นับเป็นใบ */
function uniquePeople(leaves) {
  return [...new Map(leaves.map((leave) => [leave.employee_id, leave])).values()]
}

/**
 * ปฏิทินการลาของหน้าแรกและหน้าใบลา · ช่องวันแสดงเฉพาะไอคอนแบบเดียวกับปฏิทินวันหยุด (att-hm-*)
 * ชื่อและรายละเอียดอยู่ในหน้าต่างที่เปิดเมื่อกดวัน (ผู้ใช้สั่ง 28 ธ.ค. 2569)
 */
export default function TeamLeaveCalendar({
  serverDate,
  myLeaves = [],
  teamLeaves = [],
  holidays = [],
  onSelectDate = null,
  // หน้าแรกมีแถบเหตุการณ์ใกล้ถึงซึ่งรวมวันหยุดอยู่แล้ว จึงซ่อนรายการวันหยุดใต้ปฏิทิน
  showUpcomingHolidays = true,
}) {
  const { lang, t } = useLang()
  const { user } = useAuth()
  // Employee และ Intern เห็นแค่จำนวนคนและรูปโปรไฟล์ · Backend ไม่ส่งชื่อและประเภทการลาให้ (LeaveController::team · 25 ธ.ค. 2569)
  const canViewTeamDetails = user?.role === ROLES.LEAD || [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(user?.role)
  const initialParsed = parseIsoDate(serverDate)
  const [viewYear, setViewYear] = useState(initialParsed?.year ?? 0)
  const [viewMonth, setViewMonth] = useState(initialParsed?.month ?? 1)
  const [selectedDay, setSelectedDay] = useState(null) // ช่องวันที่เปิดดูรายละเอียด

  const myLeaveDateMap = useMemo(() => groupLeavesByDate(myLeaves), [myLeaves])
  const teamLeaveDateMap = useMemo(() => groupLeavesByDate(teamLeaves), [teamLeaves])

  const holidayMap = useMemo(() => {
    const map = new Map()
    for (const h of holidays) {
      if (h.date) map.set(h.date, h.name || t('leave.calendar.legendHoliday'))
    }
    return map
  }, [holidays, t])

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
      const myList = myLeaveDateMap.get(iso) || []
      const teamList = teamLeaveDateMap.get(iso) || []
      const holidayName = holidayMap.get(iso) || null

      result.push({
        key: iso,
        empty: false,
        day,
        iso,
        isWeekend,
        isToday,
        myList,
        teamList,
        teamCount: uniquePeople(teamList).length,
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

  if (!initialParsed) return null

  const monthsLong = MONTHS_LONG[lang] || MONTHS_LONG.en
  const dowLabels = DOW_LABELS[lang] || DOW_LABELS.en
  const monthYearLabel = `${monthsLong[viewMonth - 1] || viewMonth} ${viewYear}`

  function handleShiftMonth(delta) {
    const next = shiftYearMonth(viewYear, viewMonth, delta)
    setViewYear(next.year)
    setViewMonth(next.month)
  }

  return (
    <section className="card card-stack" aria-label={t('leave.calendar.ariaLabel')}>
      <div className="lq-cal-head">
        <div>
          <h3 className="lq-toolbar__title">{t('leave.calendar.title')}</h3>
          <p className="lq-page-head__sub">{t('leave.calendar.sub')}</p>
        </div>

        <div className="lq-cal-nav">
          <button
            type="button"
            className="btn btn-secondary lq-cal-nav-btn"
            onClick={() => handleShiftMonth(-1)}
            aria-label={t('leave.calendar.prevMonth')}
          >
            ‹
          </button>
          <span className="lq-cal-month-title">{monthYearLabel}</span>
          <button
            type="button"
            className="btn btn-secondary lq-cal-nav-btn"
            onClick={() => handleShiftMonth(1)}
            aria-label={t('leave.calendar.nextMonth')}
          >
            ›
          </button>
        </div>
      </div>

      <div className="att-hm-legend" aria-label={t('leave.calendar.title')}>
        {[
          ['holiday', 't-hol'],
          ['leave', 't-leave'],
        ].map(([type, cls]) => (
          <span key={type}>
            <i className={`att-hm-legend-icon att-hm-tag--${cls}`}>
              <CalendarIcon type={type} />
            </i>
            {t(`calendarEvents.${type}`)}
          </span>
        ))}
        <span>
          <i className="att-hm-dot lq-cal-dot--today" />
          {t('leave.calendar.today')}
        </span>
        <span>
          <i className="att-hm-dot lq-cal-dot--wknd" />
          {t('leave.calendar.legendWeekend')}
        </span>
      </div>

      <div className="att-hm-grid" role="grid" aria-label={monthYearLabel}>
        {dowLabels.map((d) => (
          <div
            key={d.label}
            role="columnheader"
            className={`att-hm-dow${d.isWeekend ? ' att-hm-dow--wknd' : ''}`}
          >
            {d.label}
          </div>
        ))}

        {cells.map((cell) => {
          if (cell.empty) {
            return <div key={cell.key} className="att-hm-cell att-hm-cell--empty" aria-hidden="true" />
          }

          const tags = [
            cell.holidayName && {
              cls: 't-hol',
              icon: 'holiday',
              tip: t('leave.calendar.tipHoliday', { name: cell.holidayName }),
            },
            // วันลาของตนเองและเพื่อนร่วมทีมรวมเป็นไอคอนเดียว ตัวเลขนับทุกคน · แยกรายการในหน้าต่างรายละเอียด
            (cell.myList.length > 0 || cell.teamCount > 0) && {
              cls: 't-leave',
              icon: 'leave',
              count: cell.teamCount + (cell.myList.length > 0 ? 1 : 0),
              tip: [
                cell.myList.length > 0 &&
                  t('leave.calendar.tipMyLeave', {
                    name: [...new Set(cell.myList.map((leave) => leave.leave_type_name).filter(Boolean))].join(', '),
                  }),
                cell.teamCount > 0 && t('leave.calendar.tipTeamLeave', { count: cell.teamCount }),
              ]
                .filter(Boolean)
                .join(' · '),
            },
          ].filter(Boolean)

          let state = 'fut'
          if (cell.holidayName) state = 'hol'
          else if (tags.length > 0) state = 'leave'
          else if (cell.isToday) state = 'today'
          else if (cell.isWeekend) state = 'off'

          const canSelectDate = !cell.isWeekend && typeof onSelectDate === 'function'

          return (
            <button
              key={cell.key}
              type="button"
              className={`att-hm-cell att-hm-cell--${state} lq-cal-day${cell.isToday ? ' lq-cal-day--today' : ''}`}
              disabled={tags.length === 0 && !canSelectDate}
              // วันที่มีข้อมูลเปิดรายละเอียดก่อน · วันว่างเลือกวันเพื่อยื่นใบลาทันที
              onClick={() => (tags.length > 0 ? setSelectedDay({ ...cell, canSelectDate }) : onSelectDate(cell.iso))}
              title={[formatDate(cell.iso), ...tags.map((tag) => tag.tip)].join(' · ')}
            >
              <span className="att-hm-num">{cell.day}</span>
              {tags.length > 0 && (
                <span className={`att-hm-tags${tags.length > 1 ? ' att-hm-tags--duo' : ''}`} aria-hidden="true">
                  {tags.map((tag) => (
                    <span key={tag.cls} className={`att-hm-tag att-hm-tag--${tag.cls}`}>
                      <CalendarIcon type={tag.icon} />
                      {tag.count > 1 && <span className="lq-cal-count">{tag.count}</span>}
                    </span>
                  ))}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {showUpcomingHolidays && upcomingHolidays.length > 0 && (
        <div className="lq-holiday-box">
          <h4 className="lq-holiday-box__title">{t('leave.calendar.upcomingHolidays')}</h4>
          <div className="lq-holiday-list">
            {upcomingHolidays.map((h) => (
              <div key={h.id ?? h.date} className="lq-holiday-chip">
                <span>{h.name}</span>
                <span className="lq-holiday-chip__date">{formatDate(h.date)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedDay && (
        <FormModal
          open
          size="sm"
          title={t('holidays.dayDetail.title', { date: formatDate(selectedDay.iso) })}
          onClose={() => setSelectedDay(null)}
        >
          <DayDetail day={selectedDay} canViewTeamDetails={canViewTeamDetails} />
          {selectedDay.canSelectDate && (
            <div className="dialog-panel__actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setSelectedDay(null)
                  onSelectDate(selectedDay.iso)
                }}
              >
                {t('leave.calendar.selectDateBtn')}
              </button>
            </div>
          )}
        </FormModal>
      )}
    </section>
  )
}

/** รายละเอียดของวันที่กด: วันหยุด วันลาของตนเอง และเพื่อนร่วมทีมที่ลา */
function DayDetail({ day, canViewTeamDetails }) {
  const { t } = useLang()

  return (
    <div className="lq-cal-detail">
      {day.holidayName && (
        <section>
          <h3 className="lq-cal-detail__heading">{t('leave.calendar.legendHoliday')}</h3>
          <div className="lq-cal-team-item">
            <strong>{day.holidayName}</strong>
          </div>
        </section>
      )}

      {day.myList.length > 0 && (
        <section>
          <h3 className="lq-cal-detail__heading">{t('leave.calendar.legendMe')}</h3>
          <ul className="lq-cal-team-list">
            {day.myList.map((leave) => (
              <li key={leave.id} className="lq-cal-team-item">
                <div className="lq-cal-team-item__meta">
                  <strong>{leave.leave_type_name}</strong>
                  <span className="lq-sub-note">
                    {[leavePeriodText(leave, t), leaveDateRange(leave)].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <StatusBadge variant={leaveStatusVariant(leave.status)} label={leaveStatusLabel(leave.status, t)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {day.teamCount > 0 && (
        <section>
          <h3 className="lq-cal-detail__heading">{t('leave.calendar.tipTeamLeave', { count: day.teamCount })}</h3>
          {canViewTeamDetails ? (
            <ul className="lq-cal-team-list">
              {day.teamList.map((leave) => (
                <li key={leave.id} className="lq-cal-team-item">
                  <div className="lq-cal-team-item__left">
                    <EmployeeAvatar employeeId={leave.employee_id} name={leave.employee_label} size="sm" />
                    <div className="lq-cal-team-item__meta">
                      <strong>{leave.employee_label}</strong>
                      <span className="lq-sub-note">
                        {[leave.leave_type_name, leaveDateRange(leave)].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  </div>
                  <StatusBadge variant={leaveStatusVariant(leave.status)} label={leaveStatusLabel(leave.status, t)} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="lq-cal-detail__faces">
              {uniquePeople(day.teamList).map((leave) => (
                <EmployeeAvatar key={leave.employee_id} employeeId={leave.employee_id} name="Teammate" size="sm" />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
