import { useCallback, useEffect, useId, useState } from 'react'
import {
  createLeaveType,
  deleteLeaveType,
  listLeaveTypes,
  normalizeSettingsError,
  updateLeaveType,
} from '../../../api/settings.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge,
} from '../../../components/common/index.js'

const EMPTY_LEAVE_FORM = {
  name: '',
  default_days: '',
  // ลาไม่รับค่าจ้าง: none = ไม่มี (สูงสุดเท่าวันรับค่าจ้าง) · limit = กำหนดวันสูงสุด · unlimited = ไม่จำกัด
  unpaid_mode: 'none',
  max_days: '',
  cert_required_days: '0',
  team_overlap_ok: 'true',
  probation_exempt: 'false',
  counts_holidays: 'false',
}

function validateLeaveForm(values) {
  const errors = {}
  if (!values.name.trim()) {
    errors.name = 'กรุณาระบุชื่อประเภทการลา'
  }
  const days = Number(values.default_days)
  if (values.default_days === '' || !Number.isInteger(days) || days < 0) {
    errors.default_days = 'กรุณาระบุวันลาที่ได้รับค่าจ้างเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป'
  }
  if (values.unpaid_mode === 'limit') {
    const max = Number(values.max_days)
    if (values.max_days === '' || !Number.isInteger(max) || max <= days) {
      errors.max_days = 'กรุณาระบุวันลาสูงสุดเป็นจำนวนเต็มที่มากกว่าวันลาที่ได้รับค่าจ้าง'
    }
  }
  const certDays = Number(values.cert_required_days)
  if (values.cert_required_days === '' || !Number.isInteger(certDays) || certDays < 0) {
    errors.cert_required_days = 'กรุณาระบุจำนวนวันบังคับใบรับรองแพทย์เป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป'
  }
  return errors
}

