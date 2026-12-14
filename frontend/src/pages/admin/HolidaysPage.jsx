import { useEffect, useRef, useState } from 'react'
import {
  createHoliday,
  createHolidayCalendar,
  deleteHoliday,
  deleteHolidayCalendar,
  getHolidayCalendar,
  importThaiHolidays,
  importThaiHolidaysFile,
  listHolidayCalendars,
  listThaiHolidays,
  syncThaiHolidays,
  updateHoliday,
  updateHolidayCalendar,
  updateThaiHolidayPreferences,
} from '../../api/holidays.js'
import { listCompanies } from '../../api/organization.js'
import { ConfirmDialog, DataTable, DateInput, ErrorMessage, FormField, StatusBadge, Toast } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import './organization.css'
import './users.css'
import './employees/employees.css'
import './holidays.css'

const MONTHS_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const MONTHS_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const EMPTY_FORM = { id: null, holiday_date: '', name: '', type: 'company' }

const pad2 = (n) => String(n).padStart(2, '0')
const toIsoDate = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`
const isAutoSource = (source) => source === 'google' || source === 'import'

function getStatusMeta(status, t) {
  if (status === 'draft') return { variant: 'warning', label: t('holidays.statusDraft') }
  if (status === 'active') return { variant: 'success', label: t('holidays.statusActive') }
  if (status === 'archived') return { variant: 'neutral', label: t('holidays.statusArchived') }
  return { variant: 'neutral', label: status || '-' }
}

function getTypeLabel(type, t) {
  if (type === 'public') return t('holidays.typePublic')
  if (type === 'substitute') return t('holidays.typeSubstitute')
  if (type === 'company') return t('holidays.typeCompany')
  return type
}

function formatDate(value, lang) {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(`${value}T00:00:00+07:00`))
}

function todayIsoBangkok() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
}

/** ช่องวันที่ของเดือน เริ่มสัปดาห์วันอาทิตย์ ช่องว่างก่อนวันที่ 1 เป็น null */
function monthCells(year, month) {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
}

/** หน้าปฏิทินวันหยุด — Feature 9 (ฉบับทดลองเรียก API จริง) · HR, Admin, SA */
export default function HolidaysPage() {
  const { role } = useAuth()
  const { t } = useLang()
  const isSA = role === 'SA'
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState('')
  const [tab, setTab] = useState('calendar')
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    listCompanies()
      .then((res) => {
        if (cancelled) return
        const list = res?.data || []
        setCompanies(list)
        setCompanyId((prev) => prev || (list[0] ? String(list[0].id) : ''))
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="page-stack">
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <section className="card card-stack">
        <div className="emp-toolbar">
          <div className="tabs-bar" role="tablist" aria-label={t('holidays.tabsAria')}>
            {[
              ['calendar', t('holidays.tabCalendar')],
              ['thai', t('holidays.tabThai')],
            ].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-btn ${tab === id ? 'tab-btn--active' : ''}`} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {isSA && companies.length > 1 && (
            <select className="input-control emp-search" aria-label={t('holidays.selectCompanyAria')} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
              {companies.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.label || `${c.name} — ${c.branch}`}
                </option>
              ))}
            </select>
          )}
        </div>

        {companyId && tab === 'calendar' && <CalendarTab key={companyId} companyId={Number(companyId)} />}
        {companyId && tab === 'thai' && <ThaiHolidaysTab key={companyId} companyId={isSA ? Number(companyId) : null} />}
      </section>
    </div>
  )
}

