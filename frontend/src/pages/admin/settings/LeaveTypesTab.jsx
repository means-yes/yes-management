import { useState } from 'react'
import { createLeaveType, updateLeaveType } from '../../../api/settings.js'
import { DataTable, ErrorMessage, FormField, StatusBadge } from '../../../components/common/index.js'

const EMPTY_FORM = {
  name: '',
  default_days: '',
  cert_required_days: '',
  team_overlap_ok: false,
  probation_exempt: false,
  counts_holidays: false,
}

const FLAGS = [
  { key: 'team_overlap_ok', label: 'ลาซ้อนกับคนในทีมได้' },
  { key: 'probation_exempt', label: 'ใช้ได้ระหว่างทดลองงาน' },
  { key: 'counts_holidays', label: 'นับวันหยุดในช่วงลาเป็นวันลา' },
]

function yesNo(value) {
  return <StatusBadge variant={value ? 'success' : 'neutral'} label={value ? 'ใช่' : 'ไม่ใช่'} showDot={false} />
}

/** แท็บ 2: ประเภทลา (LEAVE_TYPE) · เพิ่มและแก้ไขได้ ไม่มีการลบเพราะใบลาจะอ้างถึง */
export default function LeaveTypesTab({ leaveTypes, loading, onChanged }) {
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const fieldErrors = error?.errors || {}

  function openForm(row) {
    setEditingId(row?.id ?? null)
    setForm(
      row
        ? { ...row, default_days: String(row.default_days), cert_required_days: row.cert_required_days ?? '' }
        : EMPTY_FORM,
    )
    setError(null)
    setFormOpen(true)
  }

  function setField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: form.name,
        default_days: form.default_days === '' ? null : Number(form.default_days),
        cert_required_days: form.cert_required_days === '' ? null : Number(form.cert_required_days),
        team_overlap_ok: form.team_overlap_ok,
        probation_exempt: form.probation_exempt,
        counts_holidays: form.counts_holidays,
      }
      const response = editingId ? await updateLeaveType(editingId, payload) : await createLeaveType(payload)
      setFormOpen(false)
      onChanged(response?.message || 'บันทึกประเภทลาเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  const columns = [
    { key: 'name', label: 'ประเภทลา', render: (row) => <span className="user-cell__name">{row.name}</span> },
    { key: 'default_days', label: 'โควตาต่อปี', render: (row) => `${row.default_days} วัน` },
    {
      key: 'cert_required_days',
      label: 'ต้องแนบใบรับรองแพทย์',
      render: (row) => (row.cert_required_days ? `ลาติดกัน ${row.cert_required_days} วันขึ้นไป` : 'ไม่ต้องแนบ'),
    },
    ...FLAGS.map(({ key, label }) => ({ key, label, render: (row) => yesNo(row[key]) })),
    {
      key: 'actions',
      label: 'จัดการ',
      render: (row) => (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openForm(row)}>
          แก้ไข
        </button>
      ),
    },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">ประเภทลา</h2>
          <div className="mut">ใช้ร่วมกันทุกบริษัท โควตาต่อปีใช้เป็นค่าตั้งต้นของโควตาวันลา</div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => openForm(null)}>
          + เพิ่มประเภทลา
        </button>
      </div>

      {formOpen && (
        <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
          <div className="inline-form-box__title">{editingId ? 'แก้ไขประเภทลา' : 'เพิ่มประเภทลาใหม่'}</div>
          {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

          <div className="org-form-grid">
            <FormField label="ชื่อประเภทลา" htmlFor="lt-name" required error={fieldErrors.name}>
              <input
                id="lt-name"
                type="text"
                className="input-control"
                value={form.name}
                onChange={(event) => setField('name', event.target.value)}
                disabled={saving}
              />
            </FormField>
            <FormField label="โควตาต่อปี (วัน)" htmlFor="lt-days" required helperText="ระบุทีละครึ่งวันได้ เช่น 1.5" error={fieldErrors.default_days}>
              <input
                id="lt-days"
                type="number"
                min="0"
                step="0.5"
                className="input-control"
                value={form.default_days}
                onChange={(event) => setField('default_days', event.target.value)}
                disabled={saving}
              />
            </FormField>
            <FormField
              label="ลาติดกันกี่วันต้องแนบใบรับรองแพทย์"
              htmlFor="lt-cert"
              helperText="เว้นว่างหากไม่ต้องแนบ"
              error={fieldErrors.cert_required_days}
            >
              <input
                id="lt-cert"
                type="number"
                min="1"
                className="input-control"
                value={form.cert_required_days}
                onChange={(event) => setField('cert_required_days', event.target.value)}
                disabled={saving}
              />
            </FormField>
            {FLAGS.map(({ key, label }) => (
              <FormField key={key} label={label} htmlFor={`lt-${key}`} error={fieldErrors[key]}>
                <input
                  id={`lt-${key}`}
                  type="checkbox"
                  checked={Boolean(form[key])}
                  onChange={(event) => setField(key, event.target.checked)}
                  disabled={saving}
                />
              </FormField>
            ))}
          </div>

          <div className="org-form-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFormOpen(false)} disabled={saving}>
              ยกเลิก
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึก'}
            </button>
          </div>
        </form>
      )}

      <DataTable columns={columns} rows={leaveTypes} loading={loading} emptyMessage="ยังไม่มีประเภทลา" />
    </div>
  )
}
