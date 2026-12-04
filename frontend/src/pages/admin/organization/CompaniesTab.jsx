import { useId, useState } from 'react'
import { createCompany, deleteCompany, updateCompany } from '../../../api/organization.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge,
} from '../../../components/common/index.js'
import '../organization.css'
import '../users.css'

const EMPTY_FORM = { name: '', branch: '', phone: '', address: '' }

/**
 * แท็บ 1: บริษัทและสาขา (COMPANY — ORG-01) อิงจาก organization.html
 * รองรับการเพิ่มบริษัทใหม่ได้เองตาม feature-summary.md
 */
export default function CompaniesTab({ companies, loading, onChanged }) {
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const datalistId = useId()
  const uniqueCompanyNames = [...new Set(companies.map((c) => c.name))]
  const fieldErrors = error?.errors || {}

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setError(null)
    setFormOpen(true)
  }

  function openEdit(company) {
    setEditingId(company.id)
    setForm({
      name: company.name || '',
      branch: company.branch || '',
      phone: company.phone || '',
      address: company.address || '',
    })
    setError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
    setError(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const response = editingId
        ? await updateCompany(editingId, form)
        : await createCompany(form)
      closeForm()
      onChanged(response?.message || 'บันทึกข้อมูลบริษัทและสาขาเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setSaving(true)
    setError(null)
    try {
      const response = await deleteCompany(deleteTarget.id)
      setDeleteTarget(null)
      onChanged(response?.message || 'ลบข้อมูลสาขาเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
      setDeleteTarget(null)
    } finally {
      setSaving(false)
    }
  }

  const columns = [
    {
      key: 'name',
      label: 'บริษัท',
      render: (row) => <StatusBadge variant="info" label={row.name} showDot={false} />,
    },
    {
      key: 'branch',
      label: 'สาขา',
      render: (row) => <span className="user-cell__name">{row.branch}</span>,
    },
    { key: 'address', label: 'ที่อยู่ (Auto-fill)' },
    { key: 'phone', label: 'เบอร์ติดต่อ' },
    {
      key: 'employees_count',
      label: 'พนักงานอ้างอิง',
      render: (row) => (
        <StatusBadge
          variant={row.employees_count > 0 ? 'neutral' : 'success'}
          label={`${row.employees_count ?? 0} คน`}
          showDot={false}
        />
      ),
    },
    {
      key: 'actions',
      label: 'จัดการ',
      render: (row) => (
        <div className="row-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => openEdit(row)}
          >
            แก้ไข
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={row.employees_count > 0}
            title={row.employees_count > 0 ? 'ไม่สามารถลบได้เนื่องจากยังมีพนักงานอ้างอิงอยู่' : undefined}
            onClick={() => setDeleteTarget(row)}
          >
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
          <h2 className="h2">ข้อมูลบริษัทและสาขา (COMPANY)</h2>
          <div className="mut">
            ข้อมูลนี้จะถูก Auto-fill ที่อยู่และเบอร์ติดต่อที่ทำงานให้ทันทีในหน้า 3 ของฟอร์มเพิ่มพนักงาน
            และ Super Admin สามารถเพิ่มบริษัทใหม่ได้เอง
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          + เพิ่มสาขา / บริษัท
        </button>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {formOpen && (
        <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
          <div className="inline-form-box__title">
            {editingId ? 'แก้ไขข้อมูลบริษัท / สาขา' : 'เพิ่มบริษัทหรือสาขาใหม่'}
          </div>

          <div className="org-form-grid org-form-grid--3">
            <FormField
              label="ชื่อบริษัท"
              htmlFor="cf-company-name"
              required
              helperText="พิมพ์ชื่อบริษัทใหม่ได้ หรือเลือกจากบริษัทที่มีอยู่แล้ว"
              error={fieldErrors.name}
            >
              <input
                id="cf-company-name"
                type="text"
                list={datalistId}
                className="input-control"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="เช่น บริษัท เยสเว็บ จำกัด"
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              <datalist id={datalistId}>
                {uniqueCompanyNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </FormField>

            <FormField label="ชื่อสาขา" htmlFor="cf-branch" required error={fieldErrors.branch}>
              <input
                id="cf-branch"
                type="text"
                className="input-control"
                value={form.branch}
                onChange={(event) => setForm((prev) => ({ ...prev, branch: event.target.value }))}
                placeholder="เช่น สำนักงานใหญ่ / สาขาอโศก"
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.branch)}
              />
            </FormField>

            <FormField
              label="เบอร์ติดต่อที่ทำงาน"
              htmlFor="cf-phone"
              required
              error={fieldErrors.phone}
            >
              <input
                id="cf-phone"
                type="text"
                className="input-control"
                value={form.phone}
                onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))}
                placeholder="เช่น 02-123-4567"
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.phone)}
              />
            </FormField>

            <div className="org-field--full">
              <FormField
                label="ที่อยู่บริษัท / สาขา (ใช้ Auto-fill)"
                htmlFor="cf-address"
                required
                error={fieldErrors.address}
              >
                <input
                  id="cf-address"
                  type="text"
                  className="input-control"
                  value={form.address}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, address: event.target.value }))
                  }
                  placeholder="ระบุที่อยู่เต็มของสำนักงาน..."
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.address)}
                />
              </FormField>
            </div>
          </div>

          <div className="org-form-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={closeForm}
              disabled={saving}
            >
              ยกเลิก
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูลสาขา'}
            </button>
          </div>
        </form>
      )}

      <DataTable
        columns={columns}
        rows={companies}
        loading={loading}
        emptyMessage="ยังไม่มีข้อมูลบริษัทและสาขาในระบบ"
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`ยืนยันการลบสาขา "${deleteTarget?.branch}"`}
        description={`ต้องการลบข้อมูลสาขาของ ${deleteTarget?.name} ออกจากระบบใช่หรือไม่`}
        confirmLabel="ยืนยันลบสาขา"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
