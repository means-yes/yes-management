import { useState } from 'react'
import { createTeam, deleteTeam, updateTeam } from '../../../api/organization.js'
import { useLang } from '../../../contexts/languageContextValue.js'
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
  const { t } = useLang()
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
      onChanged(response?.message || t('organization.teamSaveSuccess'))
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
      onChanged(response?.message || t('organization.teamLeadUpdateSuccess'))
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
      onChanged(response?.message || t('organization.teamDeleteSuccess'))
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
      label: t('organization.colTeamName'),
      render: (row) => <span className="user-cell__name">{row.name}</span>,
    },
    {
      key: 'company_label',
      label: t('organization.colCompany'),
      render: (row) => <StatusBadge variant="info" label={row.company_label || '-'} showDot={false} />,
    },
    {
      key: 'lead_employee_id',
      label: t('organization.colTeamLead'),
      render: (row) => {
        const companyCandidates = leadCandidates.filter((c) => c.company_id === row.company_id)
        return (
          <select
            aria-label={t('organization.assignLeadAria', { name: row.name })}
            className="role-select"
            value={row.lead_employee_id ? String(row.lead_employee_id) : ''}
            disabled={busyTeamId === row.id}
            onChange={(event) => handleChangeLead(row, event.target.value)}
          >
            <option value="">{t('organization.noLeadOption')}</option>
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
      label: t('organization.colMembersCount'),
      render: (row) => (
        <StatusBadge
          variant={row.members_count > 0 ? 'neutral' : 'success'}
          label={t('organization.personCount', { count: row.members_count ?? 0 })}
          showDot={false}
        />
      ),
    },
    {
      key: 'actions',
      label: t('organization.colActions'),
      render: (row) => (
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={row.members_count > 0 || busyTeamId === row.id}
          title={row.members_count > 0 ? t('organization.cannotDeleteTeam') : undefined}
          onClick={() => setDeleteTarget(row)}
        >
          {t('organization.deleteBtn')}
        </button>
      ),
    },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">{t('organization.teamsTitle')}</h2>
          <div className="mut">
            {t('organization.teamsSubtitle')}
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          {t('organization.addTeamBtn')}
        </button>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {formOpen && (
        <form className="inline-form-box" onSubmit={handleSubmit} noValidate>
          <div className="inline-form-box__title">{t('organization.addTeamTitle')}</div>

          <div className="org-form-grid org-form-grid--3">
            <FormField
              label={t('organization.companyBranchLabel')}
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

            <FormField label={t('organization.teamNameLabel')} htmlFor="tf-name" required error={fieldErrors.name}>
              <input
                id="tf-name"
                type="text"
                className="input-control"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('organization.teamNamePlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>

            <FormField
              label={t('organization.teamLeadFieldLabel')}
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
                <option value="">{t('organization.noLeadOption')}</option>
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
              {t('organization.cancelBtn')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? t('organization.savingBtn') : t('organization.saveTeamBtn')}
            </button>
          </div>
        </form>
      )}

      <DataTable
        columns={columns}
        rows={teams}
        loading={loading}
        emptyMessage={t('organization.emptyTeams')}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('organization.deleteTeamTitle', { name: deleteTarget?.name || '' })}
        description={t('organization.deleteTeamDesc')}
        confirmLabel={t('organization.confirmDeleteTeam')}
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
