import { useEffect, useId, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import {
  listRoles,
  listUsers,
  resendVerificationEmail,
  updateUserRole,
  updateUserStatus,
} from '../../api/auth.js'
import { listCompanies } from '../../api/organization.js'
import { ConfirmDialog,
  DataTable,
  EmployeeAvatar,
  InternTag,
  ErrorMessage,
  FormField,
  StatusBadge,
  Toast, SelectDropdown } from '../../components/common/index.js'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import './users.css'

const GENERAL_ROLE_OPTIONS = [ROLES.INTERN, ROLES.EMP, ROLES.LEAD]
const ALL_ROLE_OPTIONS = [ROLES.SA, ROLES.ADMIN, ROLES.HR, ROLES.LEAD, ROLES.EMP, ROLES.INTERN]

// ลำดับ role จากสูงไปต่ำ ใช้เรียงรายชื่อในหน้าต่างกำหนด Role ระดับสูง (ตรงกับลำดับของตารางที่ Backend เรียงให้)
const ROLE_RANK = { SA: 1, ADMIN: 2, HR: 3, LEAD: 4, EMP: 5, INTERN: 6 }

/** ข้อความค้นหา: ชื่อทั้งไทยและอังกฤษ ชื่อเล่น รหัสพนักงาน อีเมล และบริษัท ไม่สนตัวพิมพ์เล็กใหญ่ (test-plan NS2) */
function matchesAccount(account, query) {
  if (!query) return true
  const names = Array.isArray(account.search_names) ? account.search_names : []
  const haystack = [account.full_name, ...names, account.employee_code, account.email, account.company_name]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

function PrivilegedRoleModal({ users, loadingUsers, initialUserId, onClose, onSaved }) {
  const { t } = useLang()
  const titleId = useId()
  const userSearchId = useId()
  const roleSelectId = useId()
  const scopeId = useId()
  const reasonId = useId()
  const guardId = useId()
  useBodyScrollLock(true)

  const activeUsers = users
    .filter((u) => u.is_active)
    .sort(
      (a, b) =>
        (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) ||
        String(a.full_name || a.email).localeCompare(String(b.full_name || b.email), 'th'),
    )
  // ไม่เลือกบัญชีให้ล่วงหน้า (เดิมเลือกคนแรกของรายการ เสี่ยงกำหนดสิทธิ์ผิดคน) ยกเว้นเปิดจากปุ่มของแถวนั้น
  const [selectedUserId, setSelectedUserId] = useState(initialUserId ? String(initialUserId) : '')
  const selectedAccount = activeUsers.find((u) => String(u.id) === selectedUserId) ?? null
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [companyFilter, setCompanyFilter] = useState('')
  const companyOptions = [...new Set(activeUsers.map((u) => u.company_name).filter(Boolean))].sort()
  const results = activeUsers.filter(
    (u) =>
      (!roleFilter || u.role === roleFilter) &&
      (!companyFilter || u.company_name === companyFilter) &&
      matchesAccount(u, query.trim()),
  )

  // เปิดจากปุ่มของแถวที่เป็น SA / Admin / HR อยู่แล้ว เริ่มที่ role เดิม นอกนั้นเริ่มที่ Admin
  const [selectedRole, setSelectedRole] = useState(() =>
    selectedAccount && [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(selectedAccount.role)
      ? selectedAccount.role
      : ROLES.ADMIN,
  )
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    if (!selectedUserId || !confirmed) return
    setError(null)
    setSubmitting(true)
    try {
      // ไม่ส่งขอบเขตบริษัท: Backend ใช้บริษัทที่บัญชีสังกัดเป็นขอบเขตของ Admin / HR และ Super admin ดูแลทุกบริษัท (ADR-0006)
      const response = await updateUserRole(Number(selectedUserId), {
        role_code: selectedRole,
        reason: reason.trim(),
      })
      onSaved(response?.message || t('users.privModal.savedFallback'))
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  const fieldErrors = error?.errors || {}

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose()
      }}
    >
      <div className="priv-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="priv-modal-top">
          <div>
            <span className="b-priv">AUTH-06 · PRIVILEGED ACCESS</span>
            <h2 id={titleId} className="priv-modal-top__title">
              {t('users.privModal.title')}
            </h2>
            <div className="priv-modal-top__sub">
              {t('users.privModal.sub')}
            </div>
          </div>
          <button
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        <form className="priv-modal-body" onSubmit={handleSubmit} noValidate>
          {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

          <FormField label={t('users.privModal.selectUser')} htmlFor={userSearchId} required>
            <div className="priv-picker">
              <div className="priv-picker__toolbar">
                <input
                  id={userSearchId}
                  type="search"
                  className="input-control"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('users.privModal.searchPlaceholder')}
                  autoComplete="off"
                  disabled={submitting}
                />
                {companyOptions.length > 1 && (
                  <SelectDropdown
                    className="input-control priv-picker__company"
                    value={companyFilter}
                    onChange={(event) => setCompanyFilter(event.target.value)}
                    disabled={submitting}
                    aria-label={t('users.privModal.filterCompanyAll')}
                  >
                    <option value="">{t('users.privModal.filterCompanyAll')}</option>
                    {companyOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </SelectDropdown>
                )}
              </div>
              <div className="priv-picker__chips" role="group" aria-label={t('users.privModal.filterRoleAria')}>
                {['', ...ALL_ROLE_OPTIONS].map((code) => (
                  <button
                    key={code || 'all'}
                    type="button"
                    className={`priv-chip ${roleFilter === code ? 'priv-chip--active' : ''}`}
                    aria-pressed={roleFilter === code}
                    onClick={() => setRoleFilter(code)}
                    disabled={submitting}
                  >
                    {code ? ROLE_LABELS[code] : t('users.privModal.filterRoleAll')}
                  </button>
                ))}
              </div>
              <div className="priv-picker__count" aria-live="polite">
                {loadingUsers
                  ? t('users.privModal.loadingUsers')
                  : t('users.privModal.resultCount', { count: results.length })}
              </div>
              <ul className="priv-picker__list" role="listbox" aria-label={t('users.privModal.selectUser')}>
                {!loadingUsers && results.length === 0 && (
                  <li className="priv-picker__empty">{t('users.privModal.noResult')}</li>
                )}
                {results.map((account) => {
                  const selected = String(account.id) === selectedUserId
                  return (
                    <li key={account.id} role="option" aria-selected={selected}>
                      <button
                        type="button"
                        className={`priv-option ${selected ? 'priv-option--selected' : ''}`}
                        onClick={() => setSelectedUserId(String(account.id))}
                        disabled={submitting}
                      >
                        <span className="priv-option__main">
                          <span className="priv-option__name">
                            <EmployeeAvatar code={account.employee_code} name={account.full_name || account.email} size="sm" />
                            {account.full_name || account.email}
                            <InternTag code={account.employee_code} />
                          </span>
                          <span className="priv-option__meta">
                            {[account.employee_code, account.email, account.company_name || t('users.privModal.noCompany')]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        <span className="priv-option__role">{ROLE_LABELS[account.role] || account.role}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              <div className={`priv-picker__selected ${selectedAccount ? '' : 'priv-picker__selected--empty'}`}>
                {selectedAccount ? (
                  <>
                    <span className="priv-picker__selected-label">{t('users.privModal.selectedLabel')}</span>
                    <strong>
                      <EmployeeAvatar code={selectedAccount.employee_code} name={selectedAccount.full_name || selectedAccount.email} size="sm" />
                      {selectedAccount.full_name || selectedAccount.email}
                      <InternTag code={selectedAccount.employee_code} />
                    </strong>
                    <span>
                      {selectedAccount.employee_code} · {ROLE_LABELS[selectedAccount.role] || selectedAccount.role}
                    </span>
                  </>
                ) : (
                  t('users.privModal.noneSelected')
                )}
              </div>
            </div>
          </FormField>

          <div className="pw-form-grid">
            <FormField label={t('users.privModal.selectRole')} htmlFor={roleSelectId} required>
              <SelectDropdown
                id={roleSelectId}
                className="input-control"
                value={selectedRole}
                onChange={(event) => setSelectedRole(event.target.value)}
                disabled={submitting}
              >
                {ALL_ROLE_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_LABELS[code]}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            {/* ขอบเขตบริษัทเป็นผลจาก role กับบริษัทที่บัญชีสังกัด ไม่ใช่ค่าที่เลือกเอง จึงแสดงแบบอ่านอย่างเดียว */}
            <FormField label={t('users.privModal.selectScope')} htmlFor={scopeId}>
              <div id={scopeId} className="priv-scope" aria-live="polite">
                {!selectedAccount ? (
                  <span className="priv-scope__hint">{t('users.privModal.scopePickUser')}</span>
                ) : (
                  <>
                    <strong className="priv-scope__value">
                      {selectedRole === ROLES.SA
                        ? t('users.privModal.scopeAllCompanies')
                        : selectedAccount.company_name || t('users.privModal.noCompany')}
                    </strong>
                    <span className="priv-scope__hint">
                      {selectedRole === ROLES.SA
                        ? t('users.privModal.scopeSaHint')
                        : selectedRole === ROLES.LEAD
                          ? t('users.privModal.scopeLeadHint')
                          : selectedRole === ROLES.EMP
                            ? t('users.privModal.scopeEmpHint')
                            : t('users.privModal.scopeCompanyHint')}
                    </span>
                  </>
                )}
              </div>
            </FormField>
          </div>

          <FormField
            label={t('users.privModal.reasonLabel')}
            htmlFor={reasonId}
            required
            error={fieldErrors.reason}
          >
            <textarea
              id={reasonId}
              className="input-control"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t('users.privModal.reasonPlaceholder')}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.reason)}
            />
          </FormField>

          <div className="warn-note">
            <strong>{t('users.privModal.warnTitle')}</strong> {t('users.privModal.warnBody')}
          </div>

          <label className="chk-wrap" htmlFor={guardId}>
            <input
              id={guardId}
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={submitting}
            />
            <span>{t('users.privModal.confirmCheck')}</span>
          </label>

          <div className="modal-foot">
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={submitting || !selectedUserId || !confirmed || !reason.trim()}
            >
              {submitting ? t('users.privModal.savingBtn') : t('users.privModal.submitBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function UsersPage() {
  const { user: currentUser, role: currentRole } = useAuth()
  const { t, lang } = useLang()
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions
  const updateNavBadge = outletContext?.updateNavBadge
  const isSuperAdmin = currentRole === ROLES.SA

  const [users, setUsers] = useState([])
  const [allActiveUsers, setAllActiveUsers] = useState([])
  const [loadingAllUsers, setLoadingAllUsers] = useState(false)
  const [meta, setMeta] = useState({
    current_page: 1,
    last_page: 1,
    total: 0,
    summary: { total: 0, active: 0, unverified: 0, inactive: 0, privileged: 0 },
  })
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const [search, setSearch] = useState('')
  const [companyFilter, setCompanyFilter] = useState('')
  const [companies, setCompanies] = useState([])
  const [roleFilter, setRoleFilter] = useState('')
  const [verifyFilter, setVerifyFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [page, setPage] = useState(1)

  const [busyUserId, setBusyUserId] = useState(null)
  const [statusDialogUser, setStatusDialogUser] = useState(null)
  const [privilegedModalUserId, setPrivilegedModalUserId] = useState(null)
  const [showPrivilegedModal, setShowPrivilegedModal] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    if (!setHeaderActions) return undefined
    setHeaderActions(
      <Link to="/admin/employees" className="btn btn-secondary btn-sm">
        {t('users.addEmpAccountBtn')}
      </Link>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions, t])

  useEffect(() => {
    if (!isSuperAdmin) return undefined
    let cancelled = false
    listCompanies()
      .then((res) => {
        if (!cancelled) setCompanies(res?.data || [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isSuperAdmin])

  useEffect(() => {
    let cancelled = false
    listUsers({
      search,
      company_id: isSuperAdmin ? companyFilter : '',
      role: roleFilter,
      verified: verifyFilter,
      active: activeFilter,
      page,
      per_page: 10,
    })
      .then((response) => {
        if (cancelled) return
        // Backend กรองบริษัทจาก company_id แล้ว (test-plan UL3) จึงไม่กรองซ้ำฝั่งหน้าจอ
        const rows = response?.data || []
        const rawMeta = response?.meta || {}
        const fallbackSummary = {
          total: rawMeta.total ?? rows.length,
          active: rows.filter((u) => u.is_active).length,
          unverified: rows.filter((u) => u.is_active && !u.email_verified).length,
          inactive: rows.filter((u) => !u.is_active).length,
          privileged: rows.filter((u) => u.is_active && ['SA', 'ADMIN'].includes(u.role)).length,
        }
        const nextSummary = rawMeta.summary || fallbackSummary
        setUsers(rows)
        setMeta({
          current_page: rawMeta.current_page || 1,
          last_page: rawMeta.last_page || 1,
          total: rawMeta.total ?? rows.length,
          summary: nextSummary,
        })
        // Backend summary นับทุกบัญชีในขอบเขตไม่ขึ้นกับ filter/pagination · ยึด unverified เป็นสูตรกลาง
        if (rawMeta.summary && rawMeta.summary.unverified !== undefined) {
          updateNavBadge?.('/admin/users', rawMeta.summary.unverified)
        }
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [search, companyFilter, companies, isSuperAdmin, roleFilter, verifyFilter, activeFilter, page, reloadTick, updateNavBadge])

  // รายชื่อทั้งหมดสำหรับหน้าต่างกำหนด Role ระดับสูง: Backend ให้สูงสุด 100 ต่อหน้า จึงโหลดทีละหน้าจนครบ
  // (เดิมขอ per_page=200 แล้วได้ 422 รายชื่อในหน้าต่างจึงว่าง)
  useEffect(() => {
    if (!isSuperAdmin || !showPrivilegedModal) return undefined
    let cancelled = false
    async function loadAll() {
      setLoadingAllUsers(true)
      const rows = []
      try {
        for (let p = 1; p <= 20; p += 1) {
          const res = await listUsers({ active: 'active', page: p, per_page: 100 })
          rows.push(...(res?.data || []))
          if (p >= (res?.meta?.last_page || 1)) break
        }
        if (!cancelled) setAllActiveUsers(rows)
      } catch {
        // รายการว่างพร้อมข้อความ "ไม่พบบัญชี" ผู้ใช้ปิดแล้วเปิดใหม่เพื่อโหลดอีกครั้งได้
      } finally {
        if (!cancelled) setLoadingAllUsers(false)
      }
    }
    loadAll()
    return () => {
      cancelled = true
    }
  }, [isSuperAdmin, showPrivilegedModal, reloadTick])

  useEffect(() => {
    listRoles()
      .then((res) => setRoles(res?.data || []))
      .catch(() => {})
  }, [])

  function triggerReload() {
    setLoading(true)
    setReloadTick((prev) => prev + 1)
  }

  function openPrivilegedModal(targetUserId = null) {
    setPrivilegedModalUserId(targetUserId)
    setShowPrivilegedModal(true)
  }

  async function handleInlineRoleChange(targetUser, nextRole) {
    if (nextRole === targetUser.role) return
    setError(null)
    setSuccessMessage('')
    setBusyUserId(targetUser.id)
    try {
      const response = await updateUserRole(targetUser.id, { role_code: nextRole })
      setSuccessMessage(response?.message || t('users.roleUpdatedFallback'))
      triggerReload()
    } catch (err) {
      setError(err)
    } finally {
      setBusyUserId(null)
    }
  }

  async function handleConfirmToggleStatus(reason) {
    if (!statusDialogUser) return
    const nextActive = !statusDialogUser.is_active
    setError(null)
    setSuccessMessage('')
    setBusyUserId(statusDialogUser.id)
    try {
      const response = await updateUserStatus(statusDialogUser.id, {
        is_active: nextActive,
        reason,
      })
      setSuccessMessage(response?.message || t('users.statusUpdatedFallback'))
      setStatusDialogUser(null)
      triggerReload()
    } catch (err) {
      setError(err)
    } finally {
      setBusyUserId(null)
    }
  }

  async function handleResendVerification(targetUser) {
    setError(null)
    setSuccessMessage('')
    setBusyUserId(targetUser.id)
    try {
      const response = await resendVerificationEmail(targetUser.id)
      setSuccessMessage(response?.message || t('users.resendFallback'))
    } catch (err) {
      setError(err)
    } finally {
      setBusyUserId(null)
    }
  }

  const summary = meta.summary

  const userColumns = [
    {
      key: 'full_name',
      label: t('users.colUser'),
      render: (row) => (
        <div className="person-cell">
          <EmployeeAvatar code={row.employee_code} name={row.full_name || row.email} />
          <div>
            <div className="user-cell__name">
              <span className="mono">{row.employee_code}</span> · {row.full_name}
            </div>
            <InternTag code={row.employee_code} />
            <div className="user-cell__sub">{row.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'company_name',
      label: t('users.colCompany'),
      render: (row) => <StatusBadge variant="info" label={row.company_name} showDot={false} />,
    },
    {
      key: 'role',
      label: t('users.colRole'),
      render: (row) => {
        const isPrivileged = [ROLES.SA, ROLES.ADMIN].includes(row.role)
        const canEditGeneralRole =
          GENERAL_ROLE_OPTIONS.includes(row.role) && row.is_active && row.id !== currentUser?.id

        if (isPrivileged) {
          return <span className="b-priv">{ROLE_LABELS[row.role] || row.role}</span>
        }
        if (!canEditGeneralRole) {
          return <StatusBadge variant="info" label={ROLE_LABELS[row.role] || row.role} showDot={false} />
        }
        return (
          <SelectDropdown
            aria-label={t('users.changeRoleAria', { name: row.full_name })}
            className="role-select"
            value={row.role}
            disabled={busyUserId === row.id}
            onChange={(event) => handleInlineRoleChange(row, event.target.value)}
          >
            {GENERAL_ROLE_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {ROLE_LABELS[code]}
              </option>
            ))}
          </SelectDropdown>
        )
      },
    },
    {
      key: 'email_verified',
      label: t('users.colVerify'),
      render: (row) =>
        row.email_verified ? (
          <StatusBadge variant="success" label={t('users.verified')} showDot={false} />
        ) : (
          <StatusBadge variant="warning" label={t('users.unverified')} showDot={false} />
        ),
    },
    {
      key: 'is_active',
      label: t('users.colStatus'),
      render: (row) =>
        row.is_active ? (
          <StatusBadge variant="success" label={t('users.activeOpt')} showDot={false} />
        ) : (
          <StatusBadge variant="danger" label={t('users.inactiveOpt')} showDot={false} />
        ),
    },
    {
      key: 'actions',
      label: t('users.colActions'),
      render: (row) => {
        const isSelf = row.id === currentUser?.id
        const isPrivilegedRow = [ROLES.SA, ROLES.ADMIN].includes(row.role)
        const isLockedForHr = currentRole === ROLES.HR && row.role === ROLES.HR

        if (isPrivilegedRow) {
          return isSuperAdmin ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => openPrivilegedModal(row.id)}
            >
              {t('users.adjustPrivBtn')}
            </button>
          ) : (
            <StatusBadge variant="neutral" label={t('users.lockedCeo')} showDot={false} />
          )
        }

        if (isLockedForHr || isSelf) {
          return <StatusBadge variant="neutral" label={t('users.lockedHr')} showDot={false} />
        }

        return (
          <div className="row-actions">
            {row.is_active && !row.email_verified && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyUserId === row.id}
                onClick={() => handleResendVerification(row)}
              >
                {t('users.resendEmailBtn')}
              </button>
            )}
            <button
              type="button"
              className={row.is_active ? 'btn btn-danger btn-sm' : 'btn btn-success btn-sm'}
              disabled={busyUserId === row.id}
              onClick={() => setStatusDialogUser(row)}
            >
              {row.is_active ? t('users.deactivateBtn') : t('users.reactivateBtn')}
            </button>
          </div>
        )
      },
    },
  ]

  const ROLE_EN_MAP = {
    SA: {
      position_equivalent: 'Executive / CEO',
      scope: 'All Companies',
      permissions_summary:
        'Manage organization, system settings, assign Admin/Super Admin roles, approve all leave and asset requests, approve time correction requests (Step 3)',
    },
    ADMIN: {
      position_equivalent: 'Director',
      scope: 'Assigned Company Only',
      permissions_summary:
        'Manage employees, assign Employee/Lead roles, activate/deactivate accounts, approve asset requests, approve time correction requests (Step 2), view Dashboard and export reports for own company',
    },
    // แปลจาก RoleCatalog::table() ของ Backend (role HR)
    HR: {
      position_equivalent: 'Manager',
      scope: 'Assigned Company Only',
      permissions_summary:
        'Manage employees, leave quotas, probation, holidays, assets and notifications · Create accounts, change roles and activate/deactivate accounts for Employee and Lead only · Approve asset requests · Approve time correction requests (Step 2)',
    },
    // Lead อนุมัติได้เฉพาะขั้นที่ 1 ของใบลา Intern และคำขอแก้เวลา (CLAUDE.md และ RoleCatalog) · แปลให้ตรงสิทธิ์จริง
    LEAD: {
      position_equivalent: 'Team Lead',
      scope: 'Own Data and Own Team',
      permissions_summary:
        'Everything an Employee can do · View own team attendance, leave and Dashboard · Approve intern leave and time correction requests (Step 1)',
    },
    // ชื่อ role ในฐานข้อมูลเป็น "Employee (พนักงาน)" จึงใช้ชื่อภาษาอังกฤษแทนเมื่ออยู่หน้าภาษาอังกฤษ
    EMP: {
      name: 'Employee',
      position_equivalent: 'Employee',
      scope: 'Own Data and Company Overview',
      permissions_summary: 'Check-in/out, submit leave & time correction requests, view own profile and assets',
    },
    INTERN: {
      name: 'Intern',
      position_equivalent: 'Intern',
      scope: 'Own Data Only',
      permissions_summary: 'Check-in/out, submit leave without pay requests (2-step Lead -> HR approval), view own profile and assets',
    },
  }

  const roleColumns = [
    {
      key: 'name',
      label: t('users.colRoleName'),
      render: (row) => (
        <StatusBadge variant="info" label={(lang === 'en' && ROLE_EN_MAP[row.code]?.name) || row.name} showDot={false} />
      ),
    },
    {
      key: 'position_equivalent',
      label: t('users.colPosEquiv'),
      render: (row) => (lang === 'en' && ROLE_EN_MAP[row.code]?.position_equivalent) || row.position_equivalent,
    },
    {
      key: 'scope',
      label: t('users.colScope'),
      render: (row) => (lang === 'en' && ROLE_EN_MAP[row.code]?.scope) || row.scope,
    },
    {
      key: 'permissions_summary',
      label: t('users.colPerms'),
      render: (row) => (lang === 'en' && ROLE_EN_MAP[row.code]?.permissions_summary) || row.permissions_summary,
    },
  ]

  return (
    <div className="page-stack">
      {/* Scope Banner (Non-SA) */}
      {!isSuperAdmin && (
        <div className="scope-banner">
          <span>{t('users.scopeNote')}</span>
          <StatusBadge
            variant="info"
            label={currentUser?.company_name || t('users.companyFallback')}
            showDot={false}
          />
        </div>
      )}

      {/* KPI Strip 4 การ์ด ตรงตาม accounts.html (ใช้ยอดรวมจาก meta.summary) */}
      <section className="kpi-grid" aria-label={t('users.kpiAria')}>
        <div className="kpi">
          <div className="kpi-label">{t('users.kpiActive')}</div>
          <div className="kpi-val kpi-val--blue">{t('users.accountCount', { count: summary.active })}</div>
          <div className="kpi-sub">{t('users.kpiOfTotal', { total: summary.total })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('users.kpiUnverified')}</div>
          <div
            className={`kpi-val ${summary.unverified > 0 ? 'kpi-val--warning' : 'kpi-val--success'}`}
          >
            {t('users.accountCount', { count: summary.unverified })}
          </div>
          <div className="kpi-sub">{t('users.kpiUnverifiedSub')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('users.kpiInactive')}</div>
          <div className="kpi-val kpi-val--muted">{t('users.accountCount', { count: summary.inactive })}</div>
          <div className="kpi-sub">{t('users.kpiInactiveSub')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('users.kpiPrivileged')}</div>
          <div className="kpi-val kpi-val--navy">{t('users.accountCount', { count: summary.privileged })}</div>
          <div className="kpi-sub">{t('users.kpiPrivilegedSub')}</div>
        </div>
      </section>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <Toast message={successMessage} onClose={() => setSuccessMessage('')} closeLabel={t('users.closeBtn')} />

      {/* Accounts Table Card */}
      <section className="card card-stack users-dir-card">
        <div className="card-head">
          <div>
            <h2 className="h2">{t('users.listTitle')}</h2>
            <div className="mut">
              {t('users.listSub')}
            </div>
          </div>
          {isSuperAdmin && (
            <div className="priv-compact-bar" title={t('users.privBannerDesc')}>
              <span className="priv-compact-bar__label">{t('users.privBannerTitle')}</span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openPrivilegedModal(null)}
              >
                {t('users.openPrivModalBtn')}
              </button>
            </div>
          )}
        </div>

        <DataTable
          columns={userColumns}
          rows={users}
          loading={loading}
          emptyMessage={t('users.emptyList')}
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value)
            setPage(1)
          }}
          searchPlaceholder={t('users.searchPlaceholder')}
          filters={
            <>
              {isSuperAdmin && (
                <SelectDropdown
                  aria-label={t('common.allCompanies')}
                  className="filter-select"
                  value={companyFilter}
                  onChange={(event) => {
                    setCompanyFilter(event.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">{t('common.allCompanies')}</option>
                  {companies.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.branch ? `${c.name} — ${c.branch}` : c.name}
                    </option>
                  ))}
                </SelectDropdown>
              )}

              <SelectDropdown
                aria-label={t('users.filterRoleAria')}
                className="filter-select"
                value={roleFilter}
                onChange={(event) => {
                  setRoleFilter(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">{t('users.allRoles')}</option>
                {ALL_ROLE_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_LABELS[code]}
                  </option>
                ))}
              </SelectDropdown>

              <SelectDropdown
                aria-label={t('users.filterVerifyAria')}
                className="filter-select"
                value={verifyFilter}
                onChange={(event) => {
                  setVerifyFilter(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">{t('users.allVerify')}</option>
                <option value="verified">{t('users.verified')}</option>
                <option value="unverified">{t('users.unverified')}</option>
              </SelectDropdown>

              <SelectDropdown
                aria-label={t('users.filterStatusAria')}
                className="filter-select"
                value={activeFilter}
                onChange={(event) => {
                  setActiveFilter(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">{t('users.allStatus')}</option>
                <option value="active">{t('users.activeOpt')}</option>
                <option value="inactive">{t('users.inactiveOpt')}</option>
              </SelectDropdown>
            </>
          }
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: setPage,
          }}
        />
      </section>

      {/* Role Permission Table */}
      <section className="card card-stack">
        <div>
          <h2 className="h2">{t('users.roleMatrixTitle')}</h2>
          <div className="mut">
            {t('users.roleMatrixSub')}
          </div>
        </div>
        <DataTable columns={roleColumns} rows={roles} rowKey="code" />
      </section>

      <ConfirmDialog
        open={Boolean(statusDialogUser)}
        title={
          statusDialogUser?.is_active
            ? t('users.deactivateTitle', { name: statusDialogUser?.full_name })
            : t('users.reactivateTitle', { name: statusDialogUser?.full_name })
        }
        description={
          statusDialogUser?.is_active
            ? t('users.deactivateDesc')
            : t('users.reactivateDesc')
        }
        confirmLabel={
          statusDialogUser?.is_active ? t('users.deactivateConfirm') : t('users.reactivateConfirm')
        }
        variant={statusDialogUser?.is_active ? 'danger' : 'primary'}
        showReason={Boolean(statusDialogUser?.is_active)}
        reasonLabel={t('users.deactivateReasonLabel')}
        loading={busyUserId === statusDialogUser?.id}
        onCancel={() => setStatusDialogUser(null)}
        onConfirm={handleConfirmToggleStatus}
      />

      {showPrivilegedModal && isSuperAdmin && (
        <PrivilegedRoleModal
          key={privilegedModalUserId ?? 'new'}
          users={allActiveUsers.length > 0 ? allActiveUsers : users}
          loadingUsers={loadingAllUsers}
          initialUserId={privilegedModalUserId}
          onClose={() => {
            setShowPrivilegedModal(false)
            setPrivilegedModalUserId(null)
          }}
          onSaved={(message) => {
            setShowPrivilegedModal(false)
            setPrivilegedModalUserId(null)
            setSuccessMessage(message)
            triggerReload()
          }}
        />
      )}
    </div>
  )
}
