import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  applyCalendarToCompany,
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
import CalendarIcon from '../../components/calendar/CalendarIcon.jsx'
import UpcomingEventsBanner from '../../components/calendar/UpcomingEventsBanner.jsx'
import { eventDetail, eventKey, groupEventsByDate, leaveText, useCompanyCalendarEvents } from '../../components/calendar/useCalendarEvents.js'
import { ConfirmDialog, DataTable, DateInput, EmployeeAvatar, ErrorMessage, FormField, FormModal, InternTag, Pagination, SelectDropdown, StatusBadge, Toast } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
// ปฏิทินรายเดือนใช้สไตล์ช่องและ icon เดียวกับหน้าลงเวลา (att-hm-*)
import './attendance.css'
import './organization.css'
import './users.css'
import './employees/employees.css'
import './holidays.css'

const MONTHS_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// วิธีใช้งาน (ปุ่ม i) แบ่งหัวข้อตามแท็บของหน้า
const GUIDE_SECTIONS = [
  ['holidays.tabCalendar', ['pickDay', 'filter', 'yearView']],
  ['holidays.tabManage', ['editDelete', 'import', 'files', 'status', 'copy', 'useForCompany', 'deleteCalendar']],
  ['holidays.tabThai', ['observed', 'applyObserved']],
  ['holidays.guide.nextYearTitle', ['autoDraft', 'autoSwitch']],
]
const EMPTY_FORM = { id: null, holiday_date: '', name: '', type: 'company' }
// Dropdown "แสดงผล" ของปฏิทิน: รวมทั้งหมด หรือแยกวันหยุด วันเกิด วันลา (ใช้กับมุมมองเดือน ทั้งปี แถบแจ้งเตือน และรายการใต้ปฏิทิน)
const SHOW_OPTIONS = [
  ['all', 'calendarEvents.showAll'],
  ['holidays', 'calendarEvents.showHolidays'],
  ['birthdays', 'calendarEvents.showBirthdays'],
  ['leaves', 'calendarEvents.showLeaves'],
]
const SHOW_TYPES = { all: ['holiday', 'birthday', 'leave'], holidays: ['holiday'], birthdays: ['birthday'], leaves: ['leave'] }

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

// สร้าง Intl.DateTimeFormat ครั้งเดียวต่อภาษา (สร้างใหม่ทุกช่องปฏิทินช้า มุมมองทั้งปีมี 365 ช่อง)
const DATE_FORMATTERS = {}
const TODAY_FORMATTER = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' })

function formatDate(value, lang) {
  const locale = lang === 'en' ? 'en-US' : 'th-TH'
  DATE_FORMATTERS[locale] ??= new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Bangkok',
  })
  return DATE_FORMATTERS[locale].format(new Date(`${value}T00:00:00+07:00`))
}

