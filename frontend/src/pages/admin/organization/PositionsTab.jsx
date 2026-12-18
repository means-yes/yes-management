import { useState } from 'react'
import { createPosition, deletePosition, updatePosition } from '../../../api/organization.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import { ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge, SelectDropdown } from '../../../components/common/index.js'
import OrgFormDialog from './OrgFormDialog.jsx'
import TabFilterBar from './TabFilterBar.jsx'
import '../organization.css'
import '../users.css'

/**
 * แท็บ 4: ตำแหน่งงาน (POSITION — ORG-02) อิงจาก organization.html
 */
export default function PositionsTab({
  companies,
  positions,
  loading,
  onChanged,
  emptyMessage,
  filter,
  isFiltered,
  onFilterChange,
  onFilterClear,
}) {
  const { t } = useLang()
  const defaultCompanyId = companies[0]?.id ? String(companies[0].id) : ''
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [companyId, setCompanyId] = useState(defaultCompanyId)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  // error ของการลบแสดงในหน้า · error ของฟอร์มแสดงใน pop up
  const [error, setError] = useState(null)
  const [formError, setFormError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fieldErrors = formError?.errors || {}
  const activeCompanyId = companyId || defaultCompanyId

  function openCreate() {
    setEditingId(null)
    setCompanyId(defaultCompanyId)
    setName('')
    setFormError(null)
    setFormOpen(true)
  }

  function openEdit(pos) {
    setEditingId(pos.id)
    setCompanyId(String(pos.company_id))
    setName(pos.name || '')
    setFormError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setName('')
    setFormError(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      const payload = {
        company_id: activeCompanyId ? Number(activeCompanyId) : null,
        name,
      }
      const response = editingId
        ? await updatePosition(editingId, payload)
        : await createPosition(payload)
      closeForm()
      onChanged(response?.message || t('organization.positionSaveSuccess'))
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
      const response = await deletePosition(deleteTarget.id)
      setDeleteTarget(null)
      onChanged(response?.message || t('organization.positionDeleteSuccess'))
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
      label: t('organization.colPositionName'),
      render: (row) => <span className="user-cell__name">{row.name}</span>,
    },
    {
      key: 'company_label',
      label: t('organization.colCompany'),
      render: (row) => <StatusBadge variant="info" label={row.company_label || '-'} showDot={false} />,
    },
    {
      key: 'employees_count',
      label: t('organization.colUsedEmployees'),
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
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>
            {t('organization.editBtn')}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={row.employees_count > 0}
            title={row.employees_count > 0 ? t('organization.cannotDeletePosition') : undefined}
            onClick={() => setDeleteTarget(row)}
          >
            {t('organization.deleteBtn')}
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">{t('organization.positionsTitle')}</h2>
          <div className="mut">
            {t('organization.positionsSubtitle')}
          </div>
        </div>
        <div className="org-head-actions">
          {filter && (
            <TabFilterBar
              filter={filter}
              isFiltered={isFiltered}
              onChange={onFilterChange}
              onClear={onFilterClear}
              searchPlaceholder={t('organization.searchPositions')}
              selects={[
                {
                  field: 'usage',
                  label: t('organization.colUsedEmployees'),
                  options: [
                    ['ALL', t('organization.filterUsageAll')],
                    ['HAS', t('organization.filterInUse')],
                    ['NONE', t('organization.filterUnused')],
                  ],
                },
              ]}
            />
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            {t('organization.addPositionBtn')}
          </button>
        </div>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <OrgFormDialog
        open={formOpen}
        title={editingId ? t('organization.editPositionTitle') : t('organization.addPositionTitle')}
        busy={saving}
        onClose={closeForm}
      >
        <form onSubmit={handleSubmit} noValidate>
          {formError && <ErrorMessage error={formError} showCode onDismiss={() => setFormError(null)} />}

          <div className="org-form-grid">
            <FormField
              label={t('organization.companyBranchLabel')}
              htmlFor="pf-company"
              required
              error={fieldErrors.company_id}
            >
              <SelectDropdown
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
              </SelectDropdown>
            </FormField>

            <FormField label={t('organization.colPositionName')} htmlFor="pf-name" required error={fieldErrors.name}>
              <input
                id="pf-name"
                type="text"
                className="input-control"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('organization.positionNamePlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>
          </div>

          <div className="dialog-panel__actions">
            <button type="button" className="btn btn-secondary" onClick={closeForm} disabled={saving}>
              {t('organization.cancelBtn')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t('organization.savingBtn') : t('organization.savePositionBtn')}
            </button>
          </div>
        </form>
      </OrgFormDialog>

      <DataTable
        columns={columns}
        rows={positions}
        loading={loading}
        emptyMessage={emptyMessage || t('organization.emptyPositions')}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('organization.deletePositionTitle', { name: deleteTarget?.name || '' })}
        description={t('organization.deletePositionDesc')}
        confirmLabel={t('organization.confirmDeletePosition')}
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
