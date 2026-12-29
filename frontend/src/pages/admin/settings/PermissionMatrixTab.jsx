import { useCallback, useEffect, useState } from 'react'
import { getApprovalFlows, normalizeSettingsError, resetApprovalFlows, updateApprovalFlows } from '../../../api/settings.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import { ConfirmDialog, ErrorMessage, LoadingState, SelectDropdown, StatusBadge } from '../../../components/common/index.js'

const ROLE_COLUMNS = [
  { code: 'SA', labelKey: 'settings.permColSA' },
  { code: 'ADMIN', labelKey: 'settings.permColAdmin' },
  { code: 'HR', labelKey: 'settings.permColHR' },
  { code: 'LEAD', labelKey: 'settings.permColLead' },
  { code: 'EMP', labelKey: 'settings.permColEmp' },
  { code: 'INTERN', labelKey: 'settings.permColIntern' },
]

const GROUP_TABS = [
  { id: 'access', labelKey: 'settings.permTabAccess' },
  { id: 'approval', labelKey: 'settings.permTabApproval' },
]

// ลำดับและจำนวนขั้นต้องตรงกับ ApprovalFlow::APPROVERS และ MAX_STEPS ใน Backend (ADR-0009)
const APPROVERS = ['LEAD', 'HR', 'ADMIN', 'SA']
const STEP_NUMBERS = [1, 2, 3]

const FLOW_ROWS = [
  { type: 'leave', key: 'permRowApproveLeave' },
  { type: 'intern_leave', key: 'permRowApproveIntern' },
  { type: 'time_correction', key: 'permRowApproveTime' },
  { type: 'early_leave', key: 'permRowApproveEarly' },
  { type: 'asset', key: 'permRowApproveAsset' },
  { type: 'resignation', key: 'permRowApproveResign' },
]

/** [[LEAD],[HR,ADMIN]] → { LEAD: 1, HR: 2, ADMIN: 2 } · ไม่มีในรายการ = ไม่มีสิทธิ์ */
const toLevels = (steps) =>
  Object.fromEntries(steps.flatMap((approvers, index) => approvers.map((approver) => [approver, index + 1])))

/** กลับเป็นลำดับขั้น · null = ไม่มีผู้อนุมัติ หรือข้ามเลขขั้น */
function toSteps(levels) {
  const last = Math.max(0, ...Object.values(levels))
  const steps = STEP_NUMBERS.slice(0, last).map((step) => APPROVERS.filter((approver) => levels[approver] === step))
  return steps.length > 0 && steps.every((approvers) => approvers.length > 0) ? steps : null
}

function buildFixedRows(t) {
  const badge = (variant, key) => ({ variant, label: t(`settings.${key}`) })
  const allowed = badge('success', 'permLabelAllowed')
  const denied = badge('neutral', 'permLabelDenied')
  const all = badge('success', 'permLabelBothCompanies')
  const own = badge('info', 'permLabelOwnCompany')
  const self = badge('neutral', 'permLabelSelf')
  const row = (id, key, cells) => ({ id, module: t(`settings.${key}Module`), desc: t(`settings.${key}Desc`), cells })

  return [
    row('scope', 'permRowScope', { SA: all, ADMIN: own, HR: own, LEAD: badge('info', 'permLabelSelfAndTeam'), EMP: self, INTERN: self }),
    row('self_service', 'permRowSelf', { SA: allowed, ADMIN: allowed, HR: allowed, LEAD: allowed, EMP: allowed, INTERN: allowed }),
    row('dashboard_team', 'permRowDash', { SA: all, ADMIN: own, HR: own, LEAD: badge('info', 'permLabelOwnTeamOnly'), EMP: denied, INTERN: denied }),
    row('hr_ops', 'permRowHrOps', { SA: allowed, ADMIN: allowed, HR: allowed, LEAD: denied, EMP: denied, INTERN: denied }),
    row('accounts_roles', 'permRowAccounts', {
      SA: badge('success', 'permLabelAllRoles'),
      ADMIN: badge('info', 'permLabelEmpLead'),
      HR: badge('info', 'permLabelEmpLead'),
      LEAD: denied,
      EMP: denied,
      INTERN: denied,
    }),
    row('org_settings_audit', 'permRowOrg', { SA: allowed, ADMIN: denied, HR: denied, LEAD: denied, EMP: denied, INTERN: denied }),
  ]
}

/**
 * สิทธิ์ตาม Role และลำดับอนุมัติ · แบ่ง 2 แท็บ: สิทธิ์ตาม Role (ดูอย่างเดียว) และลำดับขั้นอนุมัติ
 * แท็บลำดับขั้นอนุมัติกำหนดผู้อนุมัติและลำดับขั้นได้ (ผู้ใช้สั่ง 25 ธ.ค. 2569 · ADR-0009) และคืนค่าเริ่มต้นได้ (28 ธ.ค. 2569)
 * ใช้ชุดเดียวกันทุกบริษัท และมีผลกับคำขอที่รออยู่ทันที · Backend ตรวจความถูกต้องซ้ำ
 */
