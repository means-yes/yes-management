import { useEffect, useId, useMemo, useState } from 'react'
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
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import CalendarIcon from '../calendar/CalendarIcon.jsx'
import { EmployeeAvatar, StatusBadge } from '../common/index.js'
import './leave-quota.css'

const STATUS_VARIANT_MAP = {
  approved: 'success',
  pending: 'warning',
  need_reason: 'info',
  rejected: 'danger',
  cancelled: 'neutral',
}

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
  // Employee และ Intern เห็นแค่รูปโปรไฟล์หรือจำนวนคน และกดดูไม่ได้ · Backend ไม่ส่งชื่อและประเภทการลาให้ (LeaveController::team · 25 ธ.ค. 2569)
  const canViewTeamDetails = user?.role === ROLES.LEAD || [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(user?.role)
  const initialParsed = parseIsoDate(serverDate)
  const [viewYear, setViewYear] = useState(initialParsed?.year ?? 0)
  const [viewMonth, setViewMonth] = useState(initialParsed?.month ?? 1)
  const [selectedTeamDay, setSelectedTeamDay] = useState(null)
  const modalTitleId = useId()
  useBodyScrollLock(Boolean(selectedTeamDay))

  useEffect(() => {
    if (!selectedTeamDay) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setSelectedTeamDay(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedTeamDay])

  const myLeaveDateMap = useMemo(() => {
    const map = new Map()
    for (const leave of myLeaves) {
      if (leave.status === 'rejected' || leave.status === 'cancelled') continue
      for (const iso of expandDateRange(leave.start_date, leave.end_date)) {
        map.set(iso, leave.leave_type_name || t('leave.calendar.myLeaveChip'))
      }
    }
    return map
  }, [myLeaves, t])

  const teamLeaveDateMap = useMemo(() => {
    const map = new Map()
    for (const leave of teamLeaves) {
      if (leave.status === 'rejected' || leave.status === 'cancelled') continue
      for (const iso of expandDateRange(leave.start_date, leave.end_date)) {
        const current = map.get(iso) || []
        current.push(leave)
        map.set(iso, current)
      }
    }
    return map
  }, [teamLeaves])

  const holidayMap = useMemo(() => {
    const map = new Map()
    for (const h of holidays) {
      if (h.date) map.set(h.date, h.name || t('leave.calendar.holidayChip'))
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

      <div className="lq-cal-legend" aria-label={t('leave.calendar.title')}>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-leave lq-cal-leave--legend" aria-hidden="true">
            <CalendarIcon type="leave" />
          </span>
          {t('leave.calendar.legendMe')}
        </span>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-leave lq-cal-leave--legend" aria-hidden="true">
            <CalendarIcon type="leave" />
            <span className="lq-cal-leave__face" />
          </span>
          {t('leave.calendar.legendTeam')}
        </span>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-leave lq-cal-leave--legend lq-cal-leave--holiday" aria-hidden="true">
            <CalendarIcon type="holiday" />
          </span>
          {t('leave.calendar.legendHoliday')}
        </span>
        <span className="lq-cal-legend__item">
          <span className="lq-cal-dot lq-cal-dot--wknd" />
          {t('leave.calendar.legendWeekend')}
        </span>
      </div>

      <div className="lq-cal-grid" role="grid" aria-label={monthYearLabel}>
        {dowLabels.map((d) => (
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
          if (cell.holidayName) classNames.push('lq-cal-cell--holiday')
          else if (hasOverlap) classNames.push('lq-cal-cell--overlap')
          else if (cell.myLeaveName) classNames.push('lq-cal-cell--me')

          const hasTeamLeaves = cell.teamList.length > 0
          const canOpenTeamPopup = hasTeamLeaves && canViewTeamDetails
          const isClickable = canOpenTeamPopup || (!cell.isWeekend && typeof onSelectDate === 'function')
          if (hasTeamLeaves) classNames.push('lq-cal-cell--has-team')
          // คนเดียวลา 2 ใบในวันเดียวกันได้ (ครึ่งเช้าและครึ่งบ่าย) จึงนับเป็นคน ไม่นับเป็นใบ
          const people = [...new Map(cell.teamList.map((leave) => [leave.employee_id, leave])).values()]
          const onlyPerson = people.length === 1 ? people[0] : null

          return (
            <button
              key={cell.key}
              type="button"
              className={classNames.join(' ')}
              disabled={!isClickable}
              onClick={() => {
                if (canOpenTeamPopup) {
                  setSelectedTeamDay({ iso: cell.iso, list: cell.teamList })
                } else if (!cell.isWeekend && typeof onSelectDate === 'function') {
                  onSelectDate(cell.iso)
                }
              }}
              title={[
                formatDate(cell.iso),
                cell.holidayName ? t('leave.calendar.tipHoliday', { name: cell.holidayName }) : null,
                cell.myLeaveName ? t('leave.calendar.tipMyLeave', { name: cell.myLeaveName }) : null,
                people.length > 0 ? t('leave.calendar.tipTeamLeave', { count: people.length }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <div className="lq-cal-cell__top">
                <span className="lq-cal-cell__num">{cell.day}</span>
                {cell.isToday && <span className="lq-cal-today-pill">{t('leave.calendar.today')}</span>}
              </div>

              {hasTeamLeaves && (
                <div className="lq-cal-leave" aria-hidden="true">
                  <CalendarIcon type="leave" />
                  {/* ลาคนเดียวแสดงรูปกับชื่อเล่น · หลายคนแสดงจำนวนคน แล้วกดดูรายชื่อ (ผู้ใช้สั่ง 28 ธ.ค. 2569) */}
                  {onlyPerson ? (
                    <>
                      <span className="lq-cal-leave__avatar">
                        <EmployeeAvatar
                          employeeId={onlyPerson.employee_id}
                          code={onlyPerson.employee_code}
                          name={onlyPerson.employee_label || onlyPerson.employee_name || 'Teammate'}
                          size="fill"
                        />
                      </span>
                      {onlyPerson.nickname && <span className="lq-cal-leave__name">{onlyPerson.nickname}</span>}
                    </>
                  ) : (
                    <span>
                      {people.length}
                      <span className="lq-cal-leave__unit"> {t('leave.calendar.peopleUnit')}</span>
                    </span>
                  )}
                </div>
              )}

              <div className="lq-cal-cell__tags">
                {cell.holidayName && (
                  <span className="lq-cal-chip lq-cal-chip--holiday">
                    <CalendarIcon type="holiday" />
                    {t('leave.calendar.holidayChip')}
                  </span>
                )}
                {cell.myLeaveName && (
                  <span className="lq-cal-chip lq-cal-chip--me">
                    <CalendarIcon type="leave" />
                    {t('leave.calendar.myLeaveChip')}
                  </span>
                )}
              </div>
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

      {selectedTeamDay && (
        <div
          className="lq-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedTeamDay(null)
          }}
        >
          <div
            className="lq-modal lq-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
          >
            <div className="lq-modal__head">
              <div>
                <h2 id={modalTitleId} className="lq-modal__title">
                  {t('leave.calendar.teamModalTitle', { date: formatDate(selectedTeamDay.iso) })}
                </h2>
                <p className="lq-modal__sub">
                  {t('leave.calendar.teamModalSub', { count: selectedTeamDay.list.length })}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setSelectedTeamDay(null)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            <div className="lq-modal__body">
              <ul className="lq-cal-team-list">
                {selectedTeamDay.list.map((leave, idx) => {
                  const status = leave.status || 'approved'
                  const label = leave.employee_label || leave.employee_name || 'Teammate'
                  const dateText =
                    leave.end_date && leave.end_date !== leave.start_date
                      ? `${formatDate(leave.start_date)} – ${formatDate(leave.end_date)}`
                      : formatDate(leave.start_date)
                  return (
                    <li key={leave.id ?? `${selectedTeamDay.iso}-${idx}`} className="lq-cal-team-item">
                      <div className="lq-cal-team-item__left">
                        <EmployeeAvatar
                          employeeId={leave.employee_id}
                          code={leave.employee_code}
                          name={label}
                          size="sm"
                        />
                        <div className="lq-cal-team-item__meta">
                          <strong>{label}</strong>
                          <span className="lq-sub-note">
                            {[leave.leave_type_name, dateText].filter(Boolean).join(' · ')}
                          </span>
                          {leave.reason && (
                            <span className="lq-cal-team-item__reason">{leave.reason}</span>
                          )}
                        </div>
                      </div>
                      <StatusBadge
                        variant={STATUS_VARIANT_MAP[status] || 'neutral'}
                        label={t(`leave.status.${status}`)}
                      />
                    </li>
                  )
                })}
              </ul>
            </div>

            {typeof onSelectDate === 'function' && (
              <div className="lq-modal__foot">
                <button
                  type="button"
                  className="btn btn-primary lq-touch-btn"
                  onClick={() => {
                    const targetIso = selectedTeamDay.iso
                    setSelectedTeamDay(null)
                    onSelectDate(targetIso)
                  }}
                >
                  {t('leave.calendar.selectDateBtn')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
