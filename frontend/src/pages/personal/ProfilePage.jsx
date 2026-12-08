import { useState } from 'react'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../../components/common/index.js'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import ChangePasswordSection from './ChangePasswordSection.jsx'
import '../admin/users.css'

const PROFILE_TABS = [
  { id: 'personal', label: 'ข้อมูลส่วนตัว' },
  { id: 'org', label: 'องค์กรและสิทธิ์ 2 บริษัท' },
  { id: 'security', label: 'บัญชีและความปลอดภัย' },
]

/**
 * หน้าข้อมูลของฉัน (อิงจาก profile.html ใน d:\yeswebmanage\mockup\)
 * ข้อมูลส่วนตัวเชิงลึกและเอกสารเข้ารหัสจะเชื่อมต่อเพิ่มเติมใน Feature 3
 */
export default function ProfilePage() {
  const { user, role } = useAuth()
  const [activeTab, setActiveTab] = useState('personal')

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
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setActiveTab('security')}
            >
              เปลี่ยนรหัสผ่าน
            </button>
            <Link to="/my-assets" className="btn btn-secondary btn-sm">
              ดูทรัพย์สินของฉัน →
            </Link>
          </div>
        </div>
      </section>

      {/* Tabbed Workspace (profile.html) */}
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
                  <h3 className="h3">ข้อมูลบัญชีและทะเบียนพนักงาน</h3>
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
                กรุณาติดต่อฝ่าย HR ของบริษัทที่สังกัด (ข้อมูลส่วนตัวเชิงลึกจะเชื่อมต่อใน Feature 3)
              </div>
            </div>

            <div className="sub-card">
              <div className="card-head">
                <div>
                  <h3 className="h3">สถานะบัญชีผู้ใช้งาน</h3>
                  <div className="mut">ความปลอดภัยและการยืนยันตัวตนผ่านระบบ Sanctum SPA</div>
                </div>
                <StatusBadge variant="success" label="ยืนยันอีเมลแล้ว" showDot={false} />
              </div>

              <div className="kv-grid">
                <div className="kv-item">
                  <div className="kv-k">บทบาท (Role)</div>
                  <div className="kv-v">{ROLE_LABELS[role] || '-'}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-k">สถานะการใช้งาน</div>
                  <div className="kv-v">เปิดใช้งาน (Active)</div>
                </div>
              </div>

              <div className="info-note">
                ท่านสามารถเปลี่ยนรหัสผ่านด้วยตนเองได้ในแท็บ <strong>บัญชีและความปลอดภัย</strong>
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

        {activeTab === 'security' && <ChangePasswordSection />}
      </section>
    </div>
  )
}