export default function PermissionMatrixTab({ onSuccess }) {
  const { t } = useLang()
  const [group, setGroup] = useState('access') // access | approval
  const [saved, setSaved] = useState(null) // { type: { role: ขั้น } }
  const [draft, setDraft] = useState(null)
  const [rowErrors, setRowErrors] = useState({})
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)

  const applyFlows = useCallback((flows) => {
    const levels = Object.fromEntries(FLOW_ROWS.map(({ type }) => [type, toLevels(flows[type] ?? [])]))
    setSaved(levels)
    setDraft(levels)
    setRowErrors({})
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await getApprovalFlows()
      applyFlows(res.data)
      setError(null)
    } catch (err) {
      setError(normalizeSettingsError(err))
    }
  }, [applyFlows])

  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  const changedTypes = draft
    ? FLOW_ROWS.map((row) => row.type).filter((type) => APPROVERS.some((a) => (draft[type][a] ?? 0) !== (saved[type][a] ?? 0)))
    : []

  function changeLevel(type, approver, value) {
    setDraft((prev) => ({ ...prev, [type]: { ...prev[type], [approver]: Number(value) } }))
    setRowErrors((prev) => ({ ...prev, [type]: undefined }))
    onSuccess?.('')
  }

  async function handleSave() {
    const flows = {}
    const errors = {}
    for (const type of changedTypes) {
      const steps = toSteps(draft[type])
      if (steps) {
        flows[type] = steps
      } else {
        errors[type] = Object.values(draft[type]).some((step) => step > 0) ? t('settings.permErrorStepGap') : t('settings.permErrorNoApprover')
      }
    }
    setRowErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSaving(true)
    setError(null)
    try {
      const res = await updateApprovalFlows(flows)
      applyFlows(res.data)
      onSuccess?.(t('settings.permSaveSuccess'))
    } catch (err) {
      setError(normalizeSettingsError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleReset() {
    setSaving(true)
    setError(null)
    onSuccess?.('')
    try {
      const res = await resetApprovalFlows()
      applyFlows(res.data)
      onSuccess?.(t('settings.permSaveSuccess'))
    } catch (err) {
      setError(normalizeSettingsError(err))
    } finally {
      setSaving(false)
      setResetOpen(false)
    }
  }

  const showApproval = group === 'approval'
  const renderFixedRow = (row) => (
    <tr key={row.id}>
      <td>
        <div className="perm-module-name">{row.module}</div>
        <div className="perm-module-desc">{row.desc}</div>
      </td>
      {ROLE_COLUMNS.map(({ code }) => (
        <td key={code}>
          <StatusBadge variant={row.cells[code].variant} label={row.cells[code].label} />
        </td>
      ))}
    </tr>
  )

  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">{t('settings.permTitle')}</h2>
          <p className="settings-section-sub">
            {t('settings.permSubtitle')}
          </p>
        </div>
        {showApproval && (
          <div className="settings-section-actions">
            <button type="button" className="btn btn-secondary" disabled={saving || !draft} onClick={() => setResetOpen(true)}>
              {t('settings.permResetBtn')}
            </button>
            <button type="button" className="btn btn-primary" disabled={saving || changedTypes.length === 0} onClick={handleSave}>
              {saving ? t('settings.permSaving') : t('settings.permSaveBtn')}
            </button>
          </div>
        )}
      </div>

      <div className="settings-tabs-bar" role="tablist" aria-label={t('settings.permTableAria')}>
        {GROUP_TABS.map(({ id, labelKey }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={group === id}
            className={`settings-tab-btn ${group === id ? 'settings-tab-btn--active' : ''}`}
            onClick={() => setGroup(id)}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {showApproval && error && <ErrorMessage error={error} onRetry={draft ? undefined : load} showCode />}

      {showApproval && !draft && !error && <LoadingState compact />}

      {(!showApproval || draft) && (
        <div className="perm-table-scroll">
          <table className="perm-table" aria-label={t('settings.permTableAria')}>
            <thead>
              <tr>
                <th scope="col">{t('settings.permColModule')}</th>
                {ROLE_COLUMNS.map(({ code, labelKey }) => (
                  <th key={code} scope="col">
                    {t(labelKey)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!showApproval && buildFixedRows(t).map(renderFixedRow)}
              {showApproval && FLOW_ROWS.map(({ type, key }) => (
                <tr key={type}>
                  <td>
                    <div className="perm-module-name">{t(`settings.${key}Module`)}</div>
                    <div className="perm-module-desc">{t(`settings.${key}Desc`)}</div>
                    {rowErrors[type] && (
                      <div className="perm-row-error" role="alert">
                        {rowErrors[type]}
                      </div>
                    )}
                  </td>
                  {ROLE_COLUMNS.map(({ code, labelKey }) => (
                    <td key={code}>
                      {APPROVERS.includes(code) ? (
                        <SelectDropdown
                          className="input-control perm-step-select"
                          aria-label={`${t(`settings.${key}Module`)} · ${t(labelKey)}`}
                          aria-invalid={Boolean(rowErrors[type])}
                          value={String(draft[type][code] ?? 0)}
                          disabled={saving}
                          onChange={(e) => changeLevel(type, code, e.target.value)}
                        >
                          <option value="0">{t('settings.permLabelDenied')}</option>
                          {STEP_NUMBERS.map((step) => (
                            <option key={step} value={String(step)}>
                              {t('settings.permLabelStep', { step })}
                            </option>
                          ))}
                        </SelectDropdown>
                      ) : (
                        <StatusBadge variant="neutral" label={t('settings.permLabelDenied')} />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={resetOpen}
        title={t('settings.permResetTitle')}
        description={t('settings.permResetDesc')}
        confirmLabel={t('settings.permResetBtn')}
        loading={saving}
        onConfirm={handleReset}
        onCancel={() => setResetOpen(false)}
      />
    </div>
  )
}