function CalendarTab({ companyId }) {
  const { t, lang } = useLang()
  const months = lang === 'en' ? MONTHS_EN : MONTHS_TH
  const [year, setYear] = useState(() => Number(todayIsoBangkok().slice(0, 4)))
  const [month, setMonth] = useState(() => Number(todayIsoBangkok().slice(5, 7)) - 1)
  const [view, setView] = useState('month')
  const [calendars, setCalendars] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  // เลื่อนข้ามปีแล้วเลือกปฏิทินชื่อเดียวกันของปีใหม่ เพราะปฏิทินแยกแถวตามปี (HOLIDAY_CALENDAR.year)
  const preferredName = useRef(null)
  const holidayFormRef = useRef(null)

  // ผูกฟอร์มเข้ากับ selectedId เพื่อรีเซ็ตอัตโนมัติเมื่อเปลี่ยนปฏิทินหรือเปลี่ยนปี
  const [formState, setFormState] = useState({ calendarId: null, ...EMPTY_FORM })
  const form = formState.calendarId === selectedId ? formState : EMPTY_FORM
  const setForm = (next) => {
    setFormState((prev) => {
      const base = prev.calendarId === selectedId ? prev : EMPTY_FORM
      const value = typeof next === 'function' ? next(base) : next
      return { ...value, calendarId: selectedId }
    })
  }

  const [detail, setDetail] = useState(null)
  const [feedUrl, setFeedUrl] = useState('')
  const [newName, setNewName] = useState(() => t('holidays.defaultCalendarName'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [errorScope, setErrorScope] = useState(null)
  const [notice, setNotice] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    listHolidayCalendars({ year, company_id: companyId })
      .then((res) => {
        if (cancelled) return
        const list = res?.data || []
        setCalendars(list)
        setSelectedId((prev) => {
          if (list.some((c) => c.id === prev)) return prev
          const sameName = list.find((c) => c.name === preferredName.current)
          return (sameName ?? list[0])?.id ?? null
        })
      })
      .catch((err) => {
        if (cancelled) return
        setError(err)
        setErrorScope('general')
      })
    return () => {
      cancelled = true
    }
  }, [year, companyId, tick])

  useEffect(() => {
    let cancelled = false
    if (!selectedId) return undefined
    getHolidayCalendar(selectedId)
      .then((res) => {
        if (cancelled) return
        setDetail(res.data)
        setFeedUrl(res?.meta?.feed_url || '')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err)
        setErrorScope('general')
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, tick])

  async function run(action, { scope = 'general', onSuccess } = {}) {
    setBusy(true)
    setError(null)
    setErrorScope(null)
    try {
      const res = await action()
      onSuccess?.(res)
      setNotice(res?.message || t('holidays.actionSuccess'))
      setTick((t) => t + 1)
      return res
    } catch (err) {
      setError(err)
      setErrorScope(scope)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function handleCreate(event) {
    event.preventDefault()
    const trimmedName = newName.trim()
    if (!trimmedName) return
    await run(() => createHolidayCalendar({ company_id: companyId, name: trimmedName, year }), {
      scope: 'create',
      onSuccess: (res) => {
        if (res?.data) {
          preferredName.current = res.data.name
          setSelectedId(res.data.id)
        }
      },
    })
  }

  const current = selectedId ? calendars.find((c) => c.id === selectedId) : null
  const shown = current && detail?.id === current.id ? detail : null
  const editable = shown && shown.status !== 'archived'
  const shownHolidays = Array.isArray(shown?.holidays) ? shown.holidays : []
  const holidaysByDate = new Map(shownHolidays.map((h) => [h.holiday_date, h]))

  function selectCalendar(calendar) {
    preferredName.current = calendar.name
    setSelectedId(calendar.id)
  }

  /** เลื่อนเดือน ถ้าข้ามปีจะเปลี่ยนปี แล้ว effect ด้านบนดึงปฏิทินของปีนั้นจาก API */
  function moveMonth(delta) {
    const index = year * 12 + month + delta
    if (current) preferredName.current = current.name
    setYear(Math.floor(index / 12))
    setMonth(((index % 12) + 12) % 12)
  }

  function moveYear(delta) {
    if (current) preferredName.current = current.name
    setYear(year + delta)
  }

  function goToday() {
    const today = todayIsoBangkok()
    if (current) preferredName.current = current.name
    setYear(Number(today.slice(0, 4)))
    setMonth(Number(today.slice(5, 7)) - 1)
    setView('month')
  }

  /** คลิกวัน: วันหยุดเดิมเปิดแก้ไข วันว่างเติมวันที่ในฟอร์มเพิ่มวันหยุด แล้วเลื่อนไปที่ฟอร์ม */
  const pickDate = editable
    ? (iso, holiday) => {
        setForm(
          holiday
            ? { id: holiday.id, holiday_date: holiday.holiday_date, name: holiday.name, type: holiday.type }
            : { id: null, holiday_date: iso, name: '', type: 'company' },
        )
        holidayFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    : null

  const monthHolidays = shownHolidays.filter((h) => h.holiday_date.startsWith(`${year}-${pad2(month + 1)}`))

  return (
    <div className="card-stack">
      <div className="emp-toolbar">
        <div className="emp-chips">
          <button type="button" className="emp-chip" onClick={() => moveYear(-1)} aria-label={t('holidays.prevYearAria')}>‹</button>
          <span className="emp-chip emp-chip--active">{t('holidays.yearLabel', { year, beYear: year + 543 })}</span>
          <button type="button" className="emp-chip" onClick={() => moveYear(1)} aria-label={t('holidays.nextYearAria')}>›</button>
        </div>
        <div className="emp-chips">
          {calendars.map((c) => (
            <button key={c.id} type="button" className={`emp-chip ${c.id === selectedId ? 'emp-chip--active' : ''}`} onClick={() => selectCalendar(c)}>
              {c.name} · {getStatusMeta(c.status, t).label}
            </button>
          ))}
        </div>
      </div>

      <HolidaySummarySection calendar={shown} year={year} />

      <section className="hcal" aria-label={t('holidays.calendarAria')}>
        <div className="hcal-toolbar">
          <div className="emp-chips" role="tablist" aria-label={t('holidays.viewTabsAria')}>
            {[['month', t('holidays.viewMonth')], ['year', t('holidays.viewYear')]].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} className={`emp-chip ${view === id ? 'emp-chip--active' : ''}`} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
            <button type="button" className="emp-chip" onClick={goToday}>{t('holidays.todayBtn')}</button>
          </div>
          {view === 'month' && (
            <div className="hcal-nav">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => moveMonth(-1)} aria-label={t('holidays.prevMonthAria')}>‹</button>
              <strong>{months[month]} {lang === 'en' ? year : year + 543}</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => moveMonth(1)} aria-label={t('holidays.nextMonthAria')}>›</button>
            </div>
          )}
        </div>

        {!shown && <div className="mut">{t('holidays.noCalendarForYear', { year })}</div>}

        {view === 'month' ? (
          <>
            <MonthGrid year={year} month={month} holidaysByDate={holidaysByDate} onPick={pickDate} />
            {monthHolidays.length > 0 && (
              <ul className="hcal-month-list">
                {monthHolidays.map((h) => (
                  <li key={h.id}><strong>{formatDate(h.holiday_date, lang)}</strong> {h.name} · {getTypeLabel(h.type, t)}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="hcal-year">
            {months.map((name, m) => {
              const count = shownHolidays.filter((h) => h.holiday_date.startsWith(`${year}-${pad2(m + 1)}`)).length
              return (
                <button key={name} type="button" className="hcal-mini" onClick={() => { setMonth(m); setView('month') }} aria-label={t('holidays.openMonthAria', { name })}>
                  <span className="hcal-mini__title">{name} <small>{count ? t('holidays.holidayCountShort', { count }) : ''}</small></span>
                  <MonthGrid year={year} month={m} holidaysByDate={holidaysByDate} compact />
                </button>
              )
            })}
          </div>
        )}
        <CalendarLegend />
        {editable && view === 'month' && <div className="mut">{t('holidays.clickDateHint')}</div>}
      </section>

      {error && (
        <ErrorMessage
          error={error}
          showCode
          onDismiss={() => {
            setError(null)
            setErrorScope(null)
          }}
        />
      )}
      <Toast message={notice} onClose={() => setNotice('')} />

      <form className="inline-form-box" onSubmit={handleCreate}>
        <div className="inline-form-box__title">{t('holidays.createTitle', { year })}</div>
        <div className="org-form-grid">
          <FormField label={t('holidays.calendarNameLabel')} htmlFor="cal-name" required error={errorScope === 'create' ? error?.errors?.name : undefined}>
            <input id="cal-name" className="input-control" required value={newName} onChange={(e) => setNewName(e.target.value)} />
          </FormField>
        </div>
        <div className="org-form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !newName.trim()}>{t('holidays.createBtn')}</button>
        </div>
      </form>

      {calendars.length === 0 && <div className="mut">{t('holidays.emptyCalendarsHint', { year })}</div>}

      {shown && (
        <CalendarDetail
          calendar={shown}
          busy={busy}
          editable={editable}
          run={run}
          onDeleted={() => {
            setSelectedId(null)
            setDetail(null)
          }}
          form={form}
          setForm={setForm}
          formRef={holidayFormRef}
          holidayErrors={errorScope === 'holiday' ? error?.errors : null}
          feedUrl={feedUrl}
        />
      )}
    </div>
  )
}

function HolidaySummarySection({ calendar, year }) {
  const { t, lang } = useLang()
  const monthsShort = lang === 'en' ? MONTHS_EN_SHORT : MONTHS_TH_SHORT
  const holidays = Array.isArray(calendar?.holidays) ? calendar.holidays : []
  const total = holidays.length
  const publicCount = holidays.filter((h) => h.type === 'public').length
  const substituteCount = holidays.filter((h) => h.type === 'substitute').length
  const companyCount = holidays.filter((h) => h.type === 'company').length
  const autoCount = holidays.filter((h) => isAutoSource(h.source)).length
  const manualCount = total - autoCount

  const monthCounts = Array.from({ length: 12 }, () => 0)
  for (const h of holidays) {
    const parts = typeof h.holiday_date === 'string' ? h.holiday_date.split('-') : []
    const monthIndex = Number(parts[1]) - 1
    if (monthIndex >= 0 && monthIndex < 12) {
      monthCounts[monthIndex] += 1
    }
  }
  const maxMonthCount = Math.max(1, ...monthCounts)
  const displayYear = Number(calendar?.year || year || 0)
  const thaiYear = displayYear + 543
  const statusLabel = calendar ? getStatusMeta(calendar.status, t).label : t('holidays.noCalendarStatus')

  return (
    <section className="hol-summary" aria-label={t('holidays.summaryAria')}>
      <div className="hol-kpi-grid">
        <div className="hol-kpi">
          <span className="hol-kpi__label">{t('holidays.kpiTotalLabel')}</span>
          <strong className="hol-kpi__val">{t('holidays.daysCount', { count: total })}</strong>
          <span className="hol-kpi__sub">{t('holidays.yearBeSub', { year: displayYear, beYear: thaiYear })}</span>
        </div>
        <div className="hol-kpi">
          <span className="hol-kpi__label">{t('holidays.kpiPublicSubLabel')}</span>
          <strong className="hol-kpi__val">{t('holidays.daysCount', { count: publicCount + substituteCount })}</strong>
          <span className="hol-kpi__sub">{t('holidays.kpiPublicSubDetail', { publicCount, substituteCount })}</span>
        </div>
        <div className="hol-kpi">
          <span className="hol-kpi__label">{t('holidays.kpiCompanyLabel')}</span>
          <strong className="hol-kpi__val">{t('holidays.daysCount', { count: companyCount })}</strong>
          <span className="hol-kpi__sub">{t('holidays.kpiCompanySub', { autoCount, manualCount })}</span>
        </div>
        <div className="hol-kpi">
          <span className="hol-kpi__label">{t('holidays.kpiEmployeesLabel')}</span>
          <strong className="hol-kpi__val">{t('holidays.personsCount', { count: calendar?.employees_count ?? 0 })}</strong>
          <span className="hol-kpi__sub">{t('holidays.kpiStatusSub', { status: statusLabel })}</span>
        </div>
      </div>

      <div className="hol-chart-box">
        <div className="hol-chart-box__head">
          <div>
            <h3 className="hol-chart-box__title">{t('holidays.chartTitle', { year: displayYear, beYear: thaiYear })}</h3>
            <div className="mut">{t('holidays.chartSubtitle')}</div>
          </div>
          <StatusBadge variant="info" label={t('holidays.holidayCountShort', { count: total })} showDot={false} />
        </div>
        <div className="hol-m12-bars" role="img" aria-label={t('holidays.chartAria', { total })}>
          {monthCounts.map((count, idx) => {
            const heightPct = count > 0 ? Math.max(16, Math.round((count / maxMonthCount) * 100)) : 8
            return (
              <div key={monthsShort[idx]} className="hol-m12-col">
                <span className="hol-m12-cnt">{count > 0 ? count : ''}</span>
                <div
                  className={`hol-m12-bar ${count === 0 ? 'hol-m12-bar--zero' : ''}`}
                  style={{ height: `${heightPct}%` }}
                  title={`${monthsShort[idx]}: ${t('holidays.daysCount', { count })}`}
                />
                <span className="hol-m12-lbl">{monthsShort[idx]}</span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/** ปฏิทินรายเดือน: วันหยุดแสดงชื่อและสีตามประเภท คลิกวันเพื่อเพิ่มหรือแก้วันหยุด */
function MonthGrid({ year, month, holidaysByDate, onPick, compact = false }) {
  const { t, lang } = useLang()
  const months = lang === 'en' ? MONTHS_EN : MONTHS_TH
  const weekdays = lang === 'en' ? WEEKDAYS_EN : WEEKDAYS_TH
  const today = todayIsoBangkok()
  return (
    <div className={`hcal-grid ${compact ? 'hcal-grid--compact' : ''}`} role="grid" aria-label={`${months[month]} ${lang === 'en' ? year : year + 543}`}>
      {weekdays.map((d, i) => (
        <div key={d} className={`hcal-head ${i === 0 || i === 6 ? 'hcal-weekend' : ''}`} role="columnheader">{d}</div>
      ))}
      {monthCells(year, month).map((day, index) => {
        if (day === null) return <div key={`blank-${index}`} className="hcal-cell hcal-cell--blank" />
        const iso = toIsoDate(year, month, day)
        const holiday = holidaysByDate.get(iso)
        const weekday = index % 7
        const classes = [
          'hcal-cell',
          holiday ? `hcal-cell--${holiday.type}` : '',
          weekday === 0 || weekday === 6 ? 'hcal-weekend' : '',
          iso === today ? 'hcal-cell--today' : '',
        ].filter(Boolean).join(' ')
        const title = holiday ? `${holiday.name} (${getTypeLabel(holiday.type, t)})` : undefined
        const content = (
          <>
            <span className="hcal-day">{day}</span>
            {holiday && !compact && <span className="hcal-name">{holiday.name}</span>}
          </>
        )
        // ช่องที่คลิกไม่ได้ (เช่นปฏิทินย่อในมุมมองทั้งปีซึ่งอยู่ในปุ่มอยู่แล้ว) ใช้ div เพราะห้ามซ้อนปุ่มในปุ่ม
        return onPick ? (
          <button key={iso} type="button" role="gridcell" className={classes} title={title} onClick={() => onPick(iso, holiday)}>
            {content}
          </button>
        ) : (
          <div key={iso} role="gridcell" className={classes} title={title}>
            {content}
          </div>
        )
      })}
    </div>
  )
}

function CalendarLegend() {
  const { t } = useLang()
  return (
    <div className="hcal-legend">
      {['public', 'substitute', 'company'].map((type) => (
        <span key={type}><i className={`hcal-swatch hcal-cell--${type}`} /> {getTypeLabel(type, t)}</span>
      ))}
      <span><i className="hcal-swatch hcal-cell--today" /> {t('holidays.todayBtn')}</span>
    </div>
  )
}

function CalendarDetail({ calendar, busy, editable, run, onDeleted, form, setForm, formRef, holidayErrors, feedUrl }) {
  const { t, lang } = useLang()
  const [confirmTarget, setConfirmTarget] = useState(null)
  const holidays = Array.isArray(calendar?.holidays) ? calendar.holidays : []

  async function submit(event) {
    event.preventDefault()
    const trimmedName = form.name.trim()
    if (!form.holiday_date || !trimmedName) return
    const payload = { holiday_date: form.holiday_date, name: trimmedName, type: form.type }
    await run(() => (form.id ? updateHoliday(form.id, payload) : createHoliday(calendar.id, payload)), {
      scope: 'holiday',
      onSuccess: () => setForm(EMPTY_FORM),
    })
  }

  function handleDeleteHoliday(holiday) {
    setConfirmTarget({ type: 'holiday', holiday })
  }

  function handleDeleteCalendar() {
    setConfirmTarget({ type: 'calendar' })
  }

  async function handleConfirmDelete() {
    if (!confirmTarget) return
    const target = confirmTarget
    setConfirmTarget(null)
    if (target.type === 'holiday') {
      await run(() => deleteHoliday(target.holiday.id), {
        onSuccess: () => {
          if (form.id === target.holiday.id) setForm(EMPTY_FORM)
        },
      })
    } else if (target.type === 'calendar') {
      await run(() => deleteHolidayCalendar(calendar.id), {
        onSuccess: () => onDeleted(),
      })
    }
  }

  const setStatus = (status) => run(() => updateHolidayCalendar(calendar.id, { name: calendar.name, status }))

  const columns = [
    { key: 'holiday_date', label: t('holidays.colDate'), render: (h) => formatDate(h.holiday_date, lang) },
    { key: 'name', label: t('holidays.colName'), render: (h) => <span className="user-cell__name">{h.name}</span> },
    { key: 'type', label: t('holidays.colType'), render: (h) => getTypeLabel(h.type, t) },
    {
      key: 'source',
      label: t('holidays.colSource'),
      render: (h) => (
        <StatusBadge
          variant={isAutoSource(h.source) ? 'info' : 'neutral'}
          label={isAutoSource(h.source) ? t('holidays.sourceAuto') : t('holidays.sourceManual')}
          showDot={false}
        />
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (h) =>
        editable && (
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setForm({ id: h.id, holiday_date: h.holiday_date, name: h.name, type: h.type })
                formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
              }}
            >
              {t('holidays.editBtn')}
            </button>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => handleDeleteHoliday(h)}>
              {t('holidays.deleteBtn')}
            </button>
          </div>
        ),
    },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">
            {t('holidays.calendarHeading', { name: calendar.name, year: calendar.year })}
          </h2>
          <div className="emp-badges">
            <StatusBadge {...getStatusMeta(calendar.status, t)} showDot={false} />
            <StatusBadge variant="neutral" label={t('holidays.calendarStatsBadge', { holidays: holidays.length, employees: calendar.employees_count ?? 0 })} showDot={false} />
          </div>
        </div>
        <div className="row-actions emp-actions">
          {editable && (
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => importThaiHolidays(calendar.id))}>
              {busy ? t('common.processing') : t('holidays.importThaiBtn')}
            </button>
          )}
          {calendar.status === 'draft' && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus('active')}>{t('holidays.activateBtn')}</button>}
          {calendar.status === 'active' && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus('archived')}>{t('holidays.archiveBtn')}</button>}
          {calendar.status === 'archived' && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus('active')}>{t('holidays.restoreBtn')}</button>}
          {calendar.status !== 'active' && (
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={handleDeleteCalendar}>
              {t('holidays.deleteCalendarBtn')}
            </button>
          )}
        </div>
      </div>
      <div className="mut">
        {t('holidays.importHint')}
      </div>

      {editable && (
        <div className="inline-form-box">
          <div className="inline-form-box__title">{t('holidays.icsTitle')}</div>
          <ol className="hcal-upload-steps">
            <li>
              {feedUrl ? (
                <a href={feedUrl} target="_blank" rel="noopener noreferrer" download>{t('holidays.icsDownloadLink')}</a>
              ) : (
                t('holidays.icsDownloadFallback')
              )}
            </li>
            <li>
              <label className="btn btn-secondary btn-sm hcal-upload">
                {busy ? t('holidays.icsUploading') : t('holidays.icsUploadBtn')}
                <input
                  type="file"
                  accept=".ics,text/calendar"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) run(() => importThaiHolidaysFile(calendar.id, file))
                  }}
                />
              </label>
              <span className="mut"> {t('holidays.icsUploadHint', { year: calendar.year })}</span>
            </li>
          </ol>
        </div>
      )}

      {editable && (
        <form ref={formRef} className="inline-form-box" onSubmit={submit}>
          <div className="inline-form-box__title">{form.id ? t('holidays.editHolidayTitle') : t('holidays.addHolidayTitle')}</div>
          <div className="org-form-grid">
            <FormField label={t('holidays.colDate')} htmlFor="h-date" required error={holidayErrors?.holiday_date}>
              <DateInput
                id="h-date"
                required
                min={`${calendar.year}-01-01`}
                max={`${calendar.year}-12-31`}
                value={form.holiday_date}
                onChange={(e) => setForm({ ...form, holiday_date: e.target.value })}
              />
            </FormField>
            <FormField label={t('holidays.colName')} htmlFor="h-name" required error={holidayErrors?.name}>
              <input
                id="h-name"
                required
                className="input-control"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={t('holidays.namePlaceholder')}
              />
            </FormField>
            <FormField label={t('holidays.colType')} htmlFor="h-type" required error={holidayErrors?.type}>
              <select id="h-type" className="input-control" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {['public', 'substitute', 'company'].map((value) => (
                  <option key={value} value={value}>{getTypeLabel(value, t)}</option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="org-form-actions">
            {form.id && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm(EMPTY_FORM)}>{t('common.cancel')}</button>}
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !form.holiday_date || !form.name.trim()}>
              {form.id ? t('common.save') : t('holidays.addHolidayBtn')}
            </button>
          </div>
        </form>
      )}

      <DataTable columns={columns} rows={holidays} emptyMessage={t('holidays.emptyHolidays')} />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.type === 'calendar'
            ? t('holidays.deleteCalendarBtn')
            : t('holidays.deleteBtn')
        }
        description={
          confirmTarget?.type === 'calendar'
            ? t('holidays.confirmDeleteCalendar', { name: calendar.name, year: calendar.year })
            : confirmTarget?.type === 'holiday'
              ? t('holidays.confirmDeleteHoliday', {
                  name: confirmTarget.holiday.name,
                  date: formatDate(confirmTarget.holiday.holiday_date, lang),
                })
              : ''
        }
        confirmLabel={
          confirmTarget?.type === 'calendar'
            ? t('holidays.deleteCalendarBtn')
            : t('holidays.deleteBtn')
        }
        variant="danger"
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  )
}

/** ติ๊กวันสำคัญของไทยที่บริษัทหยุด ตั้งครั้งเดียว ระบบใช้กับการนำเข้าทุกปี */
function ThaiHolidaysTab({ companyId }) {
  const { t } = useLang()
  const [items, setItems] = useState([])
  const [checked, setChecked] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    listThaiHolidays(companyId)
      .then((res) => {
        if (cancelled) return
        setItems(res?.data || [])
        setChecked(new Set((res?.data || []).filter((i) => i.observed).map((i) => i.id)))
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [companyId, tick])

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      const res = await action()
      setNotice(res?.message || t('holidays.actionSuccess'))
      setTick((t) => t + 1)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  function toggle(id) {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const groups = [
    ['public', t('holidays.thaiGroupPublic')],
    ['observance', t('holidays.thaiGroupObservance')],
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">{t('holidays.thaiTitle')}</h2>
          <div className="mut">{t('holidays.thaiSubtitle')}</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(syncThaiHolidays)}>
          {t('holidays.syncThaiBtn')}
        </button>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      <Toast message={notice} onClose={() => setNotice('')} />
      {items.length === 0 && <div className="mut">{t('holidays.thaiEmpty')}</div>}

      {groups.map(([kind, title]) => {
        const list = items.filter((i) => i.kind === kind)
        if (list.length === 0) return null
        return (
          <fieldset key={kind} className="inline-form-box">
            <legend className="inline-form-box__title">{title}</legend>
            <div className="org-form-grid">
              {list.map((item) => (
                <label key={item.id} className="thai-holiday-option">
                  <input type="checkbox" checked={checked.has(item.id)} onChange={() => toggle(item.id)} disabled={busy} /> {item.name}
                </label>
              ))}
            </div>
          </fieldset>
        )
      })}

      {items.length > 0 && (
        <div className="org-form-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => updateThaiHolidayPreferences(companyId, [...checked]))}>
            {t('holidays.saveThaiBtn')}
          </button>
        </div>
      )}
    </div>
  )
}