export default function LeaveTypesTab({ onSuccess }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingItem, setEditingItem] = useState(null)
  const [form, setForm] = useState(EMPTY_LEAVE_FORM)
  const [fieldErrors, setFieldErrors] = useState({})
  const [deleteTarget, setDeleteTarget] = useState(null)

  const [reloadKey, setReloadKey] = useState(0)

  const idPrefix = useId()

  useEffect(() => {
    let cancelled = false

    async function run() {
      try {
        const response = await listLeaveTypes()
        if (!cancelled) {
          setItems(response?.data ?? [])
          setError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setError(normalizeSettingsError(err))
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const triggerReload = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadKey((prev) => prev + 1)
  }, [])

  function handleOpenCreate() {
    if (formOpen && !editingItem) {
      setFormOpen(false)
      setFieldErrors({})
      return
    }
    setEditingItem(null)
    setForm(EMPTY_LEAVE_FORM)
    setFieldErrors({})
    setError(null)
    setFormOpen(true)
  }

  function handleOpenEdit(row) {
    setEditingItem(row)
    setForm({
      name: row.name ?? '',
      default_days: String(row.default_days ?? 0),
      unpaid_mode:
        row.max_days === null ? 'unlimited' : Number(row.max_days) > Number(row.default_days) ? 'limit' : 'none',
      max_days: row.max_days === null || row.max_days === undefined ? '' : String(row.max_days),
      cert_required_days: String(row.cert_required_days ?? 0),
      team_overlap_ok: row.team_overlap_ok ? 'true' : 'false',
      probation_exempt: row.probation_exempt ? 'true' : 'false',
      counts_holidays: row.counts_holidays ? 'true' : 'false',
    })
    setFieldErrors({})
    setError(null)
    setFormOpen(true)
  }

  function handleCancelForm() {
    setFormOpen(false)
    setEditingItem(null)
    setForm(EMPTY_LEAVE_FORM)
    setFieldErrors({})
  }

  function handleFieldChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  async function handleSubmitForm(event) {
    event.preventDefault()
    setError(null)
    const validation = validateLeaveForm(form)
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation)
      return
    }

    const payload = {
      name: form.name.trim(),
      default_days: Number(form.default_days),
      // ไม่มีลาไม่รับค่าจ้าง = สูงสุดเท่าวันรับค่าจ้าง · ไม่จำกัด = null
      max_days:
        form.unpaid_mode === 'unlimited'
          ? null
          : form.unpaid_mode === 'limit'
            ? Number(form.max_days)
            : Number(form.default_days),
      cert_required_days: Number(form.cert_required_days),
      team_overlap_ok: form.team_overlap_ok === 'true',
      probation_exempt: form.probation_exempt === 'true',
      counts_holidays: form.counts_holidays === 'true',
    }

    setSaving(true)
    try {
      if (editingItem) {
        await updateLeaveType(editingItem.id, payload)
      } else {
        await createLeaveType(payload)
      }
      handleCancelForm()
      triggerReload()
      onSuccess?.('บันทึกข้อมูลประเภทการลาเรียบร้อยแล้ว')
    } catch (err) {
      const normalized = normalizeSettingsError(err)
      setError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) {
        setFieldErrors(normalized.errors)
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    setError(null)
    try {
      await deleteLeaveType(deleteTarget.id)
      setDeleteTarget(null)
      triggerReload()
      onSuccess?.('ลบประเภทการลาเรียบร้อยแล้ว')
    } catch (err) {
      setError(normalizeSettingsError(err))
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const columns = [
    {
      key: 'name',
      label: 'ประเภทการลา',
      render: (row) => <strong className="audit-cell-primary">{row.name}</strong>,
    },
    {
      key: 'default_days',
      label: 'รับค่าจ้าง/ปี',
      render: (row) => `${row.default_days} วัน`,
    },
    {
      key: 'max_days',
      label: 'ลาสูงสุด/ปี',
      render: (row) =>
        row.max_days === null ? (
          <StatusBadge variant="info" label="ไม่จำกัด (ส่วนเกินไม่รับค่าจ้าง)" />
        ) : Number(row.max_days) > Number(row.default_days) ? (
          `${row.max_days} วัน (ไม่รับค่าจ้าง ${Number(row.max_days) - Number(row.default_days)} วัน)`
        ) : (
          `${row.max_days ?? row.default_days} วัน`
        ),
    },
    {
      key: 'team_overlap_ok',
      label: 'ลาซ้อนในทีม',
      render: (row) => (
        <StatusBadge
          variant={row.team_overlap_ok ? 'success' : 'danger'}
          label={row.team_overlap_ok ? 'ซ้อนทีมได้' : 'ห้ามซ้อนทีม'}
        />
      ),
    },
    {
      key: 'cert_required_days',
      label: 'ใบรับรองแพทย์',
      render: (row) =>
        Number(row.cert_required_days) > 0 ? (
          <StatusBadge variant="warning" label={`ตั้งแต่ ${row.cert_required_days} วันขึ้นไป`} />
        ) : (
          <StatusBadge variant="neutral" label="ไม่บังคับ" />
        ),
    },
    {
      key: 'probation_exempt',
      label: 'ระหว่างทดลองงาน',
      render: (row) => (
        <StatusBadge
          variant={row.probation_exempt ? 'info' : 'neutral'}
          label={row.probation_exempt ? 'ใช้สิทธิ์ได้' : 'หลังผ่านทดลองงาน'}
        />
      ),
    },
    {
      key: 'counts_holidays',
      label: 'การนับวันหยุด',
      render: (row) => (
        <StatusBadge
          variant={row.counts_holidays ? 'warning' : 'neutral'}
          label={row.counts_holidays ? 'นับรวมวันหยุด' : 'เฉพาะวันทำงาน'}
        />
      ),
    },
    {
      key: 'actions',
      label: 'จัดการ',
      render: (row) => (
        <div className="settings-row-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleOpenEdit(row)}
            disabled={saving || deleting}
          >
            แก้ไข
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setDeleteTarget(row)}
            disabled={saving || deleting}
          >
            ลบ
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">จัดการประเภทการลาและกติกาวันลา</h2>
          <p className="settings-section-sub">
            กติกาประเภทการลาที่ใช้ร่วมกันทั้งระบบ (แสดงผลตามโครงสร้างข้อมูลปัจจุบัน)
          </p>
        </div>

        <div className="settings-section-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleOpenCreate}
            disabled={saving || deleting}
          >
            {formOpen && !editingItem ? 'ปิดฟอร์มเพิ่มประเภทลา' : '+ เพิ่มประเภทการลาใหม่'}
          </button>
        </div>
      </div>

      {error && (
        <ErrorMessage
          error={error}
          title="ไม่สามารถดำเนินการข้อมูลประเภทการลาได้"
          onRetry={items.length === 0 ? triggerReload : undefined}
          onDismiss={() => setError(null)}
          showCode
        />
      )}

      {formOpen && (
        <form className="settings-inline-box" onSubmit={handleSubmitForm} noValidate>
          <h3 className="settings-sub-title">
            {editingItem ? `แก้ไขประเภทการลา: ${editingItem.name}` : 'เพิ่มประเภทการลาใหม่'}
          </h3>

          <div className="settings-form-grid settings-form-grid--3">
            <FormField
              label="ชื่อประเภทการลา"
              htmlFor={`${idPrefix}-name`}
              required
              error={fieldErrors.name}
            >
              <input
                id={`${idPrefix}-name`}
                type="text"
                className="input-control"
                placeholder="เช่น ลาอุปสมบท / ลาเพื่อสมรส"
                value={form.name}
                onChange={(event) => handleFieldChange('name', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>

            <FormField
              label="วันลาที่ได้รับค่าจ้าง (วัน/ปี)"
              htmlFor={`${idPrefix}-days`}
              required
              helperText="โควตาที่ได้รับค่าจ้าง ส่วนที่ลาเกินจะเป็นลาไม่รับค่าจ้างตามที่ตั้งด้านล่าง"
              error={fieldErrors.default_days}
            >
              <input
                id={`${idPrefix}-days`}
                type="number"
                min="0"
                step="1"
                className="input-control"
                value={form.default_days}
                onChange={(event) => handleFieldChange('default_days', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.default_days)}
              />
            </FormField>

            <FormField label="ลาไม่รับค่าจ้าง" htmlFor={`${idPrefix}-unpaid`}>
              <select
                id={`${idPrefix}-unpaid`}
                className="input-control"
                value={form.unpaid_mode}
                onChange={(event) => handleFieldChange('unpaid_mode', event.target.value)}
                disabled={saving}
              >
                <option value="none">ไม่มี (ลาได้เท่าวันที่ได้รับค่าจ้าง)</option>
                <option value="limit">กำหนดวันลาสูงสุดต่อปี</option>
                <option value="unlimited">ไม่จำกัด</option>
              </select>
            </FormField>

            {form.unpaid_mode === 'limit' && (
              <FormField
                label="วันลาสูงสุดรวมไม่รับค่าจ้าง (วัน/ปี)"
                htmlFor={`${idPrefix}-max`}
                required
                helperText="เช่น ลาคลอดรับค่าจ้าง 60 วัน ลาได้สูงสุด 120 วัน"
                error={fieldErrors.max_days}
              >
                <input
                  id={`${idPrefix}-max`}
                  type="number"
                  min="0"
                  step="1"
                  className="input-control"
                  value={form.max_days}
                  onChange={(event) => handleFieldChange('max_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.max_days)}
                />
              </FormField>
            )}

            <FormField
              label="บังคับใบรับรองแพทย์เมื่อลาตั้งแต่ (วัน)"
              htmlFor={`${idPrefix}-cert`}
              helperText="ระบุ 0 หากไม่บังคับแนบใบรับรองแพทย์"
              error={fieldErrors.cert_required_days}
            >
              <input
                id={`${idPrefix}-cert`}
                type="number"
                min="0"
                step="1"
                className="input-control"
                value={form.cert_required_days}
                onChange={(event) => handleFieldChange('cert_required_days', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.cert_required_days)}
              />
            </FormField>

            <FormField label="การลาซ้อนในทีม" htmlFor={`${idPrefix}-overlap`}>
              <select
                id={`${idPrefix}-overlap`}
                className="input-control"
                value={form.team_overlap_ok}
                onChange={(event) => handleFieldChange('team_overlap_ok', event.target.value)}
                disabled={saving}
              >
                <option value="true">อนุญาตให้ลาซ้อนในทีมได้</option>
                <option value="false">ไม่อนุญาตให้ลาซ้อนในทีม</option>
              </select>
            </FormField>

            <FormField label="สิทธิ์ระหว่างทดลองงาน" htmlFor={`${idPrefix}-probation`}>
              <select
                id={`${idPrefix}-probation`}
                className="input-control"
                value={form.probation_exempt}
                onChange={(event) => handleFieldChange('probation_exempt', event.target.value)}
                disabled={saving}
              >
                <option value="true">ใช้สิทธิ์ได้ระหว่างทดลองงาน</option>
                <option value="false">ต้องผ่านทดลองงานก่อน</option>
              </select>
            </FormField>

            <FormField label="การนับรวมวันหยุด" htmlFor={`${idPrefix}-holidays`}>
              <select
                id={`${idPrefix}-holidays`}
                className="input-control"
                value={form.counts_holidays}
                onChange={(event) => handleFieldChange('counts_holidays', event.target.value)}
                disabled={saving}
              >
                <option value="false">นับเฉพาะวันทำงาน</option>
                <option value="true">นับรวมวันหยุดประจำสัปดาห์/นักขัตฤกษ์</option>
              </select>
            </FormField>
          </div>

          <div className="settings-inline-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleCancelForm}
              disabled={saving}
            >
              ยกเลิก
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึกประเภทการลา'}
            </button>
          </div>
        </form>
      )}

      <DataTable
        columns={columns}
        rows={items}
        rowKey="id"
        loading={loading}
        emptyMessage='ยังไม่มีประเภทการลาในระบบ กรุณากดปุ่ม "+ เพิ่มประเภทการลาใหม่" เพื่อเริ่มต้น'
        mobileCardView
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="ยืนยันการลบประเภทการลา"
        description={
          deleteTarget
            ? `ท่านต้องการลบประเภทการลา "${deleteTarget.name}" ออกจากระบบใช่หรือไม่ (หากมีใบลาอ้างอิงอยู่ ระบบจะไม่อนุญาตให้ลบ)`
            : ''
        }
        variant="danger"
        confirmLabel="ยืนยันการลบ"
        cancelLabel="ยกเลิก"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
