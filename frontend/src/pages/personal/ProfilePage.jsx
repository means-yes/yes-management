import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { StatusBadge } from '../../components/common/index.js'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import ChangePasswordSection from './ChangePasswordSection.jsx'
import '../admin/users.css'

const PROFILE_TABS = [
  { id: 'personal', label: 'ข้อมูลส่วนตัว' },
  { id: 'contact', label: 'การติดต่อและที่อยู่' },
  { id: 'org', label: 'องค์กรและสิทธิ์ 2 บริษัท' },
  { id: 'security', label: 'บัญชีและความปลอดภัย' },
]

/**
 * หน้าข้อมูลของฉัน (อิงจาก profile.html ใน d:\yeswebmanage\mockup\)
 * ข้อมูลส่วนตัวเชิงลึก การติดต่อ/ที่อยู่ และเอกสารเข้ารหัสจะเชื่อมต่อข้อมูลจริงใน Feature 3
 */
export default function ProfilePage() {
  const { user, role } = useAuth()
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions
  const [activeTab, setActiveTab] = useState('personal')

  useEffect(() => {
    if (!setHeaderActions) return undefined
    setHeaderActions(
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => setActiveTab('security')}
      >
        เปลี่ยนรหัสผ่าน
      </button>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions])

  const avatarChar = user?.full_name ? user.full_name.trim().charAt(0) : 'Y'
  const scopeLabel =
    role === ROLES.SA ? 'ดูแลทั้ง 2 บริษัท' : `สังกัด ${user?.company_name || 'บริษัทของตน'}`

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
              <h2 className="hero-name">{user?.full_name || '-'}</h2>
              {user?.employee_code && (
                <StatusBadge variant="neutral" label={user.employee_code} showDot={false} />
              )}
            </div>
            <div className="hero-sub">
              {ROLE_LABELS[role] || role} · {user?.company_name || '-'}
            </div>
            <div className="hero-badges">
              <StatusBadge variant="info" label={scopeLabel} showDot={false} />
              <StatusBadge variant="success" label="บัญชีเปิดใช้งาน" showDot={false} />
            </div>
          </div>
        </div>

        <div className="hero-right">
          <div className="mut">{user?.email || '-'}</div>
          <Link to="/my-assets" className="btn btn-secondary btn-sm">
            ดูทรัพย์สินของฉัน →
          </Link>
        </div>
      </section>

      {/* Tabbed Workspace 4 แท็บ (profile.html) */}
      <section className="card card-stack">
        <div className="tabs-bar" role="tablist" aria-label="หมวดข้อมูลของฉัน">
          {PROFILE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`tab-btn ${activeTab === tab.id ? 'tab-btn--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'personal' && (
          <div className="grid-2">
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">ข้อมูลส่วนบุคคล</h3>
                  <div className="mut">ข้อมูลทะเบียนกลางของพนักงาน · แสดงผลแบบอ่านอย่างเดียว</div>
                </div>
                <StatusBadge variant="info" label="อ่านอย่างเดียว" showDot={false} />
              </div>

              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-k">รหัสพนักงาน</div>
                  <div className="kv-v mono">{user?.employee_code || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">ชื่อ-นามสกุล</div>
                  <div className="kv-v">{user?.full_name || '-'}</div>
                </div>
                <div className="kv-item kv-item--full">
                  <div className="kv-k">อีเมลบริษัท (ชื่อผู้ใช้เข้าสู่ระบบ)</div>
                  <div className="kv-v">{user?.email || '-'}</div>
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
                  <div className="mut">
                    ระบบเข้ารหัสข้อมูลก่อนจัดเก็บ และจะเชื่อมต่อข้อมูลเต็มรูปแบบใน Feature 3
                  </div>
                </div>
                <StatusBadge variant="success" label="เข้ารหัสแล้ว" showDot={false} />
              </div>

              <div className="info-note">
                ข้อมูลเลขประจำตัวประชาชน / หนังสือเดินทาง และเลขที่ใบขับขี่ จะดึงจาก API ข้อมูลพนักงาน
                (`GET /api/v1/me/profile`) ใน Feature 3 โดยจำกัดสิทธิ์ผู้เข้าถึงตามกฎหมายคุ้มครองข้อมูลส่วนบุคคล
              </div>
            </div>
          </div>
        )}

        {activeTab === 'contact' && (
          <div className="grid-2">
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">ข้อมูลการติดต่อสำนักงานและส่วนตัว</h3>
                  <div className="mut">อีเมลบริษัท เบอร์โทรศัพท์ และช่องทางติดต่อ</div>
                </div>
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">อีเมลบริษัท</div>
                  <div className="kv-v">{user?.email || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">เบอร์ติดต่อที่ทำงาน</div>
                  <div className="kv-v">-</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">เบอร์มือถือส่วนตัว</div>
                  <div className="kv-v">-</div>
                </div>
              </div>

              <div className="info-note">
                ข้อมูลการติดต่อส่วนตัวและผู้ติดต่อกรณีฉุกเฉินจะเชื่อมต่ออัตโนมัติเมื่อเปิดใช้งาน API Feature 3
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">ที่อยู่ตามทะเบียนบ้านและที่อยู่ปัจจุบัน</h3>
                  <div className="mut">แสดงผลแบบอ่านอย่างเดียว หากย้ายที่อยู่กรุณาแจ้งฝ่าย HR</div>
                </div>
              </div>

              <div className="info-note">
                รอเชื่อมต่อข้อมูลที่อยู่จากทะเบียนพนักงานใน Feature 3 (`GET /api/v1/me/profile`)
              </div>
            </div>
          </div>
        )}

        {activeTab === 'org' && (
          <div className="sub-card">
            <div className="card-head">
              <div>
                <h3 className="h3">สังกัดองค์กรและขอบเขตสิทธิ์ 2 บริษัท</h3>
                <div className="mut">
                  พนักงาน 1 คนสังกัดได้ 1 บริษัท และระบบแยกสิทธิ์ข้อมูลตามบริษัทที่ Backend (ADR-0006)
                </div>
              </div>
              <StatusBadge variant="info" label={user?.company_name || '-'} showDot={false} />
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-k">บริษัทที่สังกัด</div>
                <div className="kv-v">{user?.company_name || '-'}</div>
              </div>
              <div className="kv-item">
                <div className="kv-k">ขอบเขตการเข้าถึงข้อมูล</div>
                <div className="kv-v">{scopeLabel}</div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'security' && (
          <div className="grid-2">
            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">ข้อมูลบัญชีผู้ใช้</h3>
                  <div className="mut">ข้อมูลการเข้าสู่ระบบและสถานะบัญชี</div>
                </div>
                <StatusBadge variant="success" label="ยืนยันอีเมลแล้ว" showDot={false} />
              </div>

              <div className="kv-grid">
                <div className="kv-item kv-item--full">
                  <div className="kv-k">ชื่อผู้ใช้ (อีเมลบริษัท)</div>
                  <div className="kv-v">{user?.email || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">บทบาท (Role)</div>
                  <div className="kv-v">{ROLE_LABELS[role] || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">สถานะบัญชี</div>
                  <div className="kv-v">เปิดใช้งาน</div>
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