function todayIsoBangkok() {
  return TODAY_FORMATTER.format(new Date())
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
  const [guideOpen, setGuideOpen] = useState(false)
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

  const companyPicker = isSA && companies.length > 1 && (
    <SelectDropdown className="input-control emp-search" aria-label={t('holidays.selectCompanyAria')} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
      {companies.map((c) => (
        <option key={c.id} value={String(c.id)}>
          {c.label || `${c.name} — ${c.branch}`}
        </option>
      ))}
    </SelectDropdown>
  )

  return (
    <div className="page-stack">
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <section className="card card-stack hol-page">
        <div className="hol-tabs-head">
          <div className="tabs-bar" role="tablist" aria-label={t('holidays.tabsAria')}>
            {[
              ['calendar', t('holidays.tabCalendar')],
              ['manage', t('holidays.tabManage')],
              ['thai', t('holidays.tabThai')],
            ].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-btn ${tab === id ? 'tab-btn--active' : ''}`} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {/* ปุ่ม i แบบเดียวกับหน้าลงเวลา */}
          <button type="button" className="ci-info-btn" onClick={() => setGuideOpen(true)} aria-label={t('holidays.guide.title')} title={t('holidays.guide.title')}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" />
              <line x1="12" y1="11" x2="12" y2="16" />
              <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>

        {/* คงไว้ตลอดทุกแท็บ เพื่อให้ปีและปฏิทินที่เลือกไม่หายเมื่อสลับแท็บ */}
        {companyId && <CalendarTabs key={companyId} companyId={Number(companyId)} section={tab} companyPicker={companyPicker} />}
        {companyId && tab === 'thai' && (
          <>
            {companyPicker && <div className="hol-head">{companyPicker}</div>}
            <ThaiHolidaysTab key={companyId} companyId={isSA ? Number(companyId) : null} />
          </>
        )}
      </section>

      <FormModal open={guideOpen} title={t('holidays.guide.title')} onClose={() => setGuideOpen(false)}>
        <div className="hol-guide">
          {GUIDE_SECTIONS.map(([heading, items]) => (
            <section key={heading}>
              <h3 className="hol-guide__heading">{t(heading)}</h3>
              <ul>
                {items.map((key) => <li key={key}>{t(`holidays.guide.${key}`)}</li>)}
              </ul>
            </section>
          ))}
        </div>
      </FormModal>
    </div>
  )
}

/** แท็บตารางวันหยุดและจัดการวันหยุด · ใช้ปีและปฏิทินที่เลือกร่วมกัน (section อื่น = ซ่อน แต่คงค่าไว้) · เพิ่ม แก้ไข ลบ นำเข้า และสร้างปฏิทินเปิดเป็น popup */
function CalendarTabs({ companyId, section, companyPicker }) {
  const { t, lang } = useLang()
  const months = lang === 'en' ? MONTHS_EN : MONTHS_TH
  const [year, setYear] = useState(() => Number(todayIsoBangkok().slice(0, 4)))
  const [month, setMonth] = useState(() => Number(todayIsoBangkok().slice(5, 7)) - 1)
  const [view, setView] = useState('month')
  const [show, setShow] = useState('all')
  const [calendars, setCalendars] = useState([])
  const [loadedYear, setLoadedYear] = useState(null) // ปีของ calendars ที่โหลดเสร็จแล้ว
  const [selectedId, setSelectedId] = useState(null)
  // เลื่อนข้ามปีแล้วเลือกปฏิทินชื่อเดียวกันของปีใหม่ เพราะปฏิทินแยกแถวตามปี (HOLIDAY_CALENDAR.year)
  const preferredName = useRef(null)
  const [modal, setModal] = useState(null) // null | 'holiday' | 'import' | 'create'
  const [form, setForm] = useState(EMPTY_FORM)

  const [detail, setDetail] = useState(null)
  const [feedUrl, setFeedUrl] = useState('')
  const [newName, setNewName] = useState(() => t('holidays.defaultCalendarName'))
  const [copyFrom, setCopyFrom] = useState('') // '' = ปฏิทินว่าง
  const [copyOptions, setCopyOptions] = useState([]) // ปฏิทินทุกปีของบริษัท โหลดเมื่อเปิด popup สร้างปฏิทิน
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [errorScope, setErrorScope] = useState(null)
  const [notice, setNotice] = useState('')
  const [tick, setTick] = useState(0)
  const [dayModal, setDayModal] = useState(null) // { iso, holiday, events }

  useEffect(() => {
    let cancelled = false
    listHolidayCalendars({ year, company_id: companyId })
      .then((res) => {
        if (cancelled) return
        const list = res?.data || []
        setCalendars(list)
        setLoadedYear(year)
        setSelectedId((prev) => {
          if (list.some((c) => c.id === prev)) return prev
          const sameName = list.find((c) => c.name === preferredName.current)
          return (sameName ?? list.find((c) => c.status === 'active') ?? list[0])?.id ?? null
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
        setDetail({ ...res.data, other_employees: res?.meta?.other_employees ?? null })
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

  function clearError() {
    setError(null)
    setErrorScope(null)
  }

  function openModal(name) {
    clearError()
    setModal(name)
  }

  function closeModal() {
    clearError()
    setModal(null)
  }

  function openCreateForm() {
    setCopyFrom('')
    openModal('create')
    listHolidayCalendars({ company_id: companyId })
      .then((res) => setCopyOptions(res?.data || []))
      .catch((err) => {
        setError(err)
        setErrorScope('general')
      })
  }

  /** เปิด popup วันหยุด: มี holiday = แก้ไข · มีเฉพาะ iso = เพิ่มโดยเติมวันที่ให้ */
  function openHolidayForm(holiday, iso = '') {
    setForm(
      holiday
        ? { id: holiday.id, holiday_date: holiday.holiday_date, name: holiday.name, type: holiday.type }
        : { ...EMPTY_FORM, holiday_date: iso },
    )
    openModal('holiday')
  }

  async function handleSaveHoliday(event) {
    event.preventDefault()
    const name = form.name.trim()
    if (!form.holiday_date || !name) return
    const payload = { holiday_date: form.holiday_date, name, type: form.type }
    await run(() => (form.id ? updateHoliday(form.id, payload) : createHoliday(shown.id, payload)), { scope: 'holiday', onSuccess: () => setModal(null) })
  }

  async function handleCreate(event) {
    event.preventDefault()
    const trimmedName = newName.trim()
    if (!trimmedName) return
    await run(() => createHolidayCalendar({ company_id: companyId, name: trimmedName, year, copy_from_id: copyFrom ? Number(copyFrom) : null }), {
      scope: 'create',
      onSuccess: (res) => {
        setModal(null)
        if (res?.data) {
          preferredName.current = res.data.name
          setSelectedId(res.data.id)
        }
      },
    })
  }

  // ระหว่างโหลดปีใหม่ calendars ยังเป็นของปีเดิม ห้ามแสดงให้จัดการภายใต้หัวปีใหม่
  const current = calendars.find((c) => c.id === selectedId && Number(c.year) === year) ?? null
  const shown = current && detail?.id === current.id ? detail : null
  // ยังโหลดไม่เสร็จ ไม่ถือว่าปีนั้นไม่มีปฏิทิน
  const noCalendar = loadedYear === year && calendars.length === 0
  const editable = shown && shown.status !== 'archived'
  const shownHolidays = useMemo(() => (Array.isArray(shown?.holidays) ? shown.holidays : []), [shown])
  const holidaysByDate = useMemo(() => new Map(shownHolidays.map((h) => [h.holiday_date, h])), [shownHolidays])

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

  // Feature 9 · ปฏิทินรวม: วันเกิด (EMPLOYEE_PROFILE.birth_date ที่ HR กรอก) และวันลาของทุกคนในบริษัทที่เลือก ทั้งปี
  // เหตุการณ์ใกล้ถึง = วันหยุดของปฏิทินที่กำลังดู + วันเกิด + วันลา · กรองตาม dropdown "แสดงผล"
  const companyEvents = useCompanyCalendarEvents(year, companyId, shown?.id ?? null)
  const types = SHOW_TYPES[show]
  const showHolidays = types.includes('holiday')
  // คำนวณซ้ำเฉพาะเมื่อข้อมูลหรือตัวเลือกแสดงผลเปลี่ยน ไม่ใช่ทุกครั้งที่พิมพ์ใน popup
  const visibleEvents = useMemo(() => companyEvents.events.filter((e) => types.includes(e.type)), [companyEvents.events, types])
  const eventsByDate = useMemo(() => groupEventsByDate(visibleEvents), [visibleEvents])
  const visibleHolidaysByDate = useMemo(() => (showHolidays ? holidaysByDate : new Map()), [showHolidays, holidaysByDate])
  // จำนวนวันหยุด วันเกิด วันลา ต่อเดือน (index 0–11) ผ่านข้อมูลรอบเดียว ใช้กับหัวปฏิทินย่อทั้งปี
  const monthCounts = useMemo(() => {
    const counts = Array.from({ length: 12 }, () => ({ holiday: 0, birthday: 0, leave: 0 }))
    if (showHolidays) for (const h of shownHolidays) counts[Number(h.holiday_date.slice(5, 7)) - 1].holiday += 1
    for (const e of visibleEvents) if (e.date.startsWith(`${year}-`)) counts[Number(e.date.slice(5, 7)) - 1][e.type] += 1
    return counts
  }, [showHolidays, shownHolidays, visibleEvents, year])
  const monthPrefix = `${year}-${pad2(month + 1)}`
  const monthHolidays = showHolidays ? shownHolidays.filter((h) => h.holiday_date.startsWith(monthPrefix)) : []
  const monthBirthdays = visibleEvents.filter((e) => e.type === 'birthday' && e.date.startsWith(monthPrefix))
  const monthLeaves = visibleEvents.filter((e) => e.type === 'leave' && e.date.startsWith(monthPrefix))

  if (!['calendar', 'manage'].includes(section)) return null

  const errorBox = error && <ErrorMessage error={error} showCode onDismiss={clearError} />
  // จุดสีแสดงเฉพาะฉบับที่ใช้งานอยู่ ให้แยกจากฉบับอื่นได้ทันที
  const calendarBadge = (c) => <StatusBadge {...getStatusMeta(c.status, t)} showDot={c.status === 'active'} />

  return (
    <div className="card-stack">
      <div className="hol-head">
        {companyPicker}
        <div className="emp-chips">
          <button type="button" className="emp-chip" onClick={() => moveYear(-1)} aria-label={t('holidays.prevYearAria')}>‹</button>
          <span className="emp-chip emp-chip--active">{t('holidays.yearLabel', { year, beYear: year + 543 })}</span>
          <button type="button" className="emp-chip" onClick={() => moveYear(1)} aria-label={t('holidays.nextYearAria')}>›</button>
          {year !== Number(todayIsoBangkok().slice(0, 4)) && (
            <button type="button" className="emp-chip" onClick={goToday}>
              {t('holidays.currentYearBtn')}
            </button>
          )}
        </div>
        {calendars.length > 1 ? (
          <SelectDropdown className="input-control" aria-label={t('holidays.selectCalendarAria')} value={String(selectedId ?? '')} onChange={(e) => selectCalendar(calendars.find((c) => String(c.id) === e.target.value))}
            badges={Object.fromEntries(calendars.map((c) => [c.id, calendarBadge(c)]))}>
            {calendars.map((c) => (
              <option key={c.id} value={String(c.id)}>{c.name}</option>
            ))}
          </SelectDropdown>
        ) : (
          <div className="emp-chips hol-head__calendars">
            {calendars.map((c) => (
              <Fragment key={c.id}>
                <span className="emp-chip emp-chip--active">{c.name}</span>
                {calendarBadge(c)}
              </Fragment>
            ))}
          </div>
        )}
      </div>

      {!modal && errorBox}
      <Toast message={notice} onClose={() => setNotice('')} />

      {section === 'calendar' && (
      <>
      {(shown || noCalendar) && <HolidaySummary calendar={shown} year={year} />}
      <UpcomingEventsBanner upcoming={companyEvents.upcoming.filter((e) => types.includes(e.type))} alertDays={companyEvents.alertDays} />
      <section className="hcal" aria-label={t('holidays.calendarAria')}>
        <div className="hcal-toolbar">
          <div className="emp-chips" role="tablist" aria-label={t('holidays.viewTabsAria')}>
            {[['month', t('holidays.viewMonth')], ['year', t('holidays.viewYear')]].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} className={`emp-chip ${view === id ? 'emp-chip--active' : ''}`} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </div>
          <label className="hol-show">
            <span>{t('calendarEvents.showLabel')}</span>
            <SelectDropdown className="input-control" value={show} onChange={(e) => setShow(e.target.value)}>
              {SHOW_OPTIONS.map(([id, key]) => (
                <option key={id} value={id}>{t(key)}</option>
              ))}
            </SelectDropdown>
          </label>
          {view === 'month' && (
            <div className="hcal-nav">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => moveMonth(-1)} aria-label={t('holidays.prevMonthAria')}>‹</button>
              <strong>{months[month]} {lang === 'en' ? year : year + 543}</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => moveMonth(1)} aria-label={t('holidays.nextMonthAria')}>›</button>
            </div>
          )}
        </div>

        {noCalendar && showHolidays && <div className="mut">{t('holidays.noCalendarForYear', { year })}</div>}

        {view === 'month' ? (
          <div className="hol-cal-grid">
            <div className="hol-cal-grid__main">
              <HeatmapMonth
                year={year}
                month={month}
                holidaysByDate={visibleHolidaysByDate}
                eventsByDate={eventsByDate}
                onPick={(iso, holiday) => (editable && showHolidays ? openHolidayForm(holiday, iso) : setDayModal({ iso, holiday, events: eventsByDate.get(iso) || [] }))}
              />
              <HeatmapLegend types={types} />
              {editable && showHolidays && <div className="mut hol-cal-grid__hint">{t('holidays.clickDateHint')}</div>}
            </div>
            <aside className="hol-cal-grid__side" aria-label={t('holidays.eventFilter.title')}>
              <MonthEventsPanel
                holidays={monthHolidays}
                birthdays={monthBirthdays}
                leaves={monthLeaves}
                visibleTypes={types}
              />
            </aside>
          </div>
        ) : (
          <div className="hcal-year">
            {months.map((name, m) => {
              const { holiday, birthday, leave } = monthCounts[m]
              const counts = [
                holiday && t('calendarEvents.countHolidays', { count: holiday }),
                birthday && t('calendarEvents.countBirthdays', { count: birthday }),
                leave && t('calendarEvents.countLeaves', { count: leave }),
              ].filter(Boolean)
              return (
                <button key={name} type="button" className="hcal-mini" onClick={() => { setMonth(m); setView('month') }} aria-label={t('holidays.openMonthAria', { name })}>
                  <span className="hcal-mini__title">{name} <small>{counts.join(' · ')}</small></span>
                  <MiniMonth year={year} month={m} holidaysByDate={visibleHolidaysByDate} eventsByDate={eventsByDate} />
                </button>
              )
            })}
          </div>
        )}
        {view === 'year' && <HeatmapLegend types={types} />}
      </section>
      </>
      )}

      {section === 'manage' && shown && (
        <CalendarDetail
          calendar={shown}
          busy={busy}
          editable={editable}
          run={run}
          onDeleted={() => {
            setSelectedId(null)
            setDetail(null)
          }}
          onOpenHoliday={openHolidayForm}
          onOpenImport={() => openModal('import')}
          onOpenCreate={openCreateForm}
        />
      )}
      {section === 'manage' && noCalendar && (
        <>
          <div className="mut">{t('holidays.emptyCalendarsHint', { year })}</div>
          <div>
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreateForm}>{t('holidays.createBtn')}</button>
          </div>
        </>
      )}

      <FormModal open={modal === 'holiday' && Boolean(shown)} size="sm" busy={busy} title={form.id ? t('holidays.editHolidayTitle') : t('holidays.addHolidayTitle')} onClose={closeModal}>
        <HolidayForm year={year} form={form} setForm={setForm} busy={busy} errorBox={errorBox} fieldErrors={errorScope === 'holiday' ? error?.errors : null} onSubmit={handleSaveHoliday} onCancel={closeModal} />
        {/* เปิดจากปฏิทิน: แสดงวันลาและวันเกิดของวันนั้นใต้ฟอร์ม */}
        {section === 'calendar' && eventsByDate.has(form.holiday_date) && (
          <div className="hol-day-detail hol-day-detail--below-form"><DayEvents events={eventsByDate.get(form.holiday_date)} /></div>
        )}
      </FormModal>

      <FormModal open={modal === 'import' && Boolean(shown)} busy={busy} title={t('holidays.importTitle')} onClose={closeModal}>
        <ImportPanel year={year} busy={busy} errorBox={errorBox} feedUrl={feedUrl}
          onImportThai={() => run(() => importThaiHolidays(shown.id), { onSuccess: () => setModal(null) })}
          onImportFile={(file) => run(() => importThaiHolidaysFile(shown.id, file), { onSuccess: () => setModal(null) })}
        />
      </FormModal>

      <FormModal open={modal === 'create'} size="sm" busy={busy} title={t('holidays.createTitle', { year })} onClose={closeModal}>
        <form className="hol-modal-form" onSubmit={handleCreate}>
          {errorBox}
          <FormField label={t('holidays.calendarNameLabel')} htmlFor="cal-name" required error={errorScope === 'create' ? error?.errors?.name : undefined}>
            <input id="cal-name" className="input-control" required value={newName} onChange={(e) => setNewName(e.target.value)} />
          </FormField>
          <FormField label={t('holidays.copyFromLabel')} htmlFor="cal-copy" error={errorScope === 'create' ? error?.errors?.copy_from_id : undefined}>
            <SelectDropdown id="cal-copy" className="input-control" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">{t('holidays.copyFromBlank')}</option>
              {copyOptions.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {t(Number(c.year) === year ? 'holidays.calendarHeading' : 'holidays.copyFromOtherYear', { name: c.name, year: c.year })}
                </option>
              ))}
            </SelectDropdown>
          </FormField>
          <div className="dialog-panel__actions">
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={closeModal}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !newName.trim()}>{t('holidays.createBtn')}</button>
          </div>
        </form>
      </FormModal>

      {dayModal && (
        <HolidayDayDetailModal
          iso={dayModal.iso}
          holiday={dayModal.holiday}
          events={dayModal.events}
          onClose={() => setDayModal(null)}
        />
      )}
    </div>
  )
}

/** ฟอร์มเพิ่มและแก้ไขวันหยุดใน popup */
function HolidayForm({ year, form, setForm, busy, errorBox, fieldErrors, onSubmit, onCancel }) {
  const { t } = useLang()
  return (
    <form className="hol-modal-form" onSubmit={onSubmit}>
      {errorBox}
      <FormField label={t('holidays.colDate')} htmlFor="h-date" required error={fieldErrors?.holiday_date}>
        <DateInput
          id="h-date"
          required
          min={`${year}-01-01`}
          max={`${year}-12-31`}
          value={form.holiday_date}
          onChange={(e) => setForm({ ...form, holiday_date: e.target.value })}
        />
      </FormField>
      <FormField label={t('holidays.colName')} htmlFor="h-name" required error={fieldErrors?.name}>
        <input
          id="h-name"
          required
          className="input-control"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder={t('holidays.namePlaceholder')}
        />
      </FormField>
      <FormField label={t('holidays.colType')} htmlFor="h-type" required error={fieldErrors?.type}>
        <SelectDropdown id="h-type" className="input-control" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          {['public', 'substitute', 'company'].map((value) => (
            <option key={value} value={value}>{getTypeLabel(value, t)}</option>
          ))}
        </SelectDropdown>
      </FormField>
      <div className="dialog-panel__actions">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !form.holiday_date || !form.name.trim()}>
          {form.id ? t('common.save') : t('holidays.addHolidayBtn')}
        </button>
      </div>
    </form>
  )
}

/** เนื้อหา popup นำเข้าวันหยุด: วันหยุดราชการไทย หรือไฟล์ .xlsx .xls .csv .ics */
function ImportPanel({ year, busy, errorBox, feedUrl, onImportThai, onImportFile }) {
  const { t } = useLang()
  return (
    <div className="hol-modal-form">
      {errorBox}
      <div className="mut">{t('holidays.importHint')}</div>
      <div>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={onImportThai}>
          {busy ? t('common.processing') : t('holidays.importThaiBtn')}
        </button>
      </div>
      <section className="hol-import-file">
        <h3 className="hol-import-file__title">{t('holidays.icsTitle')}</h3>
        <ol className="hcal-upload-steps">
          <li className="hcal-upload-links">
            <a href="/templates/holiday-template.xlsx" download>{t('holidays.templateDownloadLink')}</a>
            {feedUrl && <a href={feedUrl} target="_blank" rel="noopener noreferrer" download>{t('holidays.icsDownloadLink')}</a>}
          </li>
          <li>
            <label className="btn btn-secondary btn-sm hcal-upload">
              {busy ? t('holidays.icsUploading') : t('holidays.icsUploadBtn')}
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.ics"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) onImportFile(file)
                }}
              />
            </label>
            <span className="mut"> {t('holidays.icsUploadHint', { year })}</span>
          </li>
        </ol>
      </section>
    </div>
  )
}

/** ภาพรวมฉบับย่อเหนือปฏิทิน (จำนวนต่อเดือนดูได้ที่มุมมองทั้งปี) */
function HolidaySummary({ calendar, year }) {
  const { t } = useLang()
  const holidays = Array.isArray(calendar?.holidays) ? calendar.holidays : []
  const total = holidays.length
  const publicCount = holidays.filter((h) => h.type === 'public').length
  const substituteCount = holidays.filter((h) => h.type === 'substitute').length
  const companyCount = holidays.filter((h) => h.type === 'company').length
  const autoCount = holidays.filter((h) => isAutoSource(h.source)).length
  const manualCount = total - autoCount

  const displayYear = Number(calendar?.year || year || 0)
  const thaiYear = displayYear + 543
  const statusLabel = calendar ? getStatusMeta(calendar.status, t).label : t('holidays.noCalendarStatus')

  return (
    <section aria-label={t('holidays.summaryAria')}>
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

    </section>
  )
}

/**
 * สถานะของช่องวันที่ (ใช้ร่วมกันทั้งปฏิทินเดือนและปฏิทินย่อทั้งปี)
 * สีช่องเดียวกับหน้าลงเวลา: วันหยุด → วันนี้ → มีคนลา → เสาร์-อาทิตย์ → วันปกติ · ป้าย: วันหยุด วันเกิด วันลา (tooltip มีชื่อจริง ทีม หัวหน้าทีม)
 */
function dayState(iso, weekday, holiday, dayEvents, t) {
  const birthdays = dayEvents.filter((e) => e.type === 'birthday')
  const leaves = dayEvents.filter((e) => e.type === 'leave')
  const isToday = iso === todayIsoBangkok()
  const cls = holiday ? 'hol' : isToday ? 'today' : leaves.length > 0 ? 'leave' : weekday === 0 || weekday === 6 ? 'off' : 'fut'

  const tags = []
  if (holiday) tags.push({ cls: 't-hol', icon: 'holiday', tip: `${holiday.name} (${getTypeLabel(holiday.type, t)})` })
  if (birthdays.length > 0) {
    tags.push({
      cls: 't-bday',
      icon: 'birthday',
      tip: t('calendarEvents.birthdayTip', { names: birthdays.map((b) => `${b.name} (${eventDetail(b, t)})`).join(', ') }),
    })
  }
  if (leaves.length > 0) {
    tags.push({
      cls: 't-leave',
      icon: 'leave',
      count: leaves.length,
      tip: t('calendarEvents.leaveTip', { names: leaves.map((l) => `${l.name} (${leaveText(l, t)})`).join(', ') }),
    })
  }
  return { cls, tags, isToday, birthdays, leaves }
}

/**
 * ปฏิทินรายเดือนสไตล์เดียวกับหน้าลงเวลา (att-hm-* และ CalendarIcon) · Feature 9 ปฏิทินรวม
 * วันหยุดทุกประเภทใช้สีเดียวกับหน้าลงเวลา (ประเภทดูที่ tooltip) วันเกิดและวันลาเป็นป้าย icon · คลิกช่องเพื่อเพิ่มหรือแก้วันหยุดตามเดิม (เฉพาะตอนแสดงวันหยุด)
 */
function HeatmapMonth({ year, month, holidaysByDate, eventsByDate, onPick }) {
  const { t, lang } = useLang()
  const months = lang === 'en' ? MONTHS_EN : MONTHS_TH
  const weekdays = lang === 'en' ? WEEKDAYS_EN : WEEKDAYS_TH
  const cells = monthCells(year, month)
  const padded = [...cells, ...Array(Math.max(0, 42 - cells.length)).fill(null)]

  return (
    <div className="att-hm-grid" role="grid" aria-label={`${months[month]} ${lang === 'en' ? year : year + 543}`}>
      {weekdays.map((d, i) => (
        <div key={d} role="columnheader" className={`att-hm-dow ${i === 0 || i === 6 ? 'att-hm-dow--wknd' : ''}`}>{d}</div>
      ))}
      {padded.map((day, index) => {
        if (day === null) return <div key={`blank-${index}`} className="att-hm-cell att-hm-cell--empty" />
        const iso = toIsoDate(year, month, day)
        const holiday = holidaysByDate.get(iso)
        const { cls, tags, isToday } = dayState(iso, index % 7, holiday, eventsByDate.get(iso) || [], t)
        const title = [formatDate(iso, lang), ...tags.map((tag) => tag.tip)].join(' · ')
        const className = `att-hm-cell att-hm-cell--${cls}${isToday && holiday ? ' hol-hm-today' : ''}`
        const content = (
          <>
            <span className="att-hm-num">{day}</span>
            {holiday && <span className="hol-hm-name">{holiday.name}</span>}
            {tags.length > 0 && (
              <span className={`att-hm-tags ${tags.length > 1 ? 'att-hm-tags--duo' : ''}`}>
                {tags.map((tag) => (
                  <span key={tag.cls} className={`att-hm-tag att-hm-tag--${tag.cls}`} title={tag.tip} aria-label={tag.tip}>
                    <CalendarIcon type={tag.icon} />
                    {tag.count > 1 && <span className="hol-hm-count">{tag.count}</span>}
                  </span>
                ))}
              </span>
            )}
          </>
        )
        return onPick ? (
          <button key={iso} type="button" role="gridcell" className={className} title={title} onClick={() => onPick(iso, holiday)}>
            {content}
          </button>
        ) : (
          <div key={iso} role="gridcell" className={className} title={title}>
            {content}
          </div>
        )
      })}
    </div>
  )
}

/** คำอธิบายสัญลักษณ์ แสดงเฉพาะประเภทที่เลือกใน dropdown "แสดงผล" */
function HeatmapLegend({ types }) {
  const { t } = useLang()
  return (
    <div className="att-hm-legend hol-hm-legend">
      {[['holiday', 't-hol'], ['birthday', 't-bday'], ['leave', 't-leave']].filter(([type]) => types.includes(type)).map(([type, cls]) => (
        <span key={type}>
          <i className={`att-hm-legend-icon att-hm-tag--${cls}`}><CalendarIcon type={type} /></i>
          {t(`calendarEvents.${type}`)}
        </span>
      ))}
      <span><i className="att-hm-dot hol-hm-dot--today" />{t('holidays.todayBtn')}</span>
    </div>
  )
}

/**
 * ปฏิทินย่อในมุมมองทั้งปี สไตล์เดียวกับปฏิทินรายเดือน (att-hm-*) แบบย่อ
 * ช่องเป็น div เพราะอยู่ในปุ่มเปิดเดือนอยู่แล้ว (ห้ามซ้อนปุ่มในปุ่ม) · วันเกิดและวันลาแสดงเป็นจุดสี รายละเอียดอยู่ใน tooltip
 */
// memo: 12 เดือนในมุมมองทั้งปีไม่วาดใหม่เมื่อพิมพ์ในฟอร์มหรือส่วนอื่นของหน้าเปลี่ยน (props เป็นค่าที่ memo ไว้แล้ว)
const MiniMonth = memo(function MiniMonth({ year, month, holidaysByDate, eventsByDate }) {
  const { t, lang } = useLang()
  const months = lang === 'en' ? MONTHS_EN : MONTHS_TH
  const weekdays = lang === 'en' ? WEEKDAYS_EN : WEEKDAYS_TH
  const cells = monthCells(year, month)
  const padded = [...cells, ...Array(Math.max(0, 42 - cells.length)).fill(null)]
  return (
    <div className="att-hm-grid hol-mini-grid" role="grid" aria-label={`${months[month]} ${lang === 'en' ? year : year + 543}`}>
      {weekdays.map((d, i) => (
        <div key={d} role="columnheader" className={`att-hm-dow ${i === 0 || i === 6 ? 'att-hm-dow--wknd' : ''}`}>{d}</div>
      ))}
      {padded.map((day, index) => {
        if (day === null) return <div key={`blank-${index}`} className="att-hm-cell att-hm-cell--empty" />
        const iso = toIsoDate(year, month, day)
        const holiday = holidaysByDate.get(iso)
        const { cls, tags, isToday, birthdays, leaves } = dayState(iso, index % 7, holiday, eventsByDate.get(iso) || [], t)
        const title = tags.length > 0 ? [formatDate(iso, lang), ...tags.map((tag) => tag.tip)].join(' · ') : undefined
        return (
          <div key={iso} role="gridcell" className={`att-hm-cell att-hm-cell--${cls}${isToday && holiday ? ' hol-hm-today' : ''}`} title={title}>
            <span className="att-hm-num">{day}</span>
            {(birthdays.length > 0 || leaves.length > 0) && (
              <span className="hol-mini-dots" aria-hidden="true">
                {birthdays.length > 0 && <i className="att-hm-dot att-hm-dot--bday" />}
                {leaves.length > 0 && <i className="att-hm-dot att-hm-dot--leave" />}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
})

/** หน้าต่างรายละเอียดของวันที่เลือก ใช้เมื่อแก้วันหยุดไม่ได้ (ปฏิทินปิดการแก้ไข ไม่มีปฏิทิน หรือไม่ได้แสดงวันหยุด) */
function HolidayDayDetailModal({ iso, holiday, events, onClose }) {
  const { t, lang } = useLang()
  const hasAny = Boolean(holiday) || events.length > 0

  return (
    <FormModal
      open
      size="sm"
      title={t('holidays.dayDetail.title', { date: formatDate(iso, lang) })}
      onClose={onClose}
    >
      <div className="hol-day-detail">
        {!hasAny && <p className="mut hol-day-detail__empty">{t('holidays.dayDetail.empty')}</p>}

        {holiday && (
          <section className="hol-day-detail__section">
            <h3 className="hol-day-detail__heading">{t('holidays.dayDetail.holidaysHeading')}</h3>
            <div className="hol-day-detail__item">
              <span className="cal-event-chip cal-event-chip--holiday">
                <CalendarIcon type="holiday" />
                {getTypeLabel(holiday.type, t)}
              </span>
              <strong>{holiday.name}</strong>
            </div>
          </section>
        )}

        <DayEvents events={events} />
      </div>
    </FormModal>
  )
}

/** รายชื่อวันลาและวันเกิดของวันเดียว */
function DayEvents({ events }) {
  const { t } = useLang()
  const birthdays = events.filter((e) => e.type === 'birthday')
  const leaves = events.filter((e) => e.type === 'leave')
  return (
    <>
      {[['leavesHeading', leaves], ['birthdaysHeading', birthdays]].map(([heading, items]) => items.length > 0 && (
        <section key={heading} className="hol-day-detail__section">
          <h3 className="hol-day-detail__heading">{t(`holidays.dayDetail.${heading}`, { count: items.length })}</h3>
          <ul className="hol-day-detail__list">
            {items.map((e) => (
              <li key={eventKey(e)} className="hol-day-detail__item">
                <EmployeeAvatar employeeId={e.employee_id} name={e.name} size="sm" />
                <div className="hol-day-detail__meta">
                  <span className="hol-day-detail__name">
                    <strong>{e.name}</strong>
                    <InternTag employeeId={e.employee_id} />
                  </span>
                  <span className="mut">{eventDetail(e, t)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

const EVENTS_PAGE_SIZE = 8

/**
 * แผงรวมเหตุการณ์ในเดือนนี้ (คอลัมน์ขวาใต้ตารางปฏิทิน)
 * dropdown กรองประเภทที่มุมขวาบน: ทั้งหมด / วันหยุด / วันเกิด / วันลา พร้อมช่องค้นหา กรองทีม/ประเภทลา และ Pagination กลาง
 */
function MonthEventsPanel({ holidays, birthdays, leaves, visibleTypes }) {
  const { t, lang } = useLang()
  const [typeFilter, setTypeFilter] = useState('all') // 'all' | 'holiday' | 'birthday' | 'leave'
  const [search, setSearch] = useState('')
  const [teamFilter, setTeamFilter] = useState('')
  const [leaveTypeFilter, setLeaveTypeFilter] = useState('')
  const [page, setPage] = useState(1)

  const allowHoliday = visibleTypes.includes('holiday')
  const allowBirthday = visibleTypes.includes('birthday')
  const allowLeave = visibleTypes.includes('leave')

  const allItems = useMemo(() => {
    const items = []
    if (allowHoliday) {
      for (const h of holidays) {
        items.push({
          key: `holiday-${h.id}`,
          kind: 'holiday',
          date: h.holiday_date,
          name: h.name,
          holidayType: h.type,
          searchText: `${h.name || ''} ${getTypeLabel(h.type, t)}`.toLowerCase(),
        })
      }
    }
    if (allowBirthday) {
      for (const e of birthdays) {
        items.push({
          key: eventKey(e),
          kind: 'birthday',
          date: e.date,
          event: e,
          team: e.team_name || '',
          searchText: `${e.name || ''} ${e.team_name || ''} ${e.team_lead_name || ''}`.toLowerCase(),
        })
      }
    }
    if (allowLeave) {
      for (const e of leaves) {
        items.push({
          key: eventKey(e),
          kind: 'leave',
          date: e.date,
          event: e,
          team: e.team_name || '',
          leaveTypeName: e.leave_type || '',
          searchText: `${e.name || ''} ${e.team_name || ''} ${e.team_lead_name || ''} ${e.leave_type || ''}`.toLowerCase(),
        })
      }
    }
    return items.sort((a, b) => String(a.date).localeCompare(String(b.date)))
  }, [holidays, birthdays, leaves, allowHoliday, allowBirthday, allowLeave, t])

  const counts = useMemo(
    () => ({
      all: allItems.length,
      holiday: allowHoliday ? holidays.length : 0,
      birthday: allowBirthday ? birthdays.length : 0,
      leave: allowLeave ? leaves.length : 0,
    }),
    [allItems.length, allowHoliday, allowBirthday, allowLeave, holidays.length, birthdays.length, leaves.length],
  )

  const activeType = typeFilter === 'all' || visibleTypes.includes(typeFilter) ? typeFilter : 'all'

  const teamOptions = useMemo(() => {
    const set = new Set()
    for (const item of allItems) {
      if (item.team) set.add(item.team)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'))
  }, [allItems])

  const leaveTypeOptions = useMemo(() => {
    const set = new Set()
    for (const item of allItems) {
      if (item.kind === 'leave' && item.leaveTypeName) set.add(item.leaveTypeName)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'))
  }, [allItems])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allItems.filter((item) => {
      if (activeType !== 'all' && item.kind !== activeType) return false
      if (teamFilter && item.team !== teamFilter) return false
      if (leaveTypeFilter && item.leaveTypeName !== leaveTypeFilter) return false
      if (q && !item.searchText.includes(q)) return false
      return true
    })
  }, [allItems, activeType, teamFilter, leaveTypeFilter, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / EVENTS_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * EVENTS_PAGE_SIZE, safePage * EVENTS_PAGE_SIZE)

  const typeOptions = [
    ['all', t('holidays.eventFilter.allEvents'), counts.all],
    allowHoliday && ['holiday', t('holidays.dayDetail.holidaysHeading'), counts.holiday],
    allowBirthday && ['birthday', t('calendarEvents.birthday'), counts.birthday],
    allowLeave && ['leave', t('calendarEvents.leave'), counts.leave],
  ].filter(Boolean)

  return (
    <div className="hol-bday-box">
      <div className="hol-bday-box__head">
        <strong className="hol-bday-box__title">{t('holidays.eventFilter.title')}</strong>
        {typeOptions.length > 2 ? (
          <SelectDropdown
            className="input-control"
            aria-label={t('holidays.eventFilter.title')}
            value={activeType}
            onChange={(e) => {
              setTypeFilter(e.target.value)
              setTeamFilter('')
              setLeaveTypeFilter('')
              setPage(1)
            }}
          >
            {typeOptions.map(([id, label, count]) => (
              <option key={id} value={id}>{`${label} (${count})`}</option>
            ))}
          </SelectDropdown>
        ) : (
          <span className="hol-bday-box__count">{filtered.length}</span>
        )}
      </div>

      {allItems.length > 0 && (
        <div className="hol-event-filters">
          <input
            type="search"
            className="input-control hol-event-filters__search"
            placeholder={t('holidays.eventFilter.searchPlaceholder')}
            aria-label={t('holidays.eventFilter.searchPlaceholder')}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          {activeType !== 'holiday' && teamOptions.length > 0 && (
            <SelectDropdown
              className="input-control"
              aria-label={t('holidays.eventFilter.allTeams')}
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="">{t('holidays.eventFilter.allTeams')}</option>
              {teamOptions.map((team) => (
                <option key={team} value={team}>{team}</option>
              ))}
            </SelectDropdown>
          )}
          {(activeType === 'all' || activeType === 'leave') && leaveTypeOptions.length > 1 && (
            <SelectDropdown
              className="input-control"
              aria-label={t('holidays.eventFilter.allTypes')}
              value={leaveTypeFilter}
              onChange={(e) => {
                setLeaveTypeFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="">{t('holidays.eventFilter.allTypes')}</option>
              {leaveTypeOptions.map((lt) => (
                <option key={lt} value={lt}>{lt}</option>
              ))}
            </SelectDropdown>
          )}
        </div>
      )}

      {allItems.length === 0 ? (
        <p className="mut hol-event-empty">{t('holidays.eventFilter.emptyMonth')}</p>
      ) : visible.length === 0 ? (
        <p className="mut hol-event-empty">{t('holidays.eventFilter.emptyFiltered')}</p>
      ) : (
        <ul className="hcal-month-list hol-event-list">
          {visible.map((item) =>
            item.kind === 'holiday' ? (
              <li key={item.key} className="hol-event-row hol-event-row--holiday">
                <span className="cal-event-chip cal-event-chip--holiday">
                  <CalendarIcon type="holiday" />
                  {formatDate(item.date, lang)}
                </span>
                <div className="hol-event-row__body">
                  <strong title={item.name}>{item.name}</strong>
                  <span className="mut hol-event-row__detail">{getTypeLabel(item.holidayType, t)}</span>
                </div>
              </li>
            ) : (
              <li key={item.key} className="hol-event-row">
                <span className={`cal-event-chip cal-event-chip--${item.kind}`}>
                  <CalendarIcon type={item.kind} />
                  {formatDate(item.date, lang)}
                </span>
                <EmployeeAvatar employeeId={item.event.employee_id} name={item.event.name} size="sm" />
                <div className="hol-event-row__body">
                  <span className="hol-event-row__name">
                    <strong>{item.event.name}</strong>
                    <InternTag employeeId={item.event.employee_id} />
                  </span>
                  <span className="mut hol-event-row__detail">{eventDetail(item.event, t)}</span>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      <Pagination
        className="hol-event-pagination"
        page={safePage}
        totalPages={totalPages}
        total={filtered.length}
        pageSize={EVENTS_PAGE_SIZE}
        onPageChange={setPage}
      />
    </div>
  )
}

/** แท็บจัดการวันหยุด: สถานะปฏิทิน ปุ่มคำสั่ง และตารางวันหยุด · ทุกฟอร์มเปิดเป็น popup จาก CalendarTabs */
function CalendarDetail({ calendar, busy, editable, run, onDeleted, onOpenHoliday, onOpenImport, onOpenCreate }) {
  const { t, lang } = useLang()
  const [confirmTarget, setConfirmTarget] = useState(null)
  const holidays = Array.isArray(calendar?.holidays) ? calendar.holidays : []

  function handleDeleteHoliday(holiday) {
    setConfirmTarget({ type: 'holiday', holiday })
  }

  function handleDeleteCalendar() {
    // Backend ไม่ให้ลบปฏิทินที่มีพนักงานใช้อยู่ (CALENDAR_IN_USE) จึงแจ้งเหตุผลใน popup แทนการถามยืนยัน
    setConfirmTarget({ type: calendar.employees_count > 0 ? 'calendarInUse' : 'calendar' })
  }

  async function handleConfirm() {
    if (!confirmTarget) return
    const target = confirmTarget
    setConfirmTarget(null)
    if (target.type === 'calendarInUse') return
    if (target.type === 'holiday') {
      await run(() => deleteHoliday(target.holiday.id))
    } else if (target.type === 'calendar') {
      await run(() => deleteHolidayCalendar(calendar.id), {
        onSuccess: () => onDeleted(),
      })
    } else {
      await run(() => applyCalendarToCompany(calendar.id))
    }
  }

  const confirmText = {
    holiday: () => ({
      label: t('holidays.deleteBtn'),
      description: t('holidays.confirmDeleteHoliday', { name: confirmTarget.holiday.name, date: formatDate(confirmTarget.holiday.holiday_date, lang) }),
    }),
    calendar: () => ({
      label: t('holidays.deleteCalendarBtn'),
      description: t('holidays.confirmDeleteCalendar', { name: calendar.name, year: calendar.year }),
    }),
    calendarInUse: () => ({
      title: t('holidays.calendarInUseTitle'),
      label: t('common.close'),
      description: t('holidays.calendarInUse', { name: calendar.name, year: calendar.year, count: calendar.employees_count }),
    }),
    company: () => ({
      label: t('holidays.useForCompanyBtn'),
      description: t('holidays.confirmUseForCompany', { name: calendar.name, year: calendar.year, count: calendar.other_employees }),
    }),
  }[confirmTarget?.type]?.() ?? { label: '', description: '' }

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
              disabled={busy}
              onClick={() => onOpenHoliday(h)}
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
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onOpenHoliday(null)}>{t('holidays.addHolidayBtn')}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onOpenImport}>{t('holidays.importTitle')}</button>
            </>
          )}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onOpenCreate}>{t('holidays.createBtn')}</button>
          {calendar.other_employees > 0 && holidays.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setConfirmTarget({ type: 'company' })}>{t('holidays.useForCompanyBtn')}</button>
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
      <div className="hol-manage-table">
        <DataTable columns={columns} rows={holidays} emptyMessage={t('holidays.emptyHolidays')} />
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmText.title ?? confirmText.label}
        description={confirmText.description}
        confirmLabel={confirmText.label}
        variant={['company', 'calendarInUse'].includes(confirmTarget?.type) ? 'primary' : 'danger'}
        loading={busy}
        onConfirm={handleConfirm}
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
            <div className="thai-holiday-grid">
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
