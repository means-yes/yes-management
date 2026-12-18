import { useId, useState } from 'react'
import { createCompany, deleteCompany, updateCompany } from '../../../api/organization.js'
import { ROLES } from '../../../config/navigation.js'
import { useAuth } from '../../../contexts/authContextValue.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge,
} from '../../../components/common/index.js'
import OrgFormDialog from './OrgFormDialog.jsx'
import '../organization.css'
import '../users.css'

const EMPTY_FORM = { name: '', branch: '', phone: '', email: '', address: '' }

/**
 * แท็บ 1: บริษัทและสาขา (COMPANY — ORG-01) อิงจาก organization.html
 * รองรับการเพิ่มบริษัทใหม่ได้เองตาม feature-summary.md
 */
export default function CompaniesTab({ companies, loading, onChanged }) {
  const { t } = useLang()
  // เพิ่มและลบบริษัทได้เฉพาะ Super admin (Backend ตรวจซ้ำ) · Admin และ HR แก้ข้อมูลบริษัทตนได้
  const { role } = useAuth()
  const canAddOrDelete = role === ROLES.SA
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  // error ของการลบแสดงในหน้า · error ของฟอร์มแสดงใน pop up
  const [error, setError] = useState(null)
  const [formError, setFormError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const datalistId = useId()
  const uniqueCompanyNames = [...new Set(companies.map((c) => c.name))]
  const fieldErrors = formError?.errors || {}

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError(null)
    setFormOpen(true)
  }

  function openEdit(company) {
    setEditingId(company.id)
    setForm({
      name: company.name || '',
      branch: company.branch || '',
      phone: company.phone || '',
      email: company.email || '',
      address: company.address || '',
    })
    setFormError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      const payload = { ...form, email: form.email.trim() || null }
      const response = editingId
        ? await updateCompany(editingId, payload)
        : await createCompany(payload)
      closeForm()
      onChanged(response?.message || t('organization.companySaveSuccess'))
    } catch (err) {
      setFormError(err)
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
      onChanged(response?.message || t('organization.companyDeleteSuccess'))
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
      label: t('organization.colCompany'),
      render: (row) => <StatusBadge variant="info" label={row.name} showDot={false} />,
    },
    {
      key: 'branch',
      label: t('organization.colBranch'),
      render: (row) => <span className="user-cell__name">{row.branch}</span>,
    },
    { key: 'address', label: t('organization.colAddress') },
    { key: 'phone', label: t('organization.colPhone') },
    {
      key: 'email',
      label: t('organization.colEmail'),
      render: (row) => row.email || '-',
    },
    {
      key: 'employees_count',
      label: t('organization.colRefEmployees'),
      render: (row) => (
        <StatusBadge
          variant={row.employees_count > 0 ? 'neutral' : 'success'}
          label={t('organization.personCount', { count: row.employees_count ?? 0 })}
          showDot={false}
        />
      ),
    },
    {
      key: 'actions',
      label: t('organization.colActions'),
      render: (row) => (
        <div className="row-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => openEdit(row)}
          >
            {t('organization.editBtn')}
          </button>
          {canAddOrDelete && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={row.employees_count > 0}
              title={row.employees_count > 0 ? t('organization.cannotDeleteRef') : undefined}
              onClick={() => setDeleteTarget(row)}
            >
              {t('organization.deleteBtn')}
            </button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">{t('organization.companiesTitle')}</h2>
          <div className="mut">
            {t('organization.companiesSubtitle')}
          </div>
        </div>
        {canAddOrDelete && (
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            {t('organization.addCompanyBtn')}
          </button>
        )}
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <OrgFormDialog
        open={formOpen}
        title={editingId ? t('organization.editCompanyTitle') : t('organization.addCompanyTitle')}
        busy={saving}
        onClose={closeForm}
      >
        <form onSubmit={handleSubmit} noValidate>
          {formError && <ErrorMessage error={formError} showCode onDismiss={() => setFormError(null)} />}

          <div className="org-form-grid">
            <FormField
              label={t('organization.companyNameLabel')}
              htmlFor="cf-company-name"
              required
              helperText={t('organization.companyNameHelper')}
              error={fieldErrors.name}
            >
              <input
                id="cf-company-name"
                type="text"
                list={datalistId}
                className="input-control"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder={t('organization.companyNamePlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              <datalist id={datalistId}>
                {uniqueCompanyNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </FormField>

            <FormField label={t('organization.branchNameLabel')} htmlFor="cf-branch" required error={fieldErrors.branch}>
              <input
                id="cf-branch"
                type="text"
                className="input-control"
                value={form.branch}
                onChange={(event) => setForm((prev) => ({ ...prev, branch: event.target.value }))}
                placeholder={t('organization.branchNamePlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.branch)}
              />
            </FormField>

            <FormField
              label={t('organization.workPhoneLabel')}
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
                placeholder={t('organization.workPhonePlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.phone)}
              />
            </FormField>

            <FormField
              label={t('organization.companyEmailLabel')}
              htmlFor="cf-email"
              helperText={t('organization.companyEmailHelper')}
              error={fieldErrors.email}
            >
              <input
                id="cf-email"
                type="email"
                className="input-control"
                value={form.email}
                onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
                placeholder={t('organization.companyEmailPlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </FormField>

            <div className="org-field--full">
              <FormField
                label={t('organization.companyAddressLabel')}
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
                  placeholder={t('organization.companyAddressPlaceholder')}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.address)}
                />
              </FormField>
            </div>
          </div>

          <div className="dialog-panel__actions">
            <button type="button" className="btn btn-secondary" onClick={closeForm} disabled={saving}>
              {t('organization.cancelBtn')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t('organization.savingBtn') : t('organization.saveBranchBtn')}
            </button>
          </div>
        </form>
      </OrgFormDialog>

      <DataTable
        columns={columns}
        rows={companies}
        loading={loading}
        emptyMessage={t('organization.emptyCompanies')}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('organization.deleteCompanyTitle', { branch: deleteTarget?.branch || '' })}
        description={t('organization.deleteCompanyDesc', { name: deleteTarget?.name || '' })}
        confirmLabel={t('organization.confirmDeleteCompany')}
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
