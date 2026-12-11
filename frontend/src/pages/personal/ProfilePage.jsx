import { useEffect, useId, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import {
  formatAddress,
  getMyProfile,
  normalizeEmployeeError,
} from '../../api/employees.js'
import { ErrorMessage, StatusBadge } from '../../components/common/index.js'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import ChangePasswordSection from './ChangePasswordSection.jsx'
import '../admin/users.css'
import '../admin/employees.css'

const PROFILE_TABS = [
  { id: 'personal', label: 'ข้อมูลส่วนตัว' },
  { id: 'contact', label: 'การติดต่อและที่อยู่' },
  { id: 'org', label: 'องค์กรและการจ้างงาน' },
  { id: 'security', label: 'บัญชีและความปลอดภัย' },
]

function getRoleScopeItems(role, companyName) {
  const compLabel = companyName || 'บริษัทที่สังกัด'
  if (role === ROLES.SA) {
    return [
      { label: 'ขอบเขตบริษัท', value: 'ทั้ง 2 บริษัท (ผู้บริหารสูงสุด)', variant: 'info' },
      { label: 'การจัดการพนักงานและบัญชี', value: 'ดู เพิ่ม แก้ไข และกำหนดสิทธิ์ทุกบทบาท', variant: 'success' },
      { label: 'การตั้งค่าระบบและ Audit Log', value: 'เข้าถึงได้เต็มรูปแบบ', variant: 'info' },
    ]
  }
  if (role === ROLES.ADMIN || role === ROLES.HR) {
    return [
      { label: 'ขอบเขตบริษัท', value: `เฉพาะ ${compLabel}`, variant: 'info' },
      { label: 'การจัดการพนักงาน', value: 'ดู เพิ่ม แก้ไข และบันทึกการลาออกในบริษัทตน', variant: 'success' },
      { label: 'การกำหนดบทบาทเริ่มต้น', value: 'Employee และ Lead เท่านั้น', variant: 'neutral' },
    ]
  }
  if (role === ROLES.LEAD) {
    return [
      { label: 'ขอบเขตบริษัท', value: `เฉพาะ ${compLabel}`, variant: 'info' },
      { label: 'รายชื่อพนักงาน', value: 'ดูข้อมูลสมาชิกภายในทีมของตน (อ่านอย่างเดียว)', variant: 'warning' },
      { label: 'ข้อมูลเอกสารลับของทีม', value: 'สงวนสิทธิ์การเข้าถึง', variant: 'neutral' },
    ]
  }
  return [
    { label: 'ขอบเขตบริษัท', value: `สังกัด ${compLabel}`, variant: 'info' },
    { label: 'ข้อมูลส่วนบุคคล', value: 'เข้าถึงได้เฉพาะข้อมูลของตนเอง', variant: 'success' },
    { label: 'หน้าจัดการทะเบียนพนักงาน', value: 'ไม่มีสิทธิ์เข้าถึง', variant: 'neutral' },
  ]
}

export default function ProfilePage() {
  const { user, role } = useAuth()
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions
  const baseId = useId()

  const [activeTab, setActiveTab] = useState('personal')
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
        เปลี่ยนรหัสผ่าน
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
    setRevealNotice(next ? 'แสดงเลขเอกสารชั่วคราวเฉพาะเจ้าของบัญชี' : 'ซ่อนเลขเอกสารแล้ว')
  }

  const displayName = profile?.full_name_th || user?.full_name || '-'
  const displayCode = profile?.employee_code || user?.employee_code || ''
  const displayEmail = profile?.account?.email || user?.email || '-'
  const displayCompany = profile?.org?.company_name || user?.company_name || '-'
  const isForeign = profile?.profile?.nationality_type === 'foreign'
  const isInProbation = Boolean(profile?.probation?.is_in_probation)

  const avatarChar = displayName && displayName !== '-' ? displayName.trim().charAt(0) : 'Y'
  const scopeLabel =
    role === ROLES.SA ? 'สิทธิ์ดูแล: ทั้ง 2 บริษัท' : `สังกัด: ${displayCompany}`

  const nicknameText = [profile?.profile?.nickname_th, profile?.profile?.nickname_en]
    .filter(Boolean)
    .join(' / ')

  const heroSubParts = [
    profile?.full_name_en ? `${profile.full_name_en}${nicknameText ? ` (${nicknameText})` : ''}` : null,
    profile?.org?.position_name || ROLE_LABELS[role] || role,
    profile?.org?.team_name || null,
  ].filter(Boolean)

  const docLabel = isForeign ? 'เลขหนังสือเดินทาง (Passport No.)' : 'เลขประจำตัวประชาชน (13 หลัก)'
  const docValue = revealSensitive
    ? (isForeign ? profile?.sensitive_fields?.passport_no : profile?.sensitive_fields?.national_id) ||
      'ไม่ได้ระบุ'
    : (isForeign
        ? profile?.sensitive_fields?.passport_no_masked
        : profile?.sensitive_fields?.national_id_masked) || 'ไม่ได้ระบุ'

  const licenseValue = revealSensitive
    ? profile?.sensitive_fields?.license_no || 'ไม่ได้ระบุ'
    : profile?.sensitive_fields?.license_no_masked || 'ไม่ได้ระบุ'

  const scopeItems = getRoleScopeItems(role, displayCompany)

  return (
    <div className="page-stack">
      {/* Hero Profile Summary Card (profile.html) */}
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
                  (isInProbation ? 'พนักงานทดลองงาน' : 'บัญชีเปิดใช้งาน')
                }
                showDot={false}
              />
              {profile && (
                <StatusBadge
                  variant={isForeign ? 'warning' : 'neutral'}
                  label={isForeign ? 'พนักงานต่างชาติ · Passport' : 'สัญชาติไทย'}
                  showDot={false}
                />
              )}
            </div>
          </div>
        </div>

        <div className="hero-right">
          <div className="mut">{displayEmail}</div>
          <Link to="/my-assets" className="btn btn-secondary btn-sm">
            ดูทรัพย์สินของฉัน →
          </Link>
        </div>
      </section>

      {error && (
        <ErrorMessage
          title="ไม่สามารถโหลดข้อมูลส่วนตัวได้"
          error={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((prev) => prev + 1)
          }}
          showCode
        />
      )}

      {/* Tabbed Workspace 4 แท็บ (profile.html) */}
      <section className="card card-stack">
        <div className="tabs-bar" role="tablist" aria-label="หมวดข้อมูลของฉัน">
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

        {loading && activeTab !== 'security' && (
          <div className="data-table__state">กำลังโหลดข้อมูลส่วนตัวของท่าน...</div>
        )}

        {/* แท็บ 1: ข้อมูลส่วนตัว */}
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
                  <h3 className="h3">ข้อมูลส่วนบุคคล</h3>
                  <div className="mut">ข้อมูลทะเบียนกลางของพนักงาน · แสดงผลแบบอ่านอย่างเดียว</div>
                </div>
                <StatusBadge
                  variant={isForeign ? 'warning' : 'info'}
                  label={isForeign ? 'ต่างชาติ' : 'สัญชาติไทย'}
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-k">รหัสพนักงาน</div>
                  <div className="kv-v mono">{displayCode || '—'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">สัญชาติ</div>
                  <div className="kv-v">{isForeign ? 'ต่างชาติ (Passport)' : 'ไทย'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ชื่อ–นามสกุล (ภาษาไทย)</div>
                  <div className="kv-v">{displayName}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ชื่อ–นามสกุล (ภาษาอังกฤษ)</div>
                  <div className="kv-v">{profile?.full_name_en || 'ไม่ได้ระบุ'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ชื่อเล่น (ไทย / อังกฤษ)</div>
                  <div className="kv-v">{nicknameText || 'ไม่ได้ระบุ'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">เพศ</div>
                  <div className="kv-v">
                    {profile?.profile?.gender_label || profile?.profile?.gender || 'ไม่ได้ระบุ'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">วันเดือนปีเกิด</div>
                  <div className="kv-v">{profile?.profile?.birth_date || 'ไม่ได้ระบุ'}</div>
                </div>
              </div>

              <div className="info-note">
                พนักงานไม่สามารถแก้ไขข้อมูลส่วนตัวหลักด้วยตนเองได้ หากข้อมูลสะกดผิดหรือมีการเปลี่ยนแปลง
                กรุณาติดต่อฝ่าย HR ของบริษัทที่สังกัด
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">เอกสารยืนยันตัวตน (ข้อมูลอ่อนไหวเข้ารหัส)</h3>
                  <div className="mut">แสดงรูปแบบปกปิดเป็นค่าเริ่มต้นเพื่อคุ้มครองข้อมูลส่วนบุคคล</div>
                </div>
                <StatusBadge variant="success" label="เข้ารหัสแล้ว" showDot={false} />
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
                      {revealSensitive ? 'ซ่อนเลขเอกสาร' : 'แสดงเลขเต็มชั่วคราว'}
                    </button>
                  )}
                </div>

                <div className="sensitive-row">
                  <div>
                    <div className="kv-k">เลขที่ใบขับขี่</div>
                    <div className="mono">{licenseValue}</div>
                  </div>
                  <StatusBadge variant="neutral" label="ข้อมูลอ่อนไหว" showDot={false} />
                </div>
              </div>

              {revealNotice && (
                <div className="mut" role="status" aria-live="polite">
                  {revealNotice}
                </div>
              )}

              {isForeign && (
                <div className="emp-warn-note">
                  <strong>หมายเหตุพนักงานต่างชาติ:</strong> ระบบจัดเก็บเลขหนังสือเดินทางแทนบัตรประจำตัวประชาชน
                  และติดตามรอบการประเมินทดลองงานตามนโยบายของบริษัท
                </div>
              )}

              <div className="info-note">
                ระบบจำกัดสิทธิ์การเข้าถึงเอกสารลับเฉพาะเจ้าของบัญชีและผู้ดูแลที่ได้รับอนุญาต (HR / Admin /
                Super admin) โดยบันทึกประวัติการเข้าถึงลง Audit Log ตามกฎหมายคุ้มครองข้อมูลส่วนบุคคล
              </div>
            </div>
          </div>
        )}

        {/* แท็บ 2: การติดต่อและที่อยู่ */}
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
                    <h3 className="h3">ข้อมูลการติดต่อ</h3>
                    <div className="mut">อีเมลบริษัท เบอร์โทรศัพท์ และช่องทางติดต่อ</div>
                  </div>
                </div>

                <div className="kv-grid">
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">อีเมลบริษัท (เข้าสู่ระบบ)</div>
                    <div className="kv-v">{displayEmail}</div>
                  </div>
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">อีเมลส่วนตัว</div>
                    <div className="kv-v">{profile?.contact?.personal_email || 'ไม่ได้ระบุ'}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">เบอร์โทรศัพท์มือถือ</div>
                    <div className="kv-v">{profile?.contact?.personal_phone || 'ไม่ได้ระบุ'}</div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">เบอร์โทรศัพท์ที่ทำงาน</div>
                    <div className="kv-v">{profile?.contact?.work_phone || 'ไม่ได้ระบุ'}</div>
                  </div>
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">LINE ID</div>
                    <div className="kv-v">{profile?.contact?.line_id || 'ไม่ได้ระบุ'}</div>
                  </div>
                </div>
              </div>

              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">ผู้ติดต่อกรณีฉุกเฉิน</h3>
                    <div className="mut">ข้อมูลบุคคลที่บริษัทสามารถติดต่อได้ในกรณีเร่งด่วน</div>
                  </div>
                  <StatusBadge variant="warning" label="กรณีเร่งด่วน" showDot={false} />
                </div>

                <div className="kv-grid">
                  <div className="kv-item kv-item--full">
                    <div className="kv-k">ชื่อ–นามสกุลผู้ติดต่อฉุกเฉิน</div>
                    <div className="kv-v">
                      {[
                        profile?.emergency_contact?.first_name,
                        profile?.emergency_contact?.last_name,
                      ]
                        .filter(Boolean)
                        .join(' ') || 'ไม่ได้ระบุ'}
                    </div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">ความสัมพันธ์</div>
                    <div className="kv-v">
                      {profile?.emergency_contact?.relationship || 'ไม่ได้ระบุ'}
                    </div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-k">เบอร์โทรศัพท์ติดต่อด่วน</div>
                    <div className="kv-v">{profile?.emergency_contact?.phone || 'ไม่ได้ระบุ'}</div>
                  </div>
                </div>

                <div className="info-note">
                  หากมีการเปลี่ยนแปลงเบอร์โทรศัพท์หรือผู้ติดต่อกรณีฉุกเฉิน กรุณาแจ้งฝ่าย HR เพื่ออัปเดตข้อมูล
                </div>
              </div>
            </div>

            <div className="grid-2">
              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">ที่อยู่ตามทะเบียนบ้าน</h3>
                    <div className="mut">ข้อมูลที่อยู่ตามเอกสารราชการ</div>
                  </div>
                </div>
                <div className="kv-v">{formatAddress(profile?.addresses?.registered)}</div>
              </div>

              <div className="sub-card">
                <div className="card-head">
                  <div>
                    <h3 className="h3">ที่อยู่ปัจจุบัน</h3>
                    <div className="mut">ที่อยู่สำหรับติดต่อหรือจัดส่งเอกสาร</div>
                  </div>
                </div>
                <div className="kv-v">{formatAddress(profile?.addresses?.current)}</div>
              </div>
            </div>
          </div>
        )}

        {/* แท็บ 3: องค์กรและการจ้างงาน */}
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
                  <h3 className="h3">ข้อมูลองค์กรและการจ้างงาน</h3>
                  <div className="mut">สังกัดบริษัท ตำแหน่ง เวลาทำงาน และปฏิทินวันหยุด</div>
                </div>
                <StatusBadge variant="info" label={`สังกัด ${displayCompany}`} showDot={false} />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">บริษัทที่สังกัดและสาขา (1 ใน 2 บริษัท)</div>
                  <div className="kv-v">
                    {displayCompany}
                    {profile?.org?.branch ? ` — ${profile.org.branch}` : ''}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ทีม / สังกัด</div>
                  <div className="kv-v">{profile?.org?.team_name || 'ไม่ได้ระบุ'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ตำแหน่งงาน</div>
                  <div className="kv-v">{profile?.org?.position_name || 'ไม่ได้ระบุ'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ระดับตำแหน่ง</div>
                  <div className="kv-v">{profile?.org?.job_level || 'ไม่ได้ระบุ'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">หัวหน้างาน / ผู้บังคับบัญชา</div>
                  <div className="kv-v">{profile?.employment?.supervisor_name || 'ไม่ได้ระบุ'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">วันเริ่มงานและอายุงาน</div>
                  <div className="kv-v">
                    {profile?.org?.start_date || '—'}
                    {profile?.org?.tenure_label ? ` (${profile.org.tenure_label})` : ''}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ประเภทพนักงาน / การจ้างงาน</div>
                  <div className="kv-v">
                    {[profile?.employment?.employee_type, profile?.employment?.employment_type]
                      .filter(Boolean)
                      .join(' · ') || 'ไม่ได้ระบุ'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">เวลาเข้า–ออกงานรายบุคคล</div>
                  <div className="kv-v">
                    {profile?.employment?.work_in_time && profile?.employment?.work_out_time
                      ? `${profile.employment.work_in_time} – ${profile.employment.work_out_time} น.`
                      : 'ไม่ได้ระบุ'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">สถานที่ทำงาน</div>
                  <div className="kv-v">
                    {profile?.org?.work_place === 'wfh'
                      ? 'Work From Home'
                      : [profile?.org?.company_name, profile?.org?.branch].filter(Boolean).join(' — ') || 'ไม่ได้ระบุ'}
                  </div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">ปฏิทินวันหยุดที่อ้างอิง</div>
                  <div className="kv-v">{profile?.employment?.calendar_name || 'ไม่ได้ระบุ'}</div>
                </div>
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">ขอบเขตสิทธิ์ (2 บริษัท) และสถานะทดลองงาน</h3>
                  <div className="mut">
                    พนักงาน 1 คนสังกัดได้ 1 บริษัท และระบบแยกสิทธิ์ข้อมูลตามบริษัทที่ Backend (ADR-0006)
                  </div>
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

              <h4 className="emp-section-title">สถานะการทดลองงาน (Probation Tracking)</h4>
              {!isInProbation ? (
                <div className="prob-pass-box">
                  ✓ {profile?.probation?.summary_label || 'ผ่านการทดลองงานแล้ว'}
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

        {/* แท็บ 4: บัญชีและความปลอดภัย */}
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
                  <h3 className="h3">ข้อมูลบัญชีผู้ใช้</h3>
                  <div className="mut">ข้อมูลการเข้าสู่ระบบและสถานะบัญชี</div>
                </div>
                <StatusBadge
                  variant={profile?.account?.email_verified === false ? 'warning' : 'success'}
                  label={
                    profile?.account?.email_verified === false
                      ? 'รอยืนยันอีเมล'
                      : 'ยืนยันอีเมลแล้ว'
                  }
                  showDot={false}
                />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">ชื่อผู้ใช้ (อีเมลบริษัท)</div>
                  <div className="kv-v">{displayEmail}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">บทบาท (Role)</div>
                  <div className="kv-v">{ROLE_LABELS[role] || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">สถานะบัญชี</div>
                  <div className="kv-v">
                    {profile?.account?.is_active === false ? 'ปิดการใช้งาน' : 'เปิดใช้งาน'}
                  </div>
                </div>
              </div>

              <div className="info-note">
                หากพบการเข้าใช้งานผิดปกติหรือต้องการปรับสิทธิ์บัญชี กรุณาติดต่อฝ่ายบุคคล (สำหรับ
                Employee/Lead) หรือ Super Admin (CEO)
              </div>
            </div>

            <ChangePasswordSection />
          </div>
        )}
      </section>
    </div>
  )
}
