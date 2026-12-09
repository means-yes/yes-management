// หน้าลงเวลาและประวัติ (Feature 4 · มุมมองส่วนตัว ทุก role)
import { useCallback, useEffect, useId, useState } from 'react'
import { attendanceApi, getPosition, setDevNow } from '../../api/attendance.js'
import { DataTable, ErrorMessage, FormField } from '../../components/common/index.js'
import { bangkokToday, formatDate, formatTime } from '../attendanceFormat.js'
import { AttendanceStatusBadge, CorrectionBadge, Kpi, Toast } from '../attendanceShared.jsx'

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const EMPTY_FORM = { work_date: '', new_check_in: '', new_check_out: '', reason: '' }

/** นาฬิกาตามเวลาเซิร์ฟเวอร์: เก็บส่วนต่างจากเวลาเครื่องตอนโหลด แล้วเดินต่อทุกวินาที (ระบบยึดเวลาเซิร์ฟเวอร์ · L9) */
function useServerClock(offset) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return new Date(now + offset)
}

export default function AttendancePage() {
  const ids = { date: useId(), in: useId(), out: useId(), reason: useId(), year: useId(), month: useId() }

  const [today, setToday] = useState(null)
  const [todayError, setTodayError] = useState(null)
  const [history, setHistory] = useState({ data: [], meta: null })
  const [corrections, setCorrections] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [toast, setToast] = useState(null)

  const [year, setYear] = useState(() => new Date().getFullYear())
  const [month, setMonth] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [formErrors, setFormErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [manual, setManual] = useState({ enabled: false, latitude: '', longitude: '' })

  const [devTime, setDevTime] = useState(() => ({ enabled: false, date: bangkokToday(), time: '09:30:00' }))
  const [clockOffset, setClockOffset] = useState(0)
  const clock = useServerClock(clockOffset)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await attendanceApi.today()
      setToday(res)
      if (res?.meta?.server_time) setClockOffset(new Date(res.meta.server_time).getTime() - Date.now())
      setTodayError(null)
    } catch (e) {
      setTodayError(e)
    }
    try {
      const [mine, corr] = await Promise.all([attendanceApi.mine({ year, month }), attendanceApi.corrections()])
      setHistory({ data: mine.data ?? [], meta: mine.meta })
      setCorrections(corr.data ?? [])
    } catch (e) {
      setActionError(e)
    } finally {
      setLoading(false)
    }
  }, [year, month])

  useEffect(() => {
    load()
  }, [load])

  // ออกจากหน้านี้แล้วกลับไปใช้เวลาเซิร์ฟเวอร์จริง
  useEffect(() => () => setDevNow(null), [])

  // เครื่องมือทดสอบ: ตั้งเวลาให้ทุกคำขอของหน้านี้ แล้วโหลดใหม่เพื่อให้นาฬิกาและสถานะเป็นของเวลานั้น
  function applyDevTime(next) {
    setDevTime(next)
    const time = next.time.length === 5 ? `${next.time}:00` : next.time
    setDevNow(next.enabled && next.date && time ? `${next.date} ${time}` : null)
    setActionError(null)
    load()
  }

  async function handleDevReset() {
    try {
      const res = await attendanceApi.devResetToday()
      setToast({ type: 'success', message: res.message })
      setActionError(null)
      load()
    } catch (e) {
      setActionError(e)
    }
  }

  // พิกัดสำหรับ check in (check out ไม่ตรวจตำแหน่ง) · ไม่ได้รับพิกัด ส่ง null ให้ Backend ตอบข้อความอธิบาย (LOCATION_REQUIRED)
  async function currentCoords() {
    const none = { latitude: null, longitude: null }
    if (manual.enabled) {
      return {
        latitude: manual.latitude === '' ? null : Number(manual.latitude),
        longitude: manual.longitude === '' ? null : Number(manual.longitude),
      }
    }
    return getPosition().catch(() => none)
  }

  async function handleCheckIn() {
    setBusy(true)
    setActionError(null)
    try {
      const coords = await currentCoords()
      const res = await attendanceApi.checkIn(coords.latitude, coords.longitude)
      setToast({ type: res.data.status === 'on_time' ? 'success' : 'warning', message: res.message })
      load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleCheckOut() {
    setBusy(true)
    setActionError(null)
    try {
      const res = await attendanceApi.checkOut()
      setToast({ type: 'success', message: res.message })
      load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusy(false)
    }
  }

  async function submitCorrection(event) {
    event.preventDefault()
    setFormErrors({})
    setFormError(null)
    try {
      const res = await attendanceApi.requestCorrection({
        work_date: form.work_date,
        new_check_in: form.new_check_in || null,
        new_check_out: form.new_check_out || null,
        reason: form.reason,
      })
      setToast({ type: 'success', message: res.message })
      setForm(EMPTY_FORM)
      load()
    } catch (e) {
      if (e.status === 422) setFormErrors(e.errors)
      setFormError(e)
    }
  }

  const record = today?.data
  const meta = today?.meta
  const summary = history.meta?.year_summary
  const checkedIn = Boolean(record?.check_in)
  const checkedOut = Boolean(record?.check_out)
  // เทียบกับนาฬิกาของระบบ (เวลาเซิร์ฟเวอร์) · Backend ตรวจซ้ำเสมอ ปุ่มนี้แค่ช่วยไม่ให้กดก่อนเวลา
  const beforeCheckout = Boolean(
    meta?.checkout_open_time &&
      clock.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour12: false }) < `${meta.checkout_open_time}:00`,
  )

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  const historyColumns = [
    { key: 'work_date', label: 'วันที่', render: (r) => formatDate(r.work_date) },
    { key: 'check_in', label: 'เข้า', render: (r) => formatTime(r.check_in, true) },
    { key: 'check_out', label: 'ออก', render: (r) => formatTime(r.check_out) },
    { key: 'status', label: 'สถานะ', render: (r) => <AttendanceStatusBadge row={r} /> },
    {
      key: 'note',
      label: 'หมายเหตุ',
      render: (r) => {
        const pending = (r.corrections ?? []).some((c) => c.status === 'pending')
        return (
          <span className="att-note">
            {r.is_exempt ? `ยกเว้น: ${r.exception_note}` : ''}
            {pending ? 'มีคำขอแก้เวลารออนุมัติ' : ''}
            {!r.is_exempt && !pending ? r.location?.name ?? '-' : ''}
          </span>
        )
      },
    },
  ]

  const correctionColumns = [
    { key: 'work_date', label: 'วันที่', render: (c) => formatDate(c.work_date) },
    {
      key: 'change',
      label: 'เวลาเดิม → ขอแก้เป็น',
      render: (c) => (
        <div className="att-cell">
          <span className="att-cell__sub">
            เดิม {formatTime(c.current_check_in)} – {formatTime(c.current_check_out)}
          </span>
          <span className="att-cell__main">
            {c.new_check_in ? formatTime(c.new_check_in) : 'คงเดิม'} – {c.new_check_out ? formatTime(c.new_check_out) : 'คงเดิม'}
          </span>
        </div>
      ),
    },
    { key: 'reason', label: 'เหตุผล', render: (c) => <span className="att-note">{c.reason}</span> },
    { key: 'status', label: 'สถานะ', render: (c) => <CorrectionBadge status={c.status} /> },
  ]

  return (
    <div className="att-page">
      <header className="att-header">
        <div>
          <h1 className="att-header__title">ลงเวลาและประวัติ</h1>
          <p className="att-header__sub">บันทึกเวลาเข้า-ออกงาน ดูประวัติ และยื่นคำขอแก้เวลา</p>
        </div>
      </header>

      <Toast toast={toast} onClose={() => setToast(null)} />
      {todayError && <ErrorMessage error={todayError} title="ไม่สามารถลงเวลาได้" showCode onRetry={load} />}

      {meta && (
        <section className="att-card att-clock-card">
          <div className="att-clock">
            <span className="att-clock__date">{formatDate(meta.date)}</span>
            <span className="att-clock__time">
              {clock.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour12: false })}
            </span>
            <span className="att-clock__note">เวลาของระบบ ใช้บันทึกการลงเวลา (ไม่ใช้เวลาของเครื่องท่าน)</span>
            <div className="att-rules">
              <span className="att-chip">เวลางาน {meta.work_in_time}–{meta.work_out_time}</span>
              <span className="att-chip">เปิดรับ check in {meta.checkin_open_time}</span>
              <span className="att-chip">ขาดครึ่งเช้าตั้งแต่ {meta.late_threshold}</span>
              <span className="att-chip">check out ได้ตั้งแต่ {meta.checkout_open_time}</span>
              <span className="att-chip">แจ้งเตือน {meta.reminder_at}</span>
              {meta.is_holiday && <span className="att-chip att-chip--holiday">วันนี้เป็นวันหยุด ไม่ต้อง check in</span>}
            </div>
          </div>

          <div className="att-punch">
            <div className="att-punch__times">
              <div className="att-punch__slot">
                <span className="att-punch__slot-label">เข้างาน</span>
                <span className="att-punch__slot-value">{formatTime(record?.check_in, true)}</span>
                {record?.status && <AttendanceStatusBadge row={record} />}
              </div>
              <div className="att-punch__slot">
                <span className="att-punch__slot-label">ออกงาน</span>
                <span className="att-punch__slot-value">{formatTime(record?.check_out, true)}</span>
              </div>
            </div>
            <div className="att-punch__actions">
              <button
                type="button"
                className="btn btn-primary att-punch__btn"
                disabled={busy || checkedIn}
                onClick={handleCheckIn}
              >
                {busy && !checkedIn ? 'กำลังตรวจตำแหน่ง...' : 'Check in'}
              </button>
              <button
                type="button"
                className="btn btn-secondary att-punch__btn"
                disabled={busy || !checkedIn || checkedOut || beforeCheckout}
                onClick={handleCheckOut}
              >
                {beforeCheckout && checkedIn && !checkedOut ? `Check out (${meta.checkout_open_time})` : 'Check out'}
              </button>
            </div>
            <span className="att-punch__meta">
              {record?.location ? `จุด check in: ${record.location.name}` : 'ต้องเชื่อมต่อ Wi‑Fi บริษัทและอนุญาตให้เบราว์เซอร์อ่านตำแหน่ง'}
            </span>
            {actionError && (
              <ErrorMessage error={actionError} title="ลงเวลาไม่สำเร็จ" showCode onDismiss={() => setActionError(null)} />
            )}
          </div>
        </section>
      )}

      {summary && (
        <section className="att-kpis" aria-label={`สรุปการสายปี ${summary.year}`}>
          <Kpi
            label={`สายสะสมปี ${summary.year}`}
            value={summary.late_count}
            hint={`ครบ ${summary.late_count_limit} ครั้ง นับขาดครึ่งเช้า 1 ครั้ง`}
            tone="warning"
          />
          <Kpi
            label="ขาดครึ่งเช้าจากการสาย"
            value={summary.converted_absences}
            hint={`เหลือเศษ ${summary.remainder} ครั้ง (เริ่มนับใหม่ทุกปี)`}
            tone="warning"
          />
          <Kpi label="ขาดครึ่งเช้าโดยตรง" value={summary.absent_half_morning} hint={`เข้าตั้งแต่ ${meta?.late_threshold ?? '09:40'} น.`} tone="danger" />
          <Kpi label="รวมขาดครึ่งเช้า" value={summary.total_half_morning_absences} hint="ไม่นับรายการที่ได้รับการยกเว้น" tone="info" />
        </section>
      )}

      <section className="att-card">
        <h2 className="att-card__title">ประวัติการลงเวลา</h2>
        <DataTable
          columns={historyColumns}
          rows={history.data}
          loading={loading}
          emptyMessage="ยังไม่มีการลงเวลาในช่วงที่เลือก"
          filters={
            <div className="att-filters">
              <label className="sr-only" htmlFor={ids.year}>ปี</label>
              <select id={ids.year} className="input-control" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {[0, 1, 2].map((d) => {
                  const y = new Date().getFullYear() - d
                  return <option key={y} value={y}>ปี {y + 543}</option>
                })}
              </select>
              <label className="sr-only" htmlFor={ids.month}>เดือน</label>
              <select id={ids.month} className="input-control" value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="">ทุกเดือน</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            </div>
          }
        />
      </section>

      <div className="att-split">
        <section className="att-card">
          <h2 className="att-card__title">ยื่นขอแก้เวลา</h2>
          <form onSubmit={submitCorrection} noValidate>
            <div className="att-form-grid">
              <FormField label="วันที่" htmlFor={ids.date} required error={formErrors.work_date}>
                <input id={ids.date} type="date" className="input-control" max={bangkokToday()} value={form.work_date} onChange={set('work_date')} />
              </FormField>
              <FormField label="เวลาเข้าที่ถูกต้อง" htmlFor={ids.in} error={formErrors.new_check_in}>
                <input id={ids.in} type="time" className="input-control" value={form.new_check_in} onChange={set('new_check_in')} />
              </FormField>
              <FormField label="เวลาออกที่ถูกต้อง" htmlFor={ids.out} error={formErrors.new_check_out}>
                <input id={ids.out} type="time" className="input-control" value={form.new_check_out} onChange={set('new_check_out')} />
              </FormField>
              <div className="att-form-grid__full">
                <FormField
                  label="เหตุผล"
                  htmlFor={ids.reason}
                  required
                  error={formErrors.reason}
                  helperText="กรอกเวลาเข้าหรือออกอย่างน้อย 1 ช่อง คำขอจะส่งให้ผู้บริหารอนุมัติ"
                >
                  <textarea id={ids.reason} className="input-control" rows={3} value={form.reason} onChange={set('reason')} placeholder="เช่น ลืมบันทึก check in" />
                </FormField>
              </div>
            </div>
            {formError && formError.status !== 422 && <ErrorMessage error={formError} showCode />}
            <div className="att-form-actions">
              <button type="submit" className="btn btn-primary">ส่งคำขอ</button>
            </div>
          </form>
        </section>

        <section className="att-card">
          <h2 className="att-card__title">คำขอแก้เวลาของฉัน</h2>
          <DataTable columns={correctionColumns} rows={corrections} loading={loading} emptyMessage="ยังไม่มีคำขอแก้เวลา" />
        </section>
      </div>

      {import.meta.env.DEV && (
        <details className="att-card att-devtools" open>
          <summary>เครื่องมือทดสอบ (แสดงเฉพาะตอนพัฒนา · Backend ต้องเป็น APP_ENV=local)</summary>

          <div className="att-devtools__row">
            <label>
              <input
                type="checkbox"
                checked={devTime.enabled}
                onChange={(e) => applyDevTime({ ...devTime, enabled: e.target.checked })}
              />{' '}
              ใช้เวลาที่กำหนดเอง
            </label>
            <input
              type="date"
              className="input-control"
              aria-label="วันที่ทดสอบ"
              value={devTime.date}
              onChange={(e) => applyDevTime({ ...devTime, date: e.target.value })}
            />
            <input
              type="time"
              step="1"
              className="input-control"
              aria-label="เวลาทดสอบ"
              value={devTime.time}
              onChange={(e) => applyDevTime({ ...devTime, time: e.target.value })}
            />
          </div>
          <div className="att-devtools__row">
            {['08:29:59', '08:30:00', '09:30:00', '09:30:01', '09:39:59', '09:40:00', '18:29:59', '18:30:00'].map((t) => (
              <button
                key={t}
                type="button"
                className={`btn btn-sm ${devTime.enabled && devTime.time === t ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => applyDevTime({ ...devTime, enabled: true, time: t })}
              >
                {t}
              </button>
            ))}
            <button type="button" className="btn btn-sm btn-danger" onClick={handleDevReset}>
              รีเซ็ต check in/out ของวันนี้
            </button>
          </div>
          <p>
            {devTime.enabled
              ? `ระบบจะถือว่าตอนนี้คือ ${devTime.date} ${devTime.time} สำหรับทุกคำขอในหน้านี้ (ส่งเป็น header X-Dev-Now)`
              : 'ใช้เวลาเซิร์ฟเวอร์จริง'}{' '}
            · ปุ่มรีเซ็ตล้างการลงเวลาและคำขอแก้เวลาของวันที่ระบบถือว่าเป็นวันนี้
          </p>

          <div className="att-devtools__row">
            <label>
              <input type="checkbox" checked={manual.enabled} onChange={(e) => setManual({ ...manual, enabled: e.target.checked })} />{' '}
              ใช้พิกัดที่กรอกเองแทน GPS
            </label>
            <input className="input-control" placeholder="latitude" value={manual.latitude} onChange={(e) => setManual({ ...manual, latitude: e.target.value })} />
            <input className="input-control" placeholder="longitude" value={manual.longitude} onChange={(e) => setManual({ ...manual, longitude: e.target.value })} />
          </div>
          <p>เว้นพิกัดว่างเพื่อทดสอบกรณีไม่อนุญาตตำแหน่ง · IP ที่ Laravel เห็นต้องตรงกับ IP ของจุด check in</p>
        </details>
      )}
    </div>
  )
}
