import { useEffect, useState } from 'react'
import {
  createEmployee,
  getEmployee,
  getEmployeeOptions,
  listEmployees,
  rehireEmployee,
  resignEmployee,
  updateEmployee,
  validateEmployeeStep,
} from '../../api/employees.js'
import { listHolidayCalendars } from '../../api/holidays.js'
import { listCompanies, listOfficeLocations, listPositions, listTeams } from '../../api/organization.js'
import { DataTable, ErrorMessage, FormField, StatusBadge, StepForm } from '../../components/common/index.js'
import EmployeeFields from './employees/EmployeeFields.jsx'
import { STEP_TITLES, fromDetail, sampleValues, toPayload } from './employees/employeeForm.js'
import './organization.css'
import './users.css'
import './employees/employees.css'

const STATUS_FILTERS = [
  { value: 'active', label: 'ทำงานอยู่' },
  { value: 'probation', label: 'ทดลองงาน' },
  { value: 'resigned', label: 'ลาออกแล้ว' },
  { value: 'all', label: 'ทั้งหมด' },
]

const ACCOUNT_BADGE = {
  active: { variant: 'success', label: 'ใช้งานได้' },
  pending: { variant: 'warning', label: 'รอตั้งรหัสผ่าน' },
  inactive: { variant: 'neutral', label: 'ปิดบัญชี' },
  none: { variant: 'neutral', label: 'ไม่มีบัญชี' },
}

/**
 * หน้ารายชื่อและเพิ่มพนักงาน — Feature 3 (ฉบับทดลองเรียก API จริง)
 * ใช้ทดสอบ Backend: รายชื่อ ฟอร์ม 3 หน้าที่ตรวจทีละหน้า ดูรายละเอียด แก้ไขรายหน้า บันทึกลาออก และรับกลับเข้าทำงาน
 */
