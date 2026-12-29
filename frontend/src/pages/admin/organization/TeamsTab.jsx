import { useEffect, useRef, useState } from 'react'
import { createTeam, deleteTeam, updateTeam } from '../../../api/organization.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import { ConfirmDialog,
  DataTable,
  EmployeeAvatar,
  ErrorMessage,
  FormField,
  StatusBadge, SelectDropdown } from '../../../components/common/index.js'
import OrgFormDialog from './OrgFormDialog.jsx'
import TabFilterBar from './TabFilterBar.jsx'
import '../organization.css'
import '../users.css'

/**
 * คนที่เลือกเป็นหัวหน้าทีมได้: เฉพาะสมาชิกที่สังกัดทีมนั้น (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan TL7)
 * คงหัวหน้าคนปัจจุบันไว้แม้ไม่ได้สังกัดทีม เพื่อให้ช่องแสดงชื่อที่บันทึกไว้
 */
function candidatesOfTeam(candidates, team) {
  return candidates.filter(
    (c) => c.company_id === team.company_id && (c.team_id === team.id || c.id === team.lead_employee_id),
  )
}

/**
 * แท็บ 3: สังกัด / ทีม และหัวหน้าทีม (TEAM — ORG-03) อิงจาก organization.html
 */
function LeadSelectDropdown({ ariaLabel, value, options, placeholder, disabled, onChange }) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState(null)
  const rootRef = useRef(null)
  const btnRef = useRef(null)

  const selectedOpt = options.find((o) => String(o.id) === String(value))
  const displayLabel = selectedOpt
    ? `${selectedOpt.employee_code} ${selectedOpt.full_name}`
    : placeholder

  const updatePosition = () => {
    const rect = btnRef.current?.getBoundingClientRect()
    if (!rect) return
    const menuMaxH = 220
    // มือถือ: พื้นที่ด้านล่างสิ้นสุดที่ขอบบนของแถบเมนูล่าง (รวมปุ่มเช็คอินที่ยื่นขึ้นมา) · จอใหญ่แถบนี้ถูกซ่อน ความสูงจึงเป็น 0
    const navTops = [...document.querySelectorAll('.mobile-bottom-nav, .mbn-fab')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.height > 0)
      .map((r) => r.top)
    const spaceBelow = Math.min(window.innerHeight, ...navTops) - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openUp = spaceBelow < menuMaxH && spaceAbove > spaceBelow
    const width = Math.max(rect.width, 220)
    const left = Math.min(rect.left, window.innerWidth - width - 12)
    setMenuStyle({
      position: 'fixed',
      left: `${Math.max(12, left)}px`,
      width: `${width}px`,
      maxHeight: `${Math.min(menuMaxH, Math.max(120, openUp ? spaceAbove : spaceBelow))}px`,
      ...(openUp
        ? { bottom: `${window.innerHeight - rect.top + 4}px` }
        : { top: `${rect.bottom + 4}px` }),
    })
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    const onScrollOrResize = () => setOpen(false)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onScrollOrResize)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [open])

  return (
    <div className="lead-dd" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className={`role-select lead-dd__btn${open ? ' lead-dd__btn--open' : ''}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!open) updatePosition()
          setOpen((v) => !v)
        }}
      >
        <span className="lead-dd__text">
          {selectedOpt && <EmployeeAvatar employeeId={selectedOpt.id} name={selectedOpt.full_name} size="sm" />}
          {displayLabel}
        </span>
        <svg className="lead-dd__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && menuStyle && (
        <div className="lead-dd__menu" role="listbox" aria-label={ariaLabel} style={menuStyle}>
          <button
            type="button"
            role="option"
            aria-selected={!value}
            className={`lead-dd__opt${!value ? ' lead-dd__opt--active' : ''}`}
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
          >
            {placeholder}
          </button>
          {options.map((cand) => {
            const isSelected = String(cand.id) === String(value)
            return (
              <button
                key={cand.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`lead-dd__opt${isSelected ? ' lead-dd__opt--active' : ''}`}
                onClick={() => {
                  onChange(String(cand.id))
                  setOpen(false)
                }}
              >
                <EmployeeAvatar employeeId={cand.id} name={cand.full_name} size="sm" />
                {cand.employee_code} {cand.full_name}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function TeamsTab({
  companies,
  teams,
  leadCandidates,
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
  const [companyId, setCompanyId] = useState(defaultCompanyId)
  const [name, setName] = useState('')
  const [leadEmployeeId, setLeadEmployeeId] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyTeamId, setBusyTeamId] = useState(null)
  const [editingId, setEditingId] = useState(null)
  // error ของการลบและเปลี่ยนหัวหน้าทีมในตารางแสดงในหน้า · error ของฟอร์มแสดงใน pop up
  const [error, setError] = useState(null)
  const [formError, setFormError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fieldErrors = formError?.errors || {}
  const activeCompanyId = companyId || defaultCompanyId
  // แก้ทีม: เฉพาะสมาชิกของทีม · เพิ่มทีมใหม่: ยังไม่มีสมาชิก จึงเลือกได้จากทั้งบริษัท
  const editingTeam = editingId ? teams.find((team) => team.id === editingId) : null
  const candidatesForForm = (editingTeam ? candidatesOfTeam(leadCandidates, editingTeam) : leadCandidates).filter(
    (c) => String(c.company_id) === String(activeCompanyId),
  )

  function openCreate() {
    setEditingId(null)
    setCompanyId(defaultCompanyId)
    setName('')
    setLeadEmployeeId('')
    setFormError(null)
    setFormOpen(true)
  }

  function openEdit(team) {
    setEditingId(team.id)
    setCompanyId(team.company_id ? String(team.company_id) : defaultCompanyId)
    setName(team.name || '')
    setLeadEmployeeId(team.lead_employee_id ? String(team.lead_employee_id) : '')
    setFormError(null)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setName('')
    setLeadEmployeeId('')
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
        lead_employee_id: leadEmployeeId ? Number(leadEmployeeId) : null,
      }
      const response = editingId
        ? await updateTeam(editingId, payload)
        : await createTeam(payload)
      closeForm()
      onChanged(response?.message || t('organization.teamSaveSuccess'))
    } catch (err) {
      setFormError(err)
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
        return (
          <LeadSelectDropdown
            ariaLabel={t('organization.assignLeadAria', { name: row.name })}
            value={row.lead_employee_id ? String(row.lead_employee_id) : ''}
            options={candidatesOfTeam(leadCandidates, row)}
            placeholder={t('organization.noLeadOption')}
            disabled={busyTeamId === row.id}
            onChange={(nextVal) => handleChangeLead(row, nextVal)}
          />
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
        <div className="row-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busyTeamId === row.id}
            onClick={() => openEdit(row)}
          >
            {t('organization.editBtn')}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={row.members_count > 0 || busyTeamId === row.id}
            title={row.members_count > 0 ? t('organization.cannotDeleteTeam') : undefined}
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
          <h2 className="h2">{t('organization.teamsTitle')}</h2>
          <div className="mut">
            {t('organization.teamsSubtitle')}
          </div>
        </div>
        <div className="org-head-actions">
          {filter && (
            <TabFilterBar
              filter={filter}
              isFiltered={isFiltered}
              onChange={onFilterChange}
              onClear={onFilterClear}
              searchPlaceholder={t('organization.searchTeams')}
              selects={[
                {
                  field: 'lead',
                  label: t('organization.colTeamLead'),
                  options: [
                    ['ALL', t('organization.filterLeadAll')],
                    ['HAS', t('organization.filterHasLead')],
                    ['NONE', t('organization.filterNoLead')],
                  ],
                },
                {
                  field: 'members',
                  label: t('organization.colMembersCount'),
                  options: [
                    ['ALL', t('organization.filterMembersAll')],
                    ['HAS', t('organization.filterHasMembers')],
                    ['NONE', t('organization.filterNoMembers')],
                  ],
                },
              ]}
            />
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            {t('organization.addTeamBtn')}
          </button>
        </div>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <OrgFormDialog
        open={formOpen}
        title={editingId ? t('organization.editTeamTitle') : t('organization.addTeamTitle')}
        busy={saving}
        onClose={closeForm}
      >
        <form onSubmit={handleSubmit} noValidate>
          {formError && <ErrorMessage error={formError} showCode onDismiss={() => setFormError(null)} />}

          <div className="org-form-grid">
            <FormField
              label={t('organization.companyBranchLabel')}
              htmlFor="tf-company"
              required
              error={fieldErrors.company_id}
            >
              <SelectDropdown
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
              </SelectDropdown>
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

            <div className="org-field--full">
              <FormField
                label={t('organization.teamLeadFieldLabel')}
                htmlFor="tf-lead"
                error={fieldErrors.lead_employee_id}
              >
                <SelectDropdown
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
                </SelectDropdown>
              </FormField>
            </div>
          </div>

          <div className="dialog-panel__actions">
            <button type="button" className="btn btn-secondary" onClick={closeForm} disabled={saving}>
              {t('organization.cancelBtn')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t('organization.savingBtn') : t('organization.saveTeamBtn')}
            </button>
          </div>
        </form>
      </OrgFormDialog>

      <DataTable
        columns={columns}
        rows={teams}
        loading={loading}
        emptyMessage={emptyMessage || t('organization.emptyTeams')}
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
