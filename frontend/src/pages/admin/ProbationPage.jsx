import { useEffect, useState } from 'react'
import { listCompanies } from '../../api/organization.js'
import { listProbations, recordProbationResult } from '../../api/probations.js'
import { DataTable, ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import './organization.css'
import './users.css'
import './employees/employees.css'

const STAGE_LABELS = { pre_probation: 'ช่วงทดลองแรก (คนต่างชาติ)', probation: 'ทดลองงาน' }
const STATUS = {
  in_probation: { variant: 'info', label: 'ระหว่างทดลองงาน' },
  passed: { variant: 'success', label: 'ผ่าน' },
  failed: { variant: 'danger', label: 'ไม่ผ่าน' },
}
const DATE = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' })

function formatDate(value) {
  return DATE.format(new Date(`${value}T00:00:00+07:00`))
}

function remaining(p) {
  if (p.status !== 'in_probation') return '—'
  if (p.days_remaining < 0) return <StatusBadge variant="danger" label={`เลยกำหนด ${-p.days_remaining} วัน`} showDot={false} />
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
  const variant = p.alert_date <= today ? 'warning' : 'neutral'
  return <StatusBadge variant={variant} label={`อีก ${p.days_remaining} วัน`} showDot={false} />
}

/** หน้าทดลองงาน — Feature 8 (ฉบับทดลองเรียก API จริง) · HR, Admin, SA */
export default function ProbationPage() {
  const { role } = useAuth()
  const isSA = role === 'SA'
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState('')
  const [status, setStatus] = useState('in_probation')
  const [page, setPage] = useState(1)
  // loading คำนวณจาก key ของคำขอล่าสุด จึงไม่ต้อง setState ตอนเริ่ม effect
  const [data, setData] = useState({ key: null, rows: [], meta: null })
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState('')
  const [deciding, setDeciding] = useState(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!isSA) return
    listCompanies().then((res) => setCompanies(res?.data || [])).catch(setError)
  }, [isSA])

  const requestKey = `${status}|${companyId}|${page}|${tick}`
  const loading = data.key !== requestKey

  useEffect(() => {
    let cancelled = false
    listProbations({ status, company_id: companyId, page })
      .then((res) => !cancelled && setData({ key: requestKey, rows: res?.data || [], meta: res?.meta || null }))
      .catch((err) => {
        if (cancelled) return
        setError(err)
        setData({ key: requestKey, rows: [], meta: null })
      })
    return () => {
      cancelled = true
    }
  }, [status, companyId, page, requestKey])

  const columns = [
    {
      key: 'employee',
      label: 'พนักงาน',
      render: (p) => (
        <div>
          <div className="user-cell__name">{p.employee.name}</div>
          <div className="user-cell__sub">
            {p.employee.employee_code} · {p.employee.nationality_type === 'foreign' ? 'ต่างชาติ' : 'ไทย'}
            {isSA && p.employee.company ? ` · ${p.employee.company}` : ''}
          </div>
        </div>
      ),
    },
    { key: 'stage', label: 'ช่วง', render: (p) => `${STAGE_LABELS[p.stage] || p.stage} (${p.days} วัน)` },
    { key: 'start_date', label: 'เริ่ม', render: (p) => formatDate(p.start_date) },
    { key: 'end_date', label: 'ครบกำหนด', render: (p) => formatDate(p.end_date) },
    { key: 'alert_date', label: 'แจ้ง HR', render: (p) => `${formatDate(p.alert_date)}${p.alerted_at ? ' ✓' : ''}` },
    { key: 'remaining', label: 'คงเหลือ', render: remaining },
    {
      key: 'status',
      label: 'สถานะ',
      render: (p) => <StatusBadge variant={STATUS[p.status]?.variant} label={STATUS[p.status]?.label || p.status} />,
    },
    { key: 'result', label: 'ผลประเมิน', render: (p) => p.result || '—' },
    {
      key: 'actions',
      label: '',
      render: (p) =>
        p.status === 'in_probation' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDeciding(p)}>
            บันทึกผล
          </button>
        ),
    },
  ]

  const meta = data.meta

  return (
    <div className="page-stack">
      <div className="emp-test-banner" role="note">
        หน้านี้เป็นฉบับทดลองสำหรับทดสอบ API ของ Feature 8 ข้อมูลที่บันทึกจะเข้าฐานข้อมูลจริง · รอบทดลองงานสร้างอัตโนมัติเมื่อเพิ่มพนักงานประเภท
        &quot;พนักงานทดลองงาน&quot; · จำนวนวันตั้งได้ที่หน้าตั้งค่าระบบ
      </div>
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      {notice && (
        <div className="emp-test-banner" role="status">
          {notice}
        </div>
      )}

      {deciding && (
        <ResultForm
          probation={deciding}
          onCancel={() => setDeciding(null)}
          onDone={(message) => {
            setDeciding(null)
            setNotice(message)
            setTick((t) => t + 1)
          }}
        />
      )}

      <section className="card card-stack">
        <div className="emp-toolbar">
          <select className="input-control emp-search" aria-label="สถานะ" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="in_probation">ระหว่างทดลองงาน</option>
            <option value="passed">ผ่านแล้ว</option>
            <option value="failed">ไม่ผ่าน</option>
            <option value="all">ทั้งหมด</option>
          </select>
          {isSA && companies.length > 1 && (
            <select className="input-control emp-search" aria-label="เลือกบริษัท" value={companyId} onChange={(e) => { setCompanyId(e.target.value); setPage(1) }}>
              <option value="">ทุกบริษัท</option>
              {companies.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.label || `${c.name} — ${c.branch}`}
                </option>
              ))}
            </select>
          )}
        </div>
        <DataTable
          columns={columns}
          rows={data.rows}
          loading={loading}
          emptyMessage="ไม่มีรายการทดลองงานตามเงื่อนไขนี้"
          pagination={meta && { page: meta.current_page, totalPages: meta.last_page, total: meta.total, onPageChange: setPage }}
        />
      </section>
    </div>
  )
}

