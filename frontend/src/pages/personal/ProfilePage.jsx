import { useEffect, useId, useRef, useState } from 'react'
import {
  formatAddress,
  getMyProfile,
  normalizeEmployeeError,
  uploadMyAvatar,
} from '../../api/employees.js'
import { EmployeeAvatar, ErrorMessage, LoadingState, StatusBadge, Toast } from '../../components/common/index.js'
import ProfileWorkInfoTab from '../../components/profile/ProfileWorkInfoTab.jsx'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { getEmployeeBaseName } from '../../utils/employeeName.js'
import { formatDate } from '../attendanceFormat.js'
import ChangePasswordSection from './ChangePasswordSection.jsx'
import '../admin/users.css'
import '../admin/employees.css'

// แท็บ about (ข้อมูลการทำงาน: สรุปสายและประวัติลงเวลา) ย้ายมาจากหน้าลงเวลา (UI ใหม่ feat/phase1-attendance-profile-frontend)
const PROFILE_TAB_IDS = ['about', 'personal', 'contact', 'org', 'security']

function getRoleScopeItems(role, companyName, t) {
  const compLabel = companyName || '-'
  if (role === ROLES.SA) {
    return [
      { label: t('profile.scope.companyScope'), value: t('profile.scope.allCompanies'), variant: 'info' },
      { label: t('profile.scope.empMgmt'), value: t('profile.scope.empMgmtFull'), variant: 'success' },
      { label: t('nav.items.settings'), value: t('profile.scope.empMgmtFull'), variant: 'info' },
    ]
  }
  if (role === ROLES.ADMIN || role === ROLES.HR) {
    return [
      {
        label: t('profile.scope.companyScope'),
        value: t('profile.scope.onlyCompany', { company: compLabel }),
        variant: 'info',
      },
      { label: t('profile.scope.empMgmt'), value: t('profile.scope.empMgmtHr'), variant: 'success' },
      { label: t('profile.scope.defaultRoleAssign'), value: t('profile.scope.empLeadOnly'), variant: 'neutral' },
    ]
  }
  if (role === ROLES.LEAD) {
    return [
      {
        label: t('profile.scope.companyScope'),
        value: t('profile.scope.onlyCompany', { company: compLabel }),
        variant: 'info',
      },
      { label: t('profile.scope.empDirectory'), value: t('profile.scope.teamReadOnly'), variant: 'warning' },
      { label: t('profile.scope.teamSensitive'), value: t('profile.scope.restricted'), variant: 'neutral' },
    ]
  }
  return [
    {
      label: t('profile.scope.companyScope'),
      value: t('profile.scope.assignedCompany', { company: compLabel }),
      variant: 'info',
    },
    { label: t('profile.scope.personalData'), value: t('profile.scope.ownProfileOnly'), variant: 'success' },
    { label: t('profile.scope.adminDirectory'), value: t('profile.scope.noAccess'), variant: 'neutral' },
  ]
}

