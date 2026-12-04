import { useState } from 'react'
import { createTeam, deleteTeam, updateTeam } from '../../../api/organization.js'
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
 * แท็บ 3: สังกัด / ทีม และหัวหน้าทีม (TEAM — ORG-03) อิงจาก organization.html
 */
export default function TeamsTab({ companies, teams, leadCandidates, loading, onChanged }) {
  const defaultCompanyId = companies[0]?.id ? String(companies[0].id) : ''
  const [formOpen, setFormOpen] = useState(false)
  const [companyId, setCompanyId] = useState(defaultCompanyId)
  const [name, setName] = useState('')
  const [leadEmployeeId, setLeadEmployeeId] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyTeamId, setBusyTeamId] = useState(null)
  const [error, setError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fieldErrors = error?.errors || {}
  const activeCompanyId = companyId || defaultCompanyId
  const candidatesForForm = leadCandidates.filter(
    (c) => String(c.company_id) === String(activeCompanyId),
  )

  function openCreate() {
    setCompanyId(defaultCompanyId)
    setName('')
    setLeadEmployeeId('')
    setError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setName('')
    setLeadEmployeeId('')
    setError(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const response = await createTeam({
        company_id: activeCompanyId ? Number(activeCompanyId) : null,
        name,
        lead_employee_id: leadEmployeeId ? Number(leadEmployeeId) : null,
      })
      closeForm()
      onChanged(response?.message || 'เพิ่มทีมใหม่เรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  async function handleChangeLead(team, nextLeadId) {
    setError(null)
    setBusyTeamId(team.id)
    try {
      const response = await updateTeam(team.id, {
        lead_employee_id: nextLeadId ? Number(nextLeadId) : null,
      })
      onChanged(response?.message || 'อัปเดตหัวหน้าทีมเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setBusyTeamId(null)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setSaving(true)
    setError(null)
    try {
      const response = await deleteTeam(deleteTarget.id)
      setDeleteTarget(null)
      onChanged(response?.message || 'ลบทีมเรียบร้อยแล้ว')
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
      label: 'ชื่อทีม',
      render: (row) => <span className="user-cell__name">{row.name}</span>,
    },
    {
      key: 'company_label',
      label: 'บริษัท',
      render: (row) => <StatusBadge variant="info" label={row.company_label || '-'} showDot={false} />,
    },
    {
      key: 'lead_employee_id',
      label: 'หัวหน้าทีม (Team Lead · บริษัทเดียวกัน)',
      render: (row) => {
        const companyCandidates = leadCandidates.filter((c) => c.company_id === row.company_id)
        return (
          <select
            aria-label={`กำหนดหัวหน้าทีมของ ${row.name}`}
            className="role-select"
            value={row.lead_employee_id ? String(row.lead_employee_id) : ''}
            disabled={busyTeamId === row.id}
            onChange={(event) => handleChangeLead(row, event.target.value)}
          >
            <option value="">— ยังไม่กำหนด Lead —</option>
            {companyCandidates.map((cand) => (
              <option key={cand.id} value={String(cand.id)}>
                {cand.employee_code} {cand.full_name}
              </option>
            ))}
          </select>
        )
      },
    },
    {
      key: 'members_count',
      label: 'จำนวนสมาชิก',
      render: (row) => (
        <StatusBadge
          variant={row.members_count > 0 ? 'neutral' : 'success'}
          label={`${row.members_count ?? 0} คน`}
          showDot={false}
        />
      ),
    },
    {
      key: 'actions',
      label: 'จัดการ',
      render: (row) => (
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={row.members_count > 0 || busyTeamId === row.id}
          title={row.members_count > 0 ? 'ไม่สามารถลบทีมที่ยังมีสมาชิกสังกัดอยู่ได้' : undefined}
          onClick={() => setDeleteTarget(row)}
        >
          ลบ
        </button>
      ),
    },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">สังกัด / ทีม และหัวหน้าทีม (TEAM)</h2>
          <div className="mut">
            ใช้สำหรับตรวจกันการลาซ้อนในทีม (LEV-02) และกำหนดขอบเขตการมองเห็นของ Role Lead
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          + เพิ่มทีมใหม่
        </button>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {formOpen && (
        <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
          <div className="inline-form-box__title">เพิ่มทีมใหม่</div>

          <div className="org-form-grid org-form-grid--3">
            <FormField
              label="บริษัท / สาขา"
              htmlFor="tf-company"
              required
              error={fieldErrors.company_id}
            >
              <select
                id="tf-company"
                className="input-control"
                value={activeCompanyId}
                onChange={(event) => {
                  setCompanyId(event.target.value)
                  setLeadEmployeeId('')
                }}
                disabled={saving}
              >
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} — {c.branch}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="ชื่อทีม" htmlFor="tf-name" required error={fieldErrors.name}>
              <input
                id="tf-name"
                type="text"
                className="input-control"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="เช่น ทีม QA & Support"
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>

            <FormField
              label="หัวหน้าทีม (lead_employee_id · เว้นว่างได้)"
              htmlFor="tf-lead"
              error={fieldErrors.lead_employee_id}
            >
              <select
                id="tf-lead"
                className="input-control"
                value={leadEmployeeId}
                onChange={(event) => setLeadEmployeeId(event.target.value)}
                disabled={saving}
              >
                <option value="">— ยังไม่กำหนด Lead —</option>
                {candidatesForForm.map((cand) => (
                  <option key={cand.id} value={String(cand.id)}>
                    {cand.employee_code} {cand.full_name}
                  </option>
                ))}
              </select>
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
              {saving ? 'กำลังบันทึก...' : 'บันทึกทีม'}
            </button>
          </div>
        </form>
      )}

      <DataTable
        columns={columns}
        rows={teams}
        loading={loading}
        emptyMessage="ยังไม่มีข้อมูลทีมในระบบ"
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`ยืนยันการลบทีม "${deleteTarget?.name}"`}
        description="ต้องการลบทีมนี้ออกจากระบบใช่หรือไม่"
        confirmLabel="ยืนยันลบทีม"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
