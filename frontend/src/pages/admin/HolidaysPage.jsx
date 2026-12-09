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
import { DataTable, ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import './organization.css'
import './users.css'
import './employees/employees.css'
import './holidays.css'

const STATUS = {
  draft: { variant: 'warning', label: 'ร่าง (ยังไม่ใช้)' },
  active: { variant: 'success', label: 'ใช้งานอยู่' },
  archived: { variant: 'neutral', label: 'เก็บถาวร' },
}
const TYPE_LABELS = { public: 'วันหยุดราชการ', substitute: 'วันหยุดชดเชย', company: 'วันหยุดบริษัท' }
const MONTHS_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const MONTHS_TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const EMPTY_FORM = { id: null, holiday_date: '', name: '', type: 'company' }

const WEEKDAY = new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })

const pad2 = (n) => String(n).padStart(2, '0')
const toIsoDate = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`
const isAutoSource = (source) => source === 'google' || source === 'import'
const getStatusMeta = (status) => STATUS[status] ?? { variant: 'neutral', label: status || '-' }

function formatDate(value) {
  return WEEKDAY.format(new Date(`${value}T00:00:00+07:00`))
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
      <div className="emp-test-banner" role="note">
        หน้านี้เป็นฉบับทดลองสำหรับทดสอบ API ของ Feature 9 ข้อมูลที่บันทึกจะเข้าฐานข้อมูลจริง
      </div>
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <section className="card card-stack">
        <div className="emp-toolbar">
          <div className="tabs-bar" role="tablist" aria-label="หมวดปฏิทินวันหยุด">
            {[
              ['calendar', 'ตารางวันหยุดรายปี'],
              ['thai', 'วันสำคัญที่บริษัทหยุด'],
            ].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-btn ${tab === id ? 'tab-btn--active' : ''}`} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {isSA && companies.length > 1 && (
            <select className="input-control emp-search" aria-label="เลือกบริษัท" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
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
  const [newName, setNewName] = useState('ปฏิทินสำนักงาน')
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
      setNotice(res?.message || 'ดำเนินการเรียบร้อยแล้ว')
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
          <button type="button" className="emp-chip" onClick={() => moveYear(-1)} aria-label="ปีก่อนหน้า">‹</button>
          <span className="emp-chip emp-chip--active">ปี {year} (พ.ศ. {year + 543})</span>
          <button type="button" className="emp-chip" onClick={() => moveYear(1)} aria-label="ปีถัดไป">›</button>
        </div>
        <div className="emp-chips">
          {calendars.map((c) => (
            <button key={c.id} type="button" className={`emp-chip ${c.id === selectedId ? 'emp-chip--active' : ''}`} onClick={() => selectCalendar(c)}>
              {c.name} · {getStatusMeta(c.status).label}
            </button>
          ))}
        </div>
      </div>

      <HolidaySummarySection calendar={shown} year={year} />

      <section className="hcal" aria-label="ปฏิทินวันหยุด">
        <div className="hcal-toolbar">
          <div className="emp-chips" role="tablist" aria-label="มุมมองปฏิทิน">
            {[['month', 'รายเดือน'], ['year', 'ทั้งปี (12 เดือน)']].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} className={`emp-chip ${view === id ? 'emp-chip--active' : ''}`} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
            <button type="button" className="emp-chip" onClick={goToday}>วันนี้</button>
          </div>
          {view === 'month' && (
            <div className="hcal-nav">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => moveMonth(-1)} aria-label="เดือนก่อนหน้า">‹</button>
              <strong>{MONTHS_TH[month]} {year + 543}</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => moveMonth(1)} aria-label="เดือนถัดไป">›</button>
            </div>
          )}
        </div>

        {!shown && <div className="mut">ยังไม่มีปฏิทินวันหยุดของปี {year} จึงไม่มีวันหยุดแสดง</div>}

        {view === 'month' ? (
          <>
            <MonthGrid year={year} month={month} holidaysByDate={holidaysByDate} onPick={pickDate} />
            {monthHolidays.length > 0 && (
              <ul className="hcal-month-list">
                {monthHolidays.map((h) => (
                  <li key={h.id}><strong>{formatDate(h.holiday_date)}</strong> {h.name} · {TYPE_LABELS[h.type] || h.type}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="hcal-year">
            {MONTHS_TH.map((name, m) => {
              const count = shownHolidays.filter((h) => h.holiday_date.startsWith(`${year}-${pad2(m + 1)}`)).length
              return (
                <button key={name} type="button" className="hcal-mini" onClick={() => { setMonth(m); setView('month') }} aria-label={`เปิด${name}`}>
                  <span className="hcal-mini__title">{name} <small>{count ? `${count} วันหยุด` : ''}</small></span>
                  <MonthGrid year={year} month={m} holidaysByDate={holidaysByDate} compact />
                </button>
              )
            })}
          </div>
        )}
        <CalendarLegend />
        {editable && view === 'month' && <div className="mut">คลิกวันว่างเพื่อเพิ่มวันหยุด หรือคลิกวันหยุดเพื่อแก้ไข (ฟอร์มด้านล่าง)</div>}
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
      {notice && (
        <div className="notice-banner--success" role="status">
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNotice('')}>ปิด</button>
        </div>
      )}

      <form className="inline-form-box" onSubmit={handleCreate}>
        <div className="inline-form-box__title">สร้างปฏิทินปี {year} (เริ่มเป็นฉบับร่าง)</div>
        <div className="org-form-grid">
          <FormField label="ชื่อปฏิทิน" htmlFor="cal-name" required error={errorScope === 'create' ? error?.errors?.name : undefined}>
            <input id="cal-name" className="input-control" required value={newName} onChange={(e) => setNewName(e.target.value)} />
          </FormField>
        </div>
        <div className="org-form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !newName.trim()}>+ สร้างปฏิทิน</button>
        </div>
      </form>

      {calendars.length === 0 && <div className="mut">ยังไม่มีปฏิทินของปี {year} · ระบบจะสร้างร่างปีหน้าให้อัตโนมัติทุกเดือนธันวาคม จากชื่อปฏิทินที่มีในปีนี้</div>}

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
  const statusLabel = calendar ? getStatusMeta(calendar.status).label : 'ยังไม่มีปฏิทิน'

  return (
    <section className="hol-summary" aria-label="สรุปผลปฏิทินวันหยุด">
      <div className="hol-kpi-grid">
        <div className="hol-kpi">
          <span className="hol-kpi__label">วันหยุดทั้งหมด</span>
          <strong className="hol-kpi__val">{total} วัน</strong>
          <span className="hol-kpi__sub">ปี พ.ศ. {thaiYear}</span>
        </div>
        <div className="hol-kpi">
          <span className="hol-kpi__label">ราชการ / ชดเชย</span>
          <strong className="hol-kpi__val">{publicCount + substituteCount} วัน</strong>
          <span className="hol-kpi__sub">ราชการ {publicCount} · ชดเชย {substituteCount}</span>
        </div>
        <div className="hol-kpi">
          <span className="hol-kpi__label">วันหยุดบริษัทและที่มา</span>
          <strong className="hol-kpi__val">{companyCount} วัน</strong>
          <span className="hol-kpi__sub">นำเข้าอัตโนมัติ {autoCount} · เพิ่มเอง {manualCount}</span>
        </div>
        <div className="hol-kpi">
          <span className="hol-kpi__label">พนักงานที่ใช้ปฏิทินนี้</span>
          <strong className="hol-kpi__val">{calendar?.employees_count ?? 0} คน</strong>
          <span className="hol-kpi__sub">สถานะ: {statusLabel}</span>
        </div>
      </div>

      <div className="hol-chart-box">
        <div className="hol-chart-box__head">
          <div>
            <h3 className="hol-chart-box__title">การกระจายวันหยุดรายเดือน (ปี พ.ศ. {thaiYear})</h3>
            <div className="mut">เห็นเดือนที่มีวันหยุดยาวได้ทันทีเพื่อช่วยวางแผนวันลา</div>
          </div>
          <StatusBadge variant="info" label={`${total} วันหยุด`} showDot={false} />
        </div>
        <div className="hol-m12-bars" role="img" aria-label={`กราฟจำนวนวันหยุดรายเดือนทั้งหมด ${total} วัน`}>
          {monthCounts.map((count, idx) => {
            const heightPct = count > 0 ? Math.max(16, Math.round((count / maxMonthCount) * 100)) : 8
            return (
              <div key={MONTHS_TH_SHORT[idx]} className="hol-m12-col">
                <span className="hol-m12-cnt">{count > 0 ? count : ''}</span>
                <div
                  className={`hol-m12-bar ${count === 0 ? 'hol-m12-bar--zero' : ''}`}
                  style={{ height: `${heightPct}%` }}
                  title={`${MONTHS_TH_SHORT[idx]}: ${count} วัน`}
                />
                <span className="hol-m12-lbl">{MONTHS_TH_SHORT[idx]}</span>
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
  const today = todayIsoBangkok()
  return (
    <div className={`hcal-grid ${compact ? 'hcal-grid--compact' : ''}`} role="grid" aria-label={`${MONTHS_TH[month]} ${year + 543}`}>
      {WEEKDAYS_TH.map((d, i) => (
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
        const title = holiday ? `${holiday.name} (${TYPE_LABELS[holiday.type] || holiday.type})` : undefined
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
  return (
    <div className="hcal-legend">
      {Object.entries(TYPE_LABELS).map(([type, label]) => (
        <span key={type}><i className={`hcal-swatch hcal-cell--${type}`} /> {label}</span>
      ))}
      <span><i className="hcal-swatch hcal-cell--today" /> วันนี้</span>
    </div>
  )
}

function CalendarDetail({ calendar, busy, editable, run, onDeleted, form, setForm, formRef, holidayErrors, feedUrl }) {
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
    if (!window.confirm(`ยืนยันการลบวันหยุด "${holiday.name}" (${formatDate(holiday.holiday_date)})?`)) return
    run(() => deleteHoliday(holiday.id), {
      onSuccess: () => {
        if (form.id === holiday.id) setForm(EMPTY_FORM)
      },
    })
  }

  function handleDeleteCalendar() {
    if (!window.confirm(`ยืนยันการลบปฏิทิน "${calendar.name} ปี ${calendar.year}"? ข้อมูลวันหยุดทั้งหมดในปฏิทินนี้จะถูกลบ`)) return
    run(() => deleteHolidayCalendar(calendar.id), {
      onSuccess: () => onDeleted(),
    })
  }

  const setStatus = (status) => run(() => updateHolidayCalendar(calendar.id, { name: calendar.name, status }))

  const columns = [
    { key: 'holiday_date', label: 'วันที่', render: (h) => formatDate(h.holiday_date) },
    { key: 'name', label: 'ชื่อวันหยุด', render: (h) => <span className="user-cell__name">{h.name}</span> },
    { key: 'type', label: 'ประเภท', render: (h) => TYPE_LABELS[h.type] || h.type },
    {
      key: 'source',
      label: 'ที่มา',
      render: (h) => (
        <StatusBadge
          variant={isAutoSource(h.source) ? 'info' : 'neutral'}
          label={isAutoSource(h.source) ? 'นำเข้าอัตโนมัติ' : 'เพิ่มเอง'}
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
              แก้ไข
            </button>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => handleDeleteHoliday(h)}>
              ลบ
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
            {calendar.name} ปี {calendar.year}
          </h2>
          <div className="emp-badges">
            <StatusBadge {...getStatusMeta(calendar.status)} showDot={false} />
            <StatusBadge variant="neutral" label={`${holidays.length} วันหยุด · พนักงานใช้ ${calendar.employees_count ?? 0} คน`} showDot={false} />
          </div>
        </div>
        <div className="row-actions emp-actions">
          {editable && (
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => importThaiHolidays(calendar.id))}>
              {busy ? 'กำลังดำเนินการ...' : 'นำเข้าวันหยุดราชการไทย'}
            </button>
          )}
          {calendar.status === 'draft' && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus('active')}>เปิดใช้</button>}
          {calendar.status === 'active' && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus('archived')}>เก็บถาวร</button>}
          {calendar.status === 'archived' && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus('active')}>นำกลับมาใช้</button>}
          {calendar.status !== 'active' && (
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={handleDeleteCalendar}>
              ลบปฏิทิน
            </button>
          )}
        </div>
      </div>
      <div className="mut">
        นำเข้าซ้ำได้ทุกเมื่อ ระบบแทนที่เฉพาะวันที่นำเข้าอัตโนมัติ วันที่เพิ่มหรือแก้เองจะคงอยู่ · วันที่นำเข้าเลือกตามแท็บ "วันสำคัญที่บริษัทหยุด"
      </div>

      {editable && (
        <div className="inline-form-box">
          <div className="inline-form-box__title">นำเข้าจากไฟล์ .ics (ใช้เมื่อปุ่มนำเข้าอัตโนมัติดึงข้อมูลไม่สำเร็จ)</div>
          <ol className="hcal-upload-steps">
            <li>
              {feedUrl ? (
                <a href={feedUrl} target="_blank" rel="noopener noreferrer" download>ดาวน์โหลดไฟล์วันหยุดราชการไทย (.ics)</a>
              ) : (
                'ดาวน์โหลดไฟล์วันหยุดราชการไทย (.ics) จากปฏิทินสาธารณะ'
              )}
            </li>
            <li>
              <label className="btn btn-secondary btn-sm hcal-upload">
                {busy ? 'กำลังนำเข้า...' : 'อัปโหลดไฟล์ .ics'}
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
              <span className="mut"> ระบบนำเข้าเฉพาะวันหยุดของปี {calendar.year} ตามวันที่บริษัทเลือกหยุด</span>
            </li>
          </ol>
        </div>
      )}

      {editable && (
        <form ref={formRef} className="inline-form-box" onSubmit={submit}>
          <div className="inline-form-box__title">{form.id ? 'แก้ไขวันหยุด (จะกลายเป็นวันที่เพิ่มเอง)' : 'เพิ่มวันหยุดของบริษัท'}</div>
          <div className="org-form-grid">
            <FormField label="วันที่" htmlFor="h-date" required error={holidayErrors?.holiday_date}>
              <input
                id="h-date"
                type="date"
                required
                className="input-control"
                min={`${calendar.year}-01-01`}
                max={`${calendar.year}-12-31`}
                value={form.holiday_date}
                onChange={(e) => setForm({ ...form, holiday_date: e.target.value })}
              />
            </FormField>
            <FormField label="ชื่อวันหยุด" htmlFor="h-name" required error={holidayErrors?.name}>
              <input
                id="h-name"
                required
                className="input-control"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="เช่น วันก่อตั้งบริษัท"
              />
            </FormField>
            <FormField label="ประเภท" htmlFor="h-type" required error={holidayErrors?.type}>
              <select id="h-type" className="input-control" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.entries(TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="org-form-actions">
            {form.id && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm(EMPTY_FORM)}>ยกเลิก</button>}
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !form.holiday_date || !form.name.trim()}>
              {form.id ? 'บันทึก' : '+ เพิ่มวันหยุด'}
            </button>
          </div>
        </form>
      )}

      <DataTable columns={columns} rows={holidays} emptyMessage="ยังไม่มีวันหยุด กด 'นำเข้าวันหยุดราชการไทย' หรือเพิ่มเอง" />
    </div>
  )
}

/** ติ๊กวันสำคัญของไทยที่บริษัทหยุด ตั้งครั้งเดียว ระบบใช้กับการนำเข้าทุกปี */
function ThaiHolidaysTab({ companyId }) {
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
      setNotice(res?.message || 'ดำเนินการเรียบร้อยแล้ว')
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
    ['public', 'วันหยุดนักขัตฤกษ์ (วันหยุดชดเชยของวันที่เลือกจะหยุดด้วยอัตโนมัติ)'],
    ['observance', 'วันสำคัญอื่น ๆ (ไม่ใช่วันหยุดราชการ)'],
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">วันสำคัญของไทยที่บริษัทหยุด</h2>
          <div className="mut">ตั้งครั้งเดียว ระบบใช้ตอนนำเข้าวันหยุดของทุกปี วันที่เปลี่ยนทุกปี เช่น มาฆบูชา ระบบดึงวันที่ใหม่ให้เอง</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(syncThaiHolidays)}>
          ดึงรายการวันสำคัญล่าสุด
        </button>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      {notice && (
        <div className="notice-banner--success" role="status">
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNotice('')}>ปิด</button>
        </div>
      )}
      {items.length === 0 && <div className="mut">ยังไม่มีรายการ กด "ดึงรายการวันสำคัญล่าสุด" หรือนำเข้าวันหยุดในปฏิทินครั้งแรก</div>}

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
            บันทึกวันที่บริษัทหยุด
          </button>
        </div>
      )}
    </div>
  )
}