export default function ProfilePage() {
  const { user, role, setUser } = useAuth()
  const { t, lang } = useLang()
  const baseId = useId()

  const [activeTab, setActiveTab] = useState('about')
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [revealSensitive, setRevealSensitive] = useState(false)
  const [revealNotice, setRevealNotice] = useState('')

  const avatarInputRef = useRef(null)
  const [avatarUrl, setAvatarUrl] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarError, setAvatarError] = useState(null)
  const [avatarToast, setAvatarToast] = useState('')

  useEffect(() => {
    let cancelled = false

    getMyProfile()
      .then((res) => {
        if (!cancelled) {
          setError(null)
          setRevealSensitive(false)
          setRevealNotice('')
          setProfile(res?.data || null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(normalizeEmployeeError(err))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [reloadKey, user?.id])

  function handleTabChange(nextTab) {
    setActiveTab(nextTab)
    setRevealSensitive(false)
    setRevealNotice('')
  }

  function handleTabKeyDown(event, index) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      handleTabChange(PROFILE_TAB_IDS[(index + 1) % PROFILE_TAB_IDS.length])
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      handleTabChange(PROFILE_TAB_IDS[(index - 1 + PROFILE_TAB_IDS.length) % PROFILE_TAB_IDS.length])
    }
  }

  function handleToggleReveal() {
    const next = !revealSensitive
    setRevealSensitive(next)
    setRevealNotice(next ? t('profile.revealNoticeShow') : t('profile.revealNoticeHide'))
  }

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setAvatarError(null)
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    const allowedExt = /\.(jpe?g|png|webp)$/i
    if (!allowedTypes.includes(file.type) && !allowedExt.test(file.name || '')) {
      setAvatarError({ code: 'INVALID_AVATAR_TYPE', message: t('profile.avatarInvalidType') })
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError({ code: 'AVATAR_TOO_LARGE', message: t('profile.avatarTooLarge') })
      return
    }

    setAvatarUploading(true)
    try {
      const res = await uploadMyAvatar(file)
      const nextUrl = res?.data?.avatar_url || ''
      if (nextUrl) {
        setAvatarUrl(nextUrl)
        setUser?.((prev) => (prev ? { ...prev, avatar_url: nextUrl } : prev))
      }
      setAvatarToast(res?.message || t('profile.avatarUpdated'))
    } catch (err) {
      setAvatarError(normalizeEmployeeError(err))
    } finally {
      setAvatarUploading(false)
    }
  }

  const notSpecified = t('profile.notSpecified')
  const roleLabel = role ? t(`roles.${role}`) : '-'
  const nameTh = profile?.full_name_th?.trim() || ''
  const nameEn = profile?.full_name_en?.trim() || ''
  const displayName = getEmployeeBaseName(profile || user, lang)
  const displayCode = profile?.employee_code || user?.employee_code || ''
  const displayEmail = profile?.account?.email || user?.email || '-'
  const displayCompany = profile?.org?.company_name || user?.company_name || '-'
  const isForeign = profile?.profile?.nationality_type === 'foreign'
  const isInProbation = Boolean(profile?.probation?.is_in_probation)

  const displayedAvatar = avatarUrl || profile?.avatar_url || user?.avatar_url || ''
  const scopeLabel =
    role === ROLES.SA ? t('profile.scopeAll') : t('profile.scopeCompany', { company: displayCompany })

  const nicknameText = [profile?.profile?.nickname_th, profile?.profile?.nickname_en]
    .filter(Boolean)
    .join(' / ')

  const positionLabel = profile?.org?.position_name || roleLabel
  const teamLabel = profile?.org?.team_name || null
  const isSameTeamAndPos =
    teamLabel &&
    positionLabel &&
    teamLabel.trim().toLowerCase() === positionLabel.trim().toLowerCase()

  const heroSubParts = [
    nameTh && nameEn && nameEn !== nameTh
      ? `${nameEn}${nicknameText ? ` (${nicknameText})` : ''}`
      : nicknameText
        ? `(${nicknameText})`
        : null,
    positionLabel,
    isSameTeamAndPos ? null : teamLabel,
  ].filter(Boolean)

  const docLabel = isForeign ? t('profile.passportNo') : t('profile.nationalId')
  const docValue = revealSensitive
    ? (isForeign ? profile?.sensitive_fields?.passport_no : profile?.sensitive_fields?.national_id) ||
      notSpecified
    : (isForeign
        ? profile?.sensitive_fields?.passport_no_masked
        : profile?.sensitive_fields?.national_id_masked) || notSpecified

  const licenseValue = revealSensitive
    ? profile?.sensitive_fields?.license_no || notSpecified
    : profile?.sensitive_fields?.license_no_masked || notSpecified

  const scopeItems = getRoleScopeItems(role, displayCompany, t)

  return (
    <div className="page-stack">
      <Toast message={avatarToast} onClose={() => setAvatarToast('')} />

      <section className="hero-card">
        <div className="hero-card__top">
          <div className="avatar-wrap">
            <button
              type="button"
              className="avatar-lg avatar-lg--btn"
              disabled={avatarUploading}
              onClick={() => avatarInputRef.current?.click()}
              aria-label={t('profile.changeAvatar')}
              title={t('profile.changeAvatar')}
            >
              <EmployeeAvatar employeeId={user?.employee_id} src={displayedAvatar} name={displayName} size="fill" />
            </button>
            <button
              type="button"
              className="avatar-camera-badge"
              disabled={avatarUploading}
              onClick={() => avatarInputRef.current?.click()}
              aria-label={t('profile.changeAvatar')}
              title={t('profile.changeAvatar')}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </button>
          </div>

          <div className="hero-info">
            <div className="hero-name-row">
              <h2 className="hero-name">{displayName}</h2>
              {displayCode && <StatusBadge variant="neutral" label={displayCode} showDot={false} />}
            </div>
            <div className="hero-sub">{heroSubParts.join(' · ')}</div>
            {displayEmail && (
              <div className="hero-email">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
                <span>{displayEmail}</span>
              </div>
            )}
          </div>
        </div>

        <div className="hero-badges">
          <StatusBadge variant="info" label={scopeLabel} showDot={false} />
          <span className="hero-badges__pair">
            <StatusBadge
              variant={isInProbation ? 'warning' : 'success'}
              label={
                profile?.employment?.employee_type ||
                (isInProbation ? t('profile.probationEmp') : t('profile.activeAccount'))
              }
              showDot={false}
            />
            {profile && (
              <StatusBadge
                variant={isForeign ? 'warning' : 'neutral'}
                label={isForeign ? t('profile.foreignPassport') : t('profile.thaiNational')}
                showDot={false}
              />
            )}
          </span>
        </div>

        <div className="hero-actions-row">
          <input
            ref={avatarInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp"
            className="avatar-upload-input"
            onChange={handleAvatarChange}
            aria-label={t('profile.changeAvatar')}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm hero-password-btn"
            onClick={() => {
              setActiveTab('security')
              setRevealSensitive(false)
              setRevealNotice('')
            }}
          >
            {t('profile.changePassword')}
          </button>
        </div>
      </section>

      {avatarError && (
        <ErrorMessage
          error={avatarError}
          showCode
          onDismiss={() => setAvatarError(null)}
        />
      )}

      {error && (
        <ErrorMessage
          title={t('profile.loadError')}
          error={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((prev) => prev + 1)
          }}
          showCode
        />
      )}

      <section className="card card-stack">
        <div className="tabs-bar" role="tablist" aria-label={t('nav.items.profile')}>
          {PROFILE_TAB_IDS.map((tabId, idx) => (
            <button
              key={tabId}
              id={`${baseId}-tab-${tabId}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tabId}
              aria-controls={`${baseId}-panel-${tabId}`}
              className={`tab-btn ${activeTab === tabId ? 'tab-btn--active' : ''}`}
              onClick={() => handleTabChange(tabId)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              {t(`profile.tabs.${tabId}`)}
            </button>
          ))}
        </div>

        {activeTab === 'about' && (
          <div id={`${baseId}-panel-about`} role="tabpanel" aria-labelledby={`${baseId}-tab-about`}>
            <ProfileWorkInfoTab />
          </div>
        )}

        {loading && !['about', 'security'].includes(activeTab) && (
          <LoadingState message={t('profile.loading')} />
        )}

        {!loading && activeTab === 'personal' && (
          <div
            id={`${baseId}-panel-personal`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-personal`}
            className="grid-2"
          >
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">{t('profile.personalTitle')}</h3>
                  <div className="mut">{t('profile.personalSub')}</div>
                </div>
                <StatusBadge
                  variant={isForeign ? 'warning' : 'info'}
                  label={isForeign ? t('profile.foreignShort') : t('profile.thaiShort')}
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-k">{t('profile.empCode')}</div>
                  <div className="kv-v mono">{displayCode || '—'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.nationality')}</div>
                  <div className="kv-v">
                    {isForeign ? t('profile.foreignPassport') : t('profile.thaiNational')}
                  </div>
                </div>
                {nameTh && (
                  <div className="kv-item">
                    <div className="kv-k">{t('profile.fullNameTh')}</div>
                    <div className="kv-v">{nameTh}</div>
                  </div>
                )}
                <div className="kv-item">
                  <div className="kv-k">{t('profile.fullNameEn')}</div>
                  <div className="kv-v">{nameEn || notSpecified}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.nickname')}</div>
                  <div className="kv-v">{nicknameText || notSpecified}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.gender')}</div>
                  <div className="kv-v">
                    {/* ชื่อเพศตามภาษาที่เลือก · ไม่มีคำแปลใช้ gender_label จาก Backend */}
                    {(profile?.profile?.gender &&
                      t(`employeeOptions.genders.${profile.profile.gender}`) !== `employeeOptions.genders.${profile.profile.gender}`
                      ? t(`employeeOptions.genders.${profile.profile.gender}`)
                      : null) ||
                      profile?.profile?.gender_label ||
                      profile?.profile?.gender ||
                      notSpecified}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">{t('profile.dob')}</div>
                  <div className="kv-v">
                    {profile?.profile?.birth_date ? formatDate(profile.profile.birth_date) : notSpecified}
                  </div>
                </div>
              </div>

              <div className="info-note">{t('profile.personalNote')}</div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">{t('profile.docTitle')}</h3>
                  <div className="mut">{t('profile.docSub')}</div>
                </div>
                <StatusBadge variant="success" label={t('profile.encryptedBadge')} showDot={false} />
              </div>

              <div className="sensitive-box">
                <div className="sensitive-row">
                  <div>
                    <div className="kv-k">{docLabel}</div>
                    <div className="mono">{docValue}</div>
                  </div>
                  {profile?.sensitive_fields?.can_reveal && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleToggleReveal}
                    >
                      {revealSensitive ? t('profile.hideDoc') : t('profile.revealDoc')}
                    </button>
                  )}
                </div>

                <div className="sensitive-row">
                  <div>
                    <div className="kv-k">{t('profile.driverLicense')}</div>
                    <div className="mono">{licenseValue}</div>
                  </div>
                  <StatusBadge variant="neutral" label={t('profile.sensitiveBadge')} showDot={false} />
                </div>
              </div>

              {revealNotice && (
                <div className="mut" role="status" aria-live="polite">
                  {revealNotice}
                </div>
              )}

              {isForeign && (
                <div className="emp-warn-note">
                  <strong>{t('profile.foreignNoteTitle')}</strong> {t('profile.foreignNoteBody')}
                </div>
              )}

              <div className="info-note">{t('profile.docAuditNote')}</div>
            </div>
          </div>
        )}

        {!loading && activeTab === 'contact' && (
          <div
            id={`${baseId}-panel-contact`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-contact`}
            className="page-stack"
          >
            <div className="grid-2">
              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">{t('profile.contactTitle')}</h3>
                    <div className="mut">{t('profile.contactSub')}</div>
                  </div>
                </div>

                <div className="kv-grid">
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">{t('profile.companyEmail')}</div>
                    <div className="kv-v">{displayEmail}</div>
                  </div>
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">{t('profile.personalEmail')}</div>
                    <div className="kv-v">{profile?.contact?.personal_email || notSpecified}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">{t('profile.mobilePhone')}</div>
                    <div className="kv-v">{profile?.contact?.personal_phone || notSpecified}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">{t('profile.workPhone')}</div>
                    <div className="kv-v">{profile?.contact?.work_phone || notSpecified}</div>
                  </div>
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">{t('profile.lineId')}</div>
                    <div className="kv-v">{profile?.contact?.line_id || notSpecified}</div>
                  </div>
                </div>
              </div>

              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">{t('profile.emergencyTitle')}</h3>
                    <div className="mut">{t('profile.emergencySub')}</div>
                  </div>
                  <StatusBadge variant="warning" label={t('profile.emergencyBadge')} showDot={false} />
                </div>

                <div className="kv-grid">
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">{t('profile.emergencyName')}</div>
                    <div className="kv-v">
                      {[
                        profile?.emergency_contact?.first_name,
                        profile?.emergency_contact?.last_name,
                      ]
                        .filter(Boolean)
                        .join(' ') || notSpecified}
                    </div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">{t('profile.relationship')}</div>
                    <div className="kv-v">{profile?.emergency_contact?.relationship || notSpecified}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">{t('profile.emergencyPhone')}</div>
                    <div className="kv-v">{profile?.emergency_contact?.phone || notSpecified}</div>
                  </div>
                </div>

                <div className="info-note">{t('profile.emergencyNote')}</div>
              </div>
            </div>

            <div className="grid-2">
              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">{t('profile.regAddressTitle')}</h3>
                    <div className="mut">{t('profile.regAddressSub')}</div>
                  </div>
                </div>
                <div className="kv-v">{formatAddress(profile?.addresses?.registered)}</div>
              </div>

              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">{t('profile.curAddressTitle')}</h3>
                    <div className="mut">{t('profile.curAddressSub')}</div>
                  </div>
                </div>
                <div className="kv-v">{formatAddress(profile?.addresses?.current)}</div>
              </div>
            </div>
          </div>
        )}

        {!loading && activeTab === 'org' && (
          <div
            id={`${baseId}-panel-org`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-org`}
            className="grid-2"
          >
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">{t('profile.orgTitle')}</h3>
                  <div className="mut">{t('profile.orgSub')}</div>
                </div>
                <StatusBadge
                  variant="info"
                  label={t('profile.scopeCompany', { company: displayCompany })}
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">{t('profile.companyBranch')}</div>
                  <div className="kv-v">
                    {displayCompany}
                    {profile?.org?.branch ? ` — ${profile.org.branch}` : ''}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.team')}</div>
                  <div className="kv-v">{profile?.org?.team_name || notSpecified}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.position')}</div>
                  <div className="kv-v">{profile?.org?.position_name || notSpecified}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.jobLevel')}</div>
                  <div className="kv-v">{profile?.org?.job_level || notSpecified}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.supervisor')}</div>
                  <div className="kv-v">
                    {profile?.employment?.supervisor_id && (
                      <EmployeeAvatar employeeId={profile.employment.supervisor_id} name={profile.employment.supervisor_name} size="sm" />
                    )}
                    {profile?.employment?.supervisor_name || notSpecified}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.startDate')}</div>
                  <div className="kv-v">
                    {profile?.org?.start_date ? formatDate(profile.org.start_date) : '—'}
                    {profile?.org?.tenure_label ? ` (${profile.org.tenure_label})` : ''}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.empType')}</div>
                  <div className="kv-v">
                    {[profile?.employment?.employee_type, profile?.employment?.employment_type]
                      .filter(Boolean)
                      .join(' · ') || notSpecified}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">{t('profile.workTime')}</div>
                  <div className="kv-v">
                    {profile?.employment?.work_in_time && profile?.employment?.work_out_time
                      ? `${profile.employment.work_in_time} – ${profile.employment.work_out_time}`
                      : notSpecified}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">{t('profile.workLocation')}</div>
                  <div className="kv-v">
                    {profile?.org?.work_place === 'wfh'
                      ? t('employeeOptions.work_places.wfh')
                      : [profile?.org?.company_name, profile?.org?.branch].filter(Boolean).join(' — ') || notSpecified}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">{t('profile.holidayCalendar')}</div>
                  <div className="kv-v">{profile?.employment?.calendar_name || notSpecified}</div>
                </div>
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">{t('profile.scopeTitle')}</h3>
                  <div className="mut">{t('profile.scopeSub')}</div>
                </div>
              </div>

              <div className="scope-list">
                {scopeItems.map((item) => (
                  <div key={item.label} className="scope-item">
                    <div>
                      <div className="kv-k">{item.label}</div>
                      <div className="kv-v">{item.value}</div>
                    </div>
                    <StatusBadge variant={item.variant} label={roleLabel} showDot={false} />
                  </div>
                ))}
              </div>

              <h4 className="emp-section-title">{t('profile.probationTitle')}</h4>
              {!isInProbation ? (
                <div className="prob-pass-box">
                  ✓ {profile?.probation?.summary_label || t('profile.passedProbation')}
                </div>
              ) : (
                <div className="card-stack">
                  <div className="mut">{profile?.probation?.summary_label}</div>
                  <div className="prob-steps">
                    {(profile?.probation?.stages || []).map((stage) => (
                      <div
                        key={stage.stage_code || stage.label}
                        className={`prob-step ${
                          stage.status === 'active'
                            ? 'prob-step--active'
                            : stage.status === 'done'
                              ? 'prob-step--done'
                              : ''
                        }`}
                      >
                        <div className="kv-v">{stage.label}</div>
                        <div className="mut">{stage.period_label}</div>
                        <div>
                          <StatusBadge
                            variant={
                              stage.status === 'done'
                                ? 'success'
                                : stage.status === 'active'
                                  ? 'warning'
                                  : 'neutral'
                            }
                            label={stage.status_label}
                            showDot={false}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!loading && activeTab === 'security' && (
          <div
            id={`${baseId}-panel-security`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-security`}
            className="grid-2"
          >
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">{t('profile.accountTitle')}</h3>
                  <div className="mut">{t('profile.accountSub')}</div>
                </div>
                <StatusBadge
                  variant={profile?.account?.email_verified === false ? 'warning' : 'success'}
                  label={
                    profile?.account?.email_verified === false
                      ? t('profile.pendingVerify')
                      : t('profile.verified')
                  }
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">{t('profile.username')}</div>
                  <div className="kv-v">{displayEmail}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.role')}</div>
                  <div className="kv-v">{roleLabel}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">{t('profile.accountStatus')}</div>
                  <div className="kv-v">
                    {profile?.account?.is_active === false
                      ? t('profile.inactive')
                      : t('profile.active')}
                  </div>
                </div>
              </div>

              <div className="info-note">{t('profile.accountNote')}</div>
            </div>

            <ChangePasswordSection />
          </div>
        )}
      </section>
    </div>
  )
}
