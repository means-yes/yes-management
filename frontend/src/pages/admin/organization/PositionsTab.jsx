import { useState } from 'react'
import { createPosition, deletePosition, updatePosition } from '../../../api/organization.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge,
} from '../../../components/common/index.js'
import '../organization.css'
import '../users.css'

/**
 * แท็บ 4: ตำแหน่งงาน (POSITION — ORG-02) อิงจาก organization.html
 */
export default function PositionsTab({ companies, positions, loading, onChanged }) {
  const defaultCompanyId = companies[0]?.id ? String(companies[0].id) : ''
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [companyId, setCompanyId] = useState(defaultCompanyId)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fieldErrors = error?.errors || {}
  const activeCompanyId = companyId || defaultCompanyId

  function openCreate() {
    setEditingId(null)
    setCompanyId(defaultCompanyId)
    setName('')
    setError(null)
    setFormOpen(true)
  }

  function openEdit(pos) {
    setEditingId(pos.id)
    setCompanyId(String(pos.company_id))
    setName(pos.name || '')
    setError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setName('')
    setError(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload = {
        company_id: activeCompanyId ? Number(activeCompanyId) : null,
        name,
      }
      const response = editingId
        ? await updatePosition(editingId, payload)
        : await createPosition(payload)
      closeForm()
      onChanged(response?.message || 'บันทึกตำแหน่งงานเรียบร้อยแล้ว')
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
      const response = await deletePosition(deleteTarget.id)
      setDeleteTarget(null)
      onChanged(response?.message || 'ลบตำแหน่งงานเรียบร้อยแล้ว')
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
      label: 'ชื่อตำแหน่งงาน',
      render: (row) => <span className="user-cell__name">{row.name}</span>,
    },
    {
      key: 'company_label',
      label: 'บริษัท',
      render: (row) => <StatusBadge variant="info" label={row.company_label || '-'} showDot={false} />,
    },
    {
      key: 'employees_count',
      label: 'พนักงานที่ใช้อยู่',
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
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>
            แก้ไข
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={row.employees_count > 0}
            title={row.employees_count > 0 ? 'ห้ามลบหากยังมีพนักงานอ้างอิงอยู่' : undefined}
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
          <h2 className="h2">ตำแหน่งงาน (POSITION)</h2>
          <div className="mut">
            แยกตามบริษัท ป้องกันชื่อตำแหน่งซ้ำในบริษัทเดียวกัน และห้ามลบหากยังมีพนักงานอ้างอิงอยู่
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          + เพิ่มตำแหน่งงาน
        </button>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {formOpen && (
        <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
          <div className="inline-form-box__title">
            {editingId ? 'แก้ไขตำแหน่งงาน' : 'เพิ่มตำแหน่งงานใหม่'}
          </div>

          <div className="org-form-grid">
            <FormField
              label="บริษัท / สาขา"
              htmlFor="pf-company"
              required
              error={fieldErrors.company_id}
            >
              <select
                id="pf-company"
                className="input-control"
                value={activeCompanyId}
                onChange={(event) => setCompanyId(event.target.value)}
                disabled={saving}
              >
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} — {c.branch}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="ชื่อตำแหน่งงาน" htmlFor="pf-name" required error={fieldErrors.name}>
              <input
                id="pf-name"
                type="text"
                className="input-control"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="เช่น Senior Frontend Developer"
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>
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
              {saving ? 'กำลังบันทึก...' : 'บันทึกตำแหน่งงาน'}
            </button>
          </div>
        </form>
      )}

      <DataTable
        columns={columns}
        rows={positions}
        loading={loading}
        emptyMessage="ยังไม่มีข้อมูลตำแหน่งงานในระบบ"
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`ยืนยันการลบตำแหน่งงาน "${deleteTarget?.name}"`}
        description="ต้องการลบตำแหน่งงานนี้ออกจากระบบใช่หรือไม่"
        confirmLabel="ยืนยันลบตำแหน่งงาน"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