/** ฟอร์มบันทึกผลผ่านหรือไม่ผ่าน · ไม่มีการขยายเวลาทดลองงาน */
function ResultForm({ probation, onCancel, onDone }) {
  const [status, setStatus] = useState('passed')
  const [result, setResult] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const passHint =
    probation.stage === 'pre_probation'
      ? 'ผ่าน: ระบบเริ่มนับทดลองงานรอบใหม่ให้วันถัดจากครบช่วงแรก'
      : 'ผ่าน: เปลี่ยนเป็นพนักงานประจำในทุกหน้า และส่งต่อให้ระบบโควตาวันลา (Feature 6)'

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await recordProbationResult(probation.id, { status, result: result.trim() || null })
      onDone(res?.message || 'บันทึกผลเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card card-stack">
      <div className="card-head">
        <h2 className="h2">
          บันทึกผล{STAGE_LABELS[probation.stage]} · {probation.employee.employee_code} {probation.employee.name}
        </h2>
      </div>
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      <form onSubmit={submit} className="card-stack">
        <FormField label="ผลการทดลองงาน" htmlFor="pb-status" required helperText={status === 'passed' ? passHint : 'ไม่ผ่าน: บันทึกผลเท่านั้น หากสิ้นสุดการจ้างให้บันทึกลาออกที่หน้าพนักงาน'}>
          <select id="pb-status" className="input-control" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="passed">ผ่าน</option>
            <option value="failed">ไม่ผ่าน</option>
          </select>
        </FormField>
        <FormField label="ผลประเมินหรือหมายเหตุ" htmlFor="pb-result" error={error?.errors?.result?.[0]}>
          <textarea id="pb-result" className="input-control" rows={3} maxLength={500} value={result} onChange={(e) => setResult(e.target.value)} />
        </FormField>
        <div className="org-form-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={busy}>
            ยกเลิก
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? 'กำลังบันทึก...' : 'บันทึกผล'}
          </button>
        </div>
      </form>
    </section>
  )
}
