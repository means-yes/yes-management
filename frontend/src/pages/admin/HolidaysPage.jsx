import { useEffect, useState } from 'react'
import {
  createHoliday,
  createHolidayCalendar,
  deleteHoliday,
  deleteHolidayCalendar,
  getHolidayCalendar,
  importThaiHolidays,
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
const WEEKDAY = new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })

function formatDate(value) {
  return WEEKDAY.format(new Date(`${value}T00:00:00+07:00`))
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
    listCompanies()
      .then((res) => {
        const list = res?.data || []
        setCompanies(list)
        setCompanyId((prev) => prev || (list[0] ? String(list[0].id) : ''))
      })
      .catch(setError)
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
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [calendars, setCalendars] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [newName, setNewName] = useState('ปฏิทินสำนักงาน')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    listHolidayCalendars({ year, company_id: companyId })
      .then((res) => {
        if (cancelled) return
        const list = res?.data || []
        setCalendars(list)
        setSelectedId((prev) => (list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? null)))
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [year, companyId, tick])

  useEffect(() => {
    let cancelled = false
    if (!selectedId) return undefined
    getHolidayCalendar(selectedId)
      .then((res) => !cancelled && setDetail(res.data))
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [selectedId, tick])

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      const res = await action()
      setNotice(res?.message || 'ดำเนินการเรียบร้อยแล้ว')
      setTick((t) => t + 1)
      return res
    } catch (err) {
      setError(err)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function handleCreate(event) {
    event.preventDefault()
    const res = await run(() => createHolidayCalendar({ company_id: companyId, name: newName, year }))
    if (res?.data) setSelectedId(res.data.id)
  }

  const current = selectedId ? calendars.find((c) => c.id === selectedId) : null
  const shown = current && detail?.id === current.id ? detail : null
  const editable = shown && shown.status !== 'archived'

  return (
    <div className="card-stack">
      <div className="emp-toolbar">
        <div className="emp-chips">
          <button type="button" className="emp-chip" onClick={() => setYear(year - 1)} aria-label="ปีก่อนหน้า">‹</button>
          <span className="emp-chip emp-chip--active">ปี {year} (พ.ศ. {year + 543})</span>
          <button type="button" className="emp-chip" onClick={() => setYear(year + 1)} aria-label="ปีถัดไป">›</button>
        </div>
        <div className="emp-chips">
          {calendars.map((c) => (
            <button key={c.id} type="button" className={`emp-chip ${c.id === selectedId ? 'emp-chip--active' : ''}`} onClick={() => setSelectedId(c.id)}>
              {c.name} · {STATUS[c.status].label}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      {notice && (
        <div className="notice-banner--success" role="status">
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNotice('')}>ปิด</button>
        </div>
      )}

      <form className="inline-form-box" onSubmit={handleCreate}>
        <div className="inline-form-box__title">สร้างปฏิทินปี {year} (เริ่มเป็นฉบับร่าง)</div>
        <div className="org-form-grid">
          <FormField label="ชื่อปฏิทิน" htmlFor="cal-name" required error={error?.errors?.name}>
            <input id="cal-name" className="input-control" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </FormField>
        </div>
        <div className="org-form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>+ สร้างปฏิทิน</button>
        </div>
      </form>

      {calendars.length === 0 && <div className="mut">ยังไม่มีปฏิทินของปี {year} · ระบบจะสร้างร่างปีหน้าให้อัตโนมัติทุกเดือนธันวาคม จากชื่อปฏิทินที่มีในปีนี้</div>}

      {shown && (
        <CalendarDetail
          calendar={shown}
          busy={busy}
          editable={editable}
          run={run}
          onDeleted={() => setSelectedId(null)}
        />
      )}
    </div>
  )
}

function CalendarDetail({ calendar, busy, editable, run, onDeleted }) {
  const [form, setForm] = useState({ id: null, holiday_date: '', name: '', type: 'company' })

  async function submit(event) {
    event.preventDefault()
    const payload = { holiday_date: form.holiday_date, name: form.name, type: form.type }
    const res = await run(() => (form.id ? updateHoliday(form.id, payload) : createHoliday(calendar.id, payload)))
    if (res) setForm({ id: null, holiday_date: '', name: '', type: 'company' })
  }

  const setStatus = (status) => run(() => updateHolidayCalendar(calendar.id, { name: calendar.name, status }))

  const columns = [
    { key: 'holiday_date', label: 'วันที่', render: (h) => formatDate(h.holiday_date) },
    { key: 'name', label: 'ชื่อวันหยุด', render: (h) => <span className="user-cell__name">{h.name}</span> },
    { key: 'type', label: 'ประเภท', render: (h) => TYPE_LABELS[h.type] || h.type },
    {
      key: 'source',
      label: 'ที่มา',
      render: (h) => <StatusBadge variant={h.source === 'google' ? 'info' : 'neutral'} label={h.source === 'google' ? 'นำเข้าอัตโนมัติ' : 'เพิ่มเอง'} showDot={false} />,
    },
    {
      key: 'actions',
      label: '',
      render: (h) =>
        editable && (
          <div className="row-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm({ id: h.id, holiday_date: h.holiday_date, name: h.name, type: h.type })}>แก้ไข</button>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => run(() => deleteHoliday(h.id))}>ลบ</button>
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
            <StatusBadge {...STATUS[calendar.status]} showDot={false} />
            <StatusBadge variant="neutral" label={`${calendar.holidays.length} วันหยุด · พนักงานใช้ ${calendar.employees_count} คน`} showDot={false} />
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
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={async () => (await run(() => deleteHolidayCalendar(calendar.id))) && onDeleted()}>
              ลบปฏิทิน
            </button>
          )}
        </div>
      </div>
      <div className="mut">
        นำเข้าซ้ำได้ทุกเมื่อ ระบบแทนที่เฉพาะวันที่นำเข้าอัตโนมัติ วันที่เพิ่มหรือแก้เองจะคงอยู่ · วันที่นำเข้าเลือกตามแท็บ "วันสำคัญที่บริษัทหยุด"
      </div>

      {editable && (
        <form className="inline-form-box" onSubmit={submit}>
          <div className="inline-form-box__title">{form.id ? 'แก้ไขวันหยุด (จะกลายเป็นวันที่เพิ่มเอง)' : 'เพิ่มวันหยุดของบริษัท'}</div>
          <div className="org-form-grid">
            <FormField label="วันที่" htmlFor="h-date" required>
              <input id="h-date" type="date" className="input-control" min={`${calendar.year}-01-01`} max={`${calendar.year}-12-31`} value={form.holiday_date} onChange={(e) => setForm({ ...form, holiday_date: e.target.value })} />
            </FormField>
            <FormField label="ชื่อวันหยุด" htmlFor="h-name" required>
              <input id="h-name" className="input-control" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="เช่น วันก่อตั้งบริษัท" />
            </FormField>
            <FormField label="ประเภท" htmlFor="h-type" required>
              <select id="h-type" className="input-control" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.entries(TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="org-form-actions">
            {form.id && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm({ id: null, holiday_date: '', name: '', type: 'company' })}>ยกเลิก</button>}
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{form.id ? 'บันทึก' : '+ เพิ่มวันหยุด'}</button>
          </div>
        </form>
      )}

      <DataTable columns={columns} rows={calendar.holidays} emptyMessage="ยังไม่มีวันหยุด กด 'นำเข้าวันหยุดราชการไทย' หรือเพิ่มเอง" />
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