export default function EmployeesPage() {
  const [lists, setLists] = useState(null)
  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState({ total: 0, last_page: 1 })
  const [filter, setFilter] = useState({ status: 'active', q: '', page: 1 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState('')
  const [mode, setMode] = useState(null) // null | 'create' | { id }
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([getEmployeeOptions(), listCompanies(), listPositions(), listTeams(), listOfficeLocations(), listEmployees({ per_page: 100 }), listHolidayCalendars()])
      .then(([opt, companies, positions, teams, locations, people, calendars]) => {
        if (cancelled) return
        const byCompany = (items, label = (i) => i.name) =>
          (items?.data || []).map((i) => ({ value: i.id, label: label(i), company_id: i.company_id }))
        setLists({
          ...opt.data,
          companies: (companies?.data || []).map((c) => ({ value: c.id, label: c.label || `${c.name} — ${c.branch}` })),
          positions: byCompany(positions),
          teams: byCompany(teams),
          locations: byCompany(locations),
          supervisors: (people?.data || []).map((p) => ({
            value: p.id, label: `${p.employee_code} ${p.full_name_th || p.email}`, company_id: p.company_id,
          })),
          roles: [{ value: 'EMP', label: 'Employee' }, { value: 'LEAD', label: 'Lead' }],
          calendars: (calendars?.data || []).filter((c) => c.status !== 'archived').map((c) => ({
            value: c.id, label: `${c.name} ${c.year}`, company_id: c.company_id,
          })),
        })
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [reloadTick])

  useEffect(() => {
    let cancelled = false
    listEmployees(filter)
      .then((res) => {
        if (cancelled) return
        setRows(res?.data || [])
        setMeta(res?.meta || { total: 0, last_page: 1 })
      })
      .catch((err) => !cancelled && setError(err))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [filter, reloadTick])

  function changeFilter(next) {
    setLoading(true)
    setFilter((prev) => ({ ...prev, page: 1, ...next }))
  }

  function handleDone(message, nextMode = null) {
    setNotice(message)
    setMode(nextMode)
    setLoading(true)
    setReloadTick((t) => t + 1)
  }

  const columns = [
    { key: 'employee_code', label: 'รหัส', render: (r) => <strong>{r.employee_code}</strong> },
    {
      key: 'full_name_th',
      label: 'ชื่อ',
      render: (r) => (
        <div>
          <div className="user-cell__name">{r.full_name_th || '— ยังไม่มีข้อมูลหน้า 1 —'}</div>
          <div className="mut">{r.email}</div>
        </div>
      ),
    },
    { key: 'company_label', label: 'บริษัท', render: (r) => r.company_label || '-' },
    { key: 'position_name', label: 'ตำแหน่ง / ทีม', render: (r) => [r.position_name, r.team_name].filter(Boolean).join(' · ') || '-' },
    { key: 'employee_type_label', label: 'ประเภท', render: (r) => r.employee_type_label || '-' },
    {
      key: 'status',
      label: 'สถานะ / บัญชี',
      render: (r) => (
        <div className="emp-badges">
          <StatusBadge variant={r.status === 'active' ? 'success' : 'danger'} label={r.status === 'active' ? 'ทำงานอยู่' : 'ลาออกแล้ว'} showDot={false} />
          <StatusBadge {...ACCOUNT_BADGE[r.account_status]} showDot={false} />
        </div>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode({ id: r.id })}>
          ดูข้อมูล
        </button>
      ),
    },
  ]

  return (
    <div className="page-stack">
      <div className="emp-test-banner" role="note">
        หน้านี้เป็นฉบับทดลองสำหรับทดสอบ API ของ Feature 3 ข้อมูลที่บันทึกจะเข้าฐานข้อมูลจริง กรุณาใช้ข้อมูลสมมติเท่านั้น
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      {notice && (
        <div className="notice-banner--success" role="status">
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNotice('')}>
            ปิด
          </button>
        </div>
      )}

      {mode === 'create' && lists && (
        <CreateEmployee lists={lists} onCancel={() => setMode(null)} onDone={(res) => handleDone(res.message, { id: res.data.id })} />
      )}
      {mode?.id && lists && <EmployeeDetail key={mode.id} id={mode.id} lists={lists} onClose={() => setMode(null)} onDone={handleDone} />}

      <section className="card card-stack">
        <div className="card-head">
          <div>
            <h2 className="h2">รายชื่อพนักงาน</h2>
            <div className="mut">ทั้งหมด {meta.total} คน</div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" disabled={!lists} onClick={() => setMode('create')}>
            + เพิ่มพนักงาน
          </button>
        </div>

        <div className="emp-toolbar">
          <div className="emp-chips" role="radiogroup" aria-label="กรองตามสถานะ">
            {STATUS_FILTERS.map((s) => (
              <button
                key={s.value}
                type="button"
                role="radio"
                aria-checked={filter.status === s.value}
                className={`emp-chip ${filter.status === s.value ? 'emp-chip--active' : ''}`}
                onClick={() => changeFilter({ status: s.value })}
              >
                {s.label}
              </button>
            ))}
          </div>
          <input
            className="input-control emp-search"
            placeholder="ค้นหารหัส ชื่อ ชื่อเล่น หรืออีเมล"
            aria-label="ค้นหาพนักงาน"
            defaultValue={filter.q}
            onKeyDown={(e) => e.key === 'Enter' && changeFilter({ q: e.currentTarget.value.trim() })}
          />
        </div>

        <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="ไม่พบพนักงานตามเงื่อนไข" />

        {meta.last_page > 1 && (
          <div className="org-form-actions">
            <button type="button" className="btn btn-secondary btn-sm" disabled={filter.page <= 1} onClick={() => changeFilter({ page: filter.page - 1 })}>
              ก่อนหน้า
            </button>
            <span className="mut">หน้า {filter.page} / {meta.last_page}</span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={filter.page >= meta.last_page} onClick={() => changeFilter({ page: filter.page + 1 })}>
              ถัดไป
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

/** ฟอร์มเพิ่มพนักงาน 3 หน้า · กดถัดไปแล้วเรียก validate-step ของหน้านั้นก่อน */
function CreateEmployee({ lists, onCancel, onDone }) {
  const [values, setValues] = useState({ 'profile.nationality_type': 'thai', 'employment.role_code': 'EMP' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const setField = (path, value) => setValues((prev) => ({ ...prev, [path]: value }))

  async function checkStep(step) {
    setError(null)
    try {
      await validateEmployeeStep(step, toPayload(values, [step], 'create'))
      setErrors({})
      return true
    } catch (err) {
      setErrors(err.errors || {})
      setError(err)
      return false
    }
  }

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      onDone(await createEmployee(toPayload(values, [1, 2, 3], 'create')))
    } catch (err) {
      setErrors(err.errors || {})
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  const steps = [1, 2, 3].map((step) => ({
    id: `step-${step}`,
    title: STEP_TITLES[step],
    validate: () => checkStep(step),
    content: <EmployeeFields step={step} mode="create" values={values} onChange={setField} lists={lists} errors={errors} disabled={saving} />,
  }))

  return (
    <section className="card card-stack">
      <div className="card-head">
        <h2 className="h2">เพิ่มพนักงาน</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setValues((prev) => ({ ...prev, ...sampleValues(lists) }))}>
          เติมข้อมูลสมมติ
        </button>
      </div>
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      <StepForm steps={steps} onSubmit={submit} onCancel={onCancel} submitLabel="บันทึกและส่งลิงก์ตั้งรหัสผ่าน" loading={saving} />
    </section>
  )
}

/** รายละเอียดพนักงาน พร้อมแก้ไขทีละหน้า บันทึกลาออก และรับกลับเข้าทำงาน */
function EmployeeDetail({ id, lists, onClose, onDone }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState(null)
  const [action, setAction] = useState(null) // { type: 'edit', step } | { type: 'resign' } | { type: 'rehire' }

  useEffect(() => {
    let cancelled = false
    getEmployee(id)
      .then((res) => !cancelled && setDetail(res.data))
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [id])

  if (error) return <ErrorMessage error={error} showCode onDismiss={onClose} />
  if (!detail) return <section className="card mut">กำลังโหลดข้อมูลพนักงาน...</section>

  const resigned = detail.status === 'resigned'
  const p = detail.profile || {}
  const e = detail.employment || {}
  const rows = [
    ['ชื่อ', `${p.full_name_th || '-'} (${p.first_name_en || ''} ${p.last_name_en || ''})`],
    ['สัญชาติ / เอกสาร', p.nationality_type === 'foreign' ? `ต่างชาติ · Passport ${p.passport_no_masked || '-'}` : `ไทย · บัตร ${p.national_id_masked || '-'}`],
    ['อีเมลบริษัท', `${detail.account?.email || '-'} (${ACCOUNT_BADGE[detail.account?.status || 'none'].label} · ${detail.account?.role_code || '-'})`],
    ['ติดต่อ', [detail.contact?.personal_phone, detail.contact?.personal_email].filter(Boolean).join(' · ') || '-'],
    ['บริษัท', e.company_label || '-'],
    ['ตำแหน่ง / ทีม / ระดับ', [e.position_name, e.team_name, e.job_level_label].filter(Boolean).join(' · ') || '-'],
    ['ประเภท', [e.employee_type_label, e.employment_type_label, e.manpower_type_label].filter(Boolean).join(' · ') || '-'],
    ['เวลางานรายคน', e.work_in_time ? `${e.work_in_time} – ${e.work_out_time} น.` : '-'],
    ['ผู้บังคับบัญชา', e.supervisor_name || '-'],
  ]

  return (
    <section className="card card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">
            {detail.employee_code} {p.full_name_th}
          </h2>
          <StatusBadge variant={resigned ? 'danger' : 'success'} label={resigned ? 'ลาออกแล้ว' : 'ทำงานอยู่'} showDot={false} />
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          ปิด
        </button>
      </div>

      <dl className="emp-detail">
        {rows.map(([term, text]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>

      <div>
        <div className="mut">ประวัติการจ้าง (EMPLOYMENT_PERIOD)</div>
        <ul className="emp-periods">
          {detail.periods.map((period) => (
            <li key={period.id}>
              {period.company_label} · {period.start_date} – {period.end_date || 'ปัจจุบัน'}
              {period.end_reason_label ? ` (${period.end_reason_label})` : ''}
            </li>
          ))}
        </ul>
      </div>

      <div className="org-form-actions emp-actions">
        {!resigned &&
          [1, 2, 3].map((step) => (
            <button key={step} type="button" className="btn btn-secondary btn-sm" onClick={() => setAction({ type: 'edit', step })}>
              แก้ไขหน้า {step}
            </button>
          ))}
        {resigned ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAction({ type: 'rehire' })}>
            รับกลับเข้าทำงาน
          </button>
        ) : (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setAction({ type: 'resign' })}>
            บันทึกลาออก
          </button>
        )}
      </div>

      {action?.type === 'edit' && (
        <SectionForm
          key={action.step}
          title={`แก้ไขหน้า ${action.step}: ${STEP_TITLES[action.step]}`}
          step={action.step}
          mode="update"
          detail={detail}
          lists={lists}
          onCancel={() => setAction(null)}
          send={(values) => {
            const payload = toPayload(values, [action.step], 'update')
            // ส่งที่อยู่ทะเบียนบ้านและผู้ติดต่อฉุกเฉินคนอื่นกลับไปด้วย เพราะหน้าทดลองแก้เฉพาะคนแรกและที่อยู่ปัจจุบัน
            if (action.step === 2) {
              payload.addresses.registered = detail.addresses.registered
              payload.emergency_contacts = [payload.emergency_contacts[0], ...detail.emergency_contacts.slice(1)]
            }
            return updateEmployee(id, payload)
          }}
          onDone={(res) => onDone(res.message, { id })}
        />
      )}
      {action?.type === 'rehire' && (
        <SectionForm
          title="รับกลับเข้าทำงาน (รหัสเดิม รอบการจ้างใหม่)"
          step={3}
          mode="rehire"
          detail={detail}
          lists={lists}
          onCancel={() => setAction(null)}
          send={(values) => rehireEmployee(id, toPayload(values, [3], 'rehire'))}
          onDone={(res) => onDone(res.message, { id })}
        />
      )}
      {action?.type === 'resign' && <ResignForm id={id} lists={lists} onCancel={() => setAction(null)} onDone={(res) => onDone(res.message, { id })} />}
    </section>
  )
}

function SectionForm({ title, step, mode, detail, lists, send, onCancel, onDone }) {
  const [values, setValues] = useState(() => fromDetail(detail))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      onDone(await send(values))
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
      <div className="inline-form-box__title">{title}</div>
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      <EmployeeFields
        step={step}
        mode={mode}
        values={values}
        onChange={(path, value) => setValues((prev) => ({ ...prev, [path]: value }))}
        lists={lists}
        errors={error?.errors}
        disabled={saving}
      />
      <div className="org-form-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={saving}>
          ยกเลิก
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? 'กำลังบันทึก...' : 'บันทึก'}
        </button>
      </div>
    </form>
  )
}

function ResignForm({ id, lists, onCancel, onDone }) {
  const [form, setForm] = useState(() => ({ end_date: new Date().toISOString().slice(0, 10), end_reason: 'resigned', note: '' }))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const errors = error?.errors || {}

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      onDone(await resignEmployee(id, { ...form, note: form.note || null }))
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
      <div className="inline-form-box__title">บันทึกลาออก (ระบบปิดบัญชีและออกจากระบบทุกอุปกรณ์ทันที)</div>
      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}
      <div className="org-form-grid">
        <FormField label="วันที่สิ้นสุดการจ้าง" htmlFor="resign-date" required error={errors.end_date}>
          <input id="resign-date" type="date" className="input-control" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
        </FormField>
        <FormField label="เหตุผล" htmlFor="resign-reason" required error={errors.end_reason}>
          <select id="resign-reason" className="input-control" value={form.end_reason} onChange={(e) => setForm({ ...form, end_reason: e.target.value })}>
            {lists.end_reasons.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="หมายเหตุ (บันทึกในประวัติระบบ)" htmlFor="resign-note" error={errors.note}>
          <input id="resign-note" className="input-control" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </FormField>
      </div>
      <div className="org-form-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={saving}>
          ยกเลิก
        </button>
        <button type="submit" className="btn btn-danger btn-sm" disabled={saving}>
          {saving ? 'กำลังบันทึก...' : 'ยืนยันบันทึกลาออก'}
        </button>
      </div>
    </form>
  )
}
