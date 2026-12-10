import { useEffect, useId, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import {
  GENDER_LABELS,
  formatAddress,
  getMyProfile,
  normalizeEmployeeError,
} from '../../api/employees.js'
import { ErrorMessage, StatusBadge } from '../../components/common/index.js'
import ProfileWorkInfoTab from '../../components/profile/ProfileWorkInfoTab.jsx'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { formatDate } from '../attendanceFormat.js'
import ChangePasswordSection from './ChangePasswordSection.jsx'
import '../admin/users.css'
import '../admin/employees.css'

const PROFILE_TABS = [
  { id: 'about', label: 'About' },
  { id: 'personal', label: 'Personal Info' },
  { id: 'contact', label: 'Contact & Address' },
  { id: 'org', label: 'Organization & Employment' },
  { id: 'security', label: 'Account & Security' },
]

function getRoleScopeItems(role, companyName) {
  const compLabel = companyName || 'Assigned Company'
  if (role === ROLES.SA) {
    return [
      { label: 'Company Scope', value: 'All Companies (Executive)', variant: 'info' },
      { label: 'Employee & Account Management', value: 'Full access across all roles', variant: 'success' },
      { label: 'System Settings & Audit Log', value: 'Full access', variant: 'info' },
    ]
  }
  if (role === ROLES.ADMIN || role === ROLES.HR) {
    return [
      { label: 'Company Scope', value: `${compLabel} only`, variant: 'info' },
      { label: 'Employee Management', value: 'View, add, edit, and process resignations', variant: 'success' },
      { label: 'Role Assignment', value: 'Employee and Lead only', variant: 'neutral' },
    ]
  }
  if (role === ROLES.LEAD) {
    return [
      { label: 'Company Scope', value: `${compLabel} only`, variant: 'info' },
      { label: 'Employee Directory', value: 'Read-only access for team members', variant: 'warning' },
      { label: 'Sensitive Documents', value: 'Restricted', variant: 'neutral' },
    ]
  }
  return [
    { label: 'Company Scope', value: compLabel, variant: 'info' },
    { label: 'Personal Data', value: 'Own profile only', variant: 'success' },
    { label: 'Admin Directory', value: 'No access', variant: 'neutral' },
  ]
}

export default function ProfilePage() {
  const { user, role } = useAuth()
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions
  const baseId = useId()

  const [activeTab, setActiveTab] = useState('about')
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [revealSensitive, setRevealSensitive] = useState(false)
  const [revealNotice, setRevealNotice] = useState('')

  useEffect(() => {
    if (!setHeaderActions) return undefined
    setHeaderActions(
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => {
          setActiveTab('security')
          setRevealSensitive(false)
          setRevealNotice('')
        }}
      >
        Change Password
      </button>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions])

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
      const next = PROFILE_TABS[(index + 1) % PROFILE_TABS.length]
      handleTabChange(next.id)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const prev = PROFILE_TABS[(index - 1 + PROFILE_TABS.length) % PROFILE_TABS.length]
      handleTabChange(prev.id)
    }
  }

  function handleToggleReveal() {
    const next = !revealSensitive
    setRevealSensitive(next)
    setRevealNotice(next ? 'Document number temporarily visible.' : 'Document number hidden.')
  }

  const displayName = profile?.full_name_en || profile?.full_name_th || user?.full_name || '-'
  const displayCode = profile?.employee_code || user?.employee_code || ''
  const displayEmail = profile?.account?.email || user?.email || '-'
  const displayCompany = profile?.org?.company_name || user?.company_name || '-'
  const isForeign = profile?.profile?.nationality_type === 'foreign'
  const isInProbation = Boolean(profile?.probation?.is_in_probation)

  const avatarChar = displayName && displayName !== '-' ? displayName.trim().charAt(0).toUpperCase() : 'Y'
  const scopeLabel = role === ROLES.SA ? 'Scope: All Companies' : `Company: ${displayCompany}`

  const nicknameText = [profile?.profile?.nickname_en, profile?.profile?.nickname_th]
    .filter(Boolean)
    .join(' / ')

  const heroSubParts = [
    nicknameText ? `(${nicknameText})` : null,
    profile?.org?.position_name || ROLE_LABELS[role] || role,
    profile?.org?.team_name || null,
  ].filter(Boolean)

  const docLabel = isForeign ? 'Passport Number' : 'National ID (13 digits)'
  const docValue = revealSensitive
    ? (isForeign ? profile?.sensitive_fields?.passport_no : profile?.sensitive_fields?.national_id) ||
      'Not specified'
    : (isForeign
        ? profile?.sensitive_fields?.passport_no_masked
        : profile?.sensitive_fields?.national_id_masked) || 'Not specified'

  const licenseValue = revealSensitive
    ? profile?.sensitive_fields?.license_no || 'Not specified'
    : profile?.sensitive_fields?.license_no_masked || 'Not specified'

  const scopeItems = getRoleScopeItems(role, displayCompany)

  return (
    <div className="page-stack">
      <section className="hero-card">
        <div className="hero-left">
          <div className="avatar-lg" aria-hidden="true">
            {avatarChar}
          </div>
          <div>
            <div className="hero-name-row">
              <h2 className="hero-name">{displayName}</h2>
              {displayCode && (
                <StatusBadge variant="neutral" label={displayCode} showDot={false} />
              )}
            </div>
            <div className="hero-sub">{heroSubParts.join(' · ')}</div>
            <div className="hero-badges">
              <StatusBadge variant="info" label={scopeLabel} showDot={false} />
              <StatusBadge
                variant={isInProbation ? 'warning' : 'success'}
                label={
                  profile?.employment?.employee_type ||
                  (isInProbation ? 'Probation' : 'Active')
                }
                showDot={false}
              />
              {profile && (
                <StatusBadge
                  variant={isForeign ? 'warning' : 'neutral'}
                  label={isForeign ? 'Foreign National · Passport' : 'Thai National'}
                  showDot={false}
                />
              )}
            </div>
          </div>
        </div>

        <div className="hero-right">
          <div className="mut">{displayEmail}</div>
          <Link to="/my-assets" className="btn btn-secondary btn-sm">
            View My Assets →
          </Link>
        </div>
      </section>

      {error && (
        <ErrorMessage
          title="Unable to load profile"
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
        <div className="tabs-bar" role="tablist" aria-label="Profile sections">
          {PROFILE_TABS.map((tab, idx) => (
            <button
              key={tab.id}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={`${baseId}-panel-${tab.id}`}
              className={`tab-btn ${activeTab === tab.id ? 'tab-btn--active' : ''}`}
              onClick={() => handleTabChange(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: About (Work Information: Attendance Summary + History) */}
        {activeTab === 'about' && (
          <div
            id={`${baseId}-panel-about`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-about`}
          >
            <ProfileWorkInfoTab />
          </div>
        )}

        {loading && !['about', 'security'].includes(activeTab) && (
          <div className="data-table__state">Loading profile information...</div>
        )}

        {/* Tab 2: Personal Info */}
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
                  <h3 className="h3">Personal Information</h3>
                  <div className="mut">Read-only employee master record</div>
                </div>
                <StatusBadge
                  variant={isForeign ? 'warning' : 'info'}
                  label={isForeign ? 'Foreign' : 'Thai'}
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-k">Employee Code</div>
                  <div className="kv-v mono">{displayCode || '—'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Nationality</div>
                  <div className="kv-v">{isForeign ? 'Foreign (Passport)' : 'Thai'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Full Name (TH)</div>
                  <div className="kv-v">{profile?.full_name_th || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Full Name (EN)</div>
                  <div className="kv-v">{profile?.full_name_en || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Nickname</div>
                  <div className="kv-v">{nicknameText || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Gender</div>
                  <div className="kv-v">
                    {GENDER_LABELS[profile?.profile?.gender] || profile?.profile?.gender || 'Not specified'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">Date of Birth</div>
                  <div className="kv-v">
                    {profile?.profile?.birth_date
                      ? formatDate(profile.profile.birth_date)
                      : 'Not specified'}
                  </div>
                </div>
              </div>

              <div className="info-note">
                Personal records are read-only. Please contact HR if any information needs to be updated.
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">Identity Documents (Encrypted)</h3>
                  <div className="mut">Masked by default for privacy protection</div>
                </div>
                <StatusBadge variant="success" label="Encrypted" showDot={false} />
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
                      {revealSensitive ? 'Hide' : 'Reveal'}
                    </button>
                  )}
                </div>

                <div className="sensitive-row">
                  <div>
                    <div className="kv-k">Driver&apos;s License No.</div>
                    <div className="mono">{licenseValue}</div>
                  </div>
                  <StatusBadge variant="neutral" label="Sensitive" showDot={false} />
                </div>
              </div>

              {revealNotice && (
                <div className="mut" role="status" aria-live="polite">
                  {revealNotice}
                </div>
              )}

              <div className="info-note">
                Access to sensitive documents is restricted to the account owner and authorized
                administrators (HR / Admin / Super Admin) and recorded in the Audit Log.
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Contact & Address */}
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
                    <h3 className="h3">Contact Details</h3>
                    <div className="mut">Company email, phone numbers, and messaging</div>
                  </div>
                </div>

                <div className="kv-grid">
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">Company Email</div>
                    <div className="kv-v">{displayEmail}</div>
                  </div>
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">Personal Email</div>
                    <div className="kv-v">{profile?.contact?.personal_email || 'Not specified'}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">Mobile Phone</div>
                    <div className="kv-v">{profile?.contact?.personal_phone || 'Not specified'}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">Work Phone</div>
                    <div className="kv-v">{profile?.contact?.work_phone || 'Not specified'}</div>
                  </div>
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">LINE ID</div>
                    <div className="kv-v">{profile?.contact?.line_id || 'Not specified'}</div>
                  </div>
                </div>
              </div>

              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">Emergency Contact</h3>
                    <div className="mut">Person to contact in case of emergency</div>
                  </div>
                  <StatusBadge variant="warning" label="Emergency" showDot={false} />
                </div>

                <div className="kv-grid">
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">Contact Name</div>
                    <div className="kv-v">
                      {[
                        profile?.emergency_contact?.first_name,
                        profile?.emergency_contact?.last_name,
                      ]
                        .filter(Boolean)
                        .join(' ') || 'Not specified'}
                    </div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">Relationship</div>
                    <div className="kv-v">
                      {profile?.emergency_contact?.relationship || 'Not specified'}
                    </div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">Phone Number</div>
                    <div className="kv-v">{profile?.emergency_contact?.phone || 'Not specified'}</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid-2">
              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">Registered Address</h3>
                  </div>
                </div>
                <div className="kv-v">{formatAddress(profile?.addresses?.registered)}</div>
              </div>

              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">Current Address</h3>
                  </div>
                </div>
                <div className="kv-v">{formatAddress(profile?.addresses?.current)}</div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Organization & Employment */}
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
                  <h3 className="h3">Organization &amp; Employment</h3>
                  <div className="mut">Company, position, schedule, and holiday calendar</div>
                </div>
                <StatusBadge variant="info" label={displayCompany} showDot={false} />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">Company &amp; Branch</div>
                  <div className="kv-v">
                    {displayCompany}
                    {profile?.org?.branch ? ` — ${profile.org.branch}` : ''}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Team</div>
                  <div className="kv-v">{profile?.org?.team_name || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Position</div>
                  <div className="kv-v">{profile?.org?.position_name || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Job Level</div>
                  <div className="kv-v">{profile?.org?.job_level || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Supervisor</div>
                  <div className="kv-v">{profile?.employment?.supervisor_name || 'Not specified'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Start Date</div>
                  <div className="kv-v">
                    {profile?.org?.start_date ? formatDate(profile.org.start_date) : '—'}
                    {profile?.org?.tenure_label ? ` (${profile.org.tenure_label})` : ''}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Employment Type</div>
                  <div className="kv-v">
                    {[profile?.employment?.employee_type, profile?.employment?.employment_type]
                      .filter(Boolean)
                      .join(' · ') || 'Not specified'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">Working Hours</div>
                  <div className="kv-v">
                    {profile?.employment?.work_in_time && profile?.employment?.work_out_time
                      ? `${profile.employment.work_in_time} – ${profile.employment.work_out_time}`
                      : 'Not specified'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">Work Location</div>
                  <div className="kv-v">{profile?.org?.location_name || 'Not specified'}</div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">Holiday Calendar</div>
                  <div className="kv-v">{profile?.employment?.calendar_name || 'Not specified'}</div>
                </div>
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">Access Scope &amp; Probation Status</h3>
                </div>
              </div>

              <div className="scope-list">
                {scopeItems.map((item) => (
                  <div key={item.label} className="scope-item">
                    <div>
                      <div className="kv-k">{item.label}</div>
                      <div className="kv-v">{item.value}</div>
                    </div>
                    <StatusBadge variant={item.variant} label={ROLE_LABELS[role] || role} showDot={false} />
                  </div>
                ))}
              </div>

              <h4 className="emp-section-title">Probation Tracking</h4>
              {!isInProbation ? (
                <div className="prob-pass-box">
                  ✓ {profile?.probation?.summary_label || 'Passed Probation'}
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

        {/* Tab 5: Account & Security */}
        {activeTab === 'security' && (
          <div
            id={`${baseId}-panel-security`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-security`}
            className="grid-2"
          >
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">Account Information</h3>
                  <div className="mut">Sign-in credentials and account status</div>
                </div>
                <StatusBadge
                  variant={profile?.account?.email_verified === false ? 'warning' : 'success'}
                  label={profile?.account?.email_verified === false ? 'Pending Verification' : 'Verified'}
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">Username (Company Email)</div>
                  <div className="kv-v">{displayEmail}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Role</div>
                  <div className="kv-v">{ROLE_LABELS[role] || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">Account Status</div>
                  <div className="kv-v">
                    {profile?.account?.is_active === false ? 'Inactive' : 'Active'}
                  </div>
                </div>
              </div>

              <div className="info-note">
                If you notice unusual account activity or need role adjustments, please contact HR
                or Super Admin.
              </div>
            </div>

            <ChangePasswordSection />
          </div>
        )}
      </section>
    </div>
  )
}
