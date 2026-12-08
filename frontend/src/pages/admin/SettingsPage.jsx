import { useRef, useState } from 'react'
import CompanyRulesTab from './settings/CompanyRulesTab.jsx'
import LeaveTypesTab from './settings/LeaveTypesTab.jsx'
import NotificationRulesTab from './settings/NotificationRulesTab.jsx'
import PermissionMatrixTab from './settings/PermissionMatrixTab.jsx'
import './settings.css'

const TABS = [
  { id: 'rules', label: 'กติกาเวลาทำงาน & กติกาบริษัท' },
  { id: 'leave', label: 'ประเภทการลา & กติกาวันลา' },
  { id: 'perm', label: 'ตารางสิทธิ์ตาม Role' },
  { id: 'notify', label: 'กติกาการแจ้งเตือน & ช่องทาง' },
]

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState('rules')
  const [successMessage, setSuccessMessage] = useState('')
  const tabRefs = useRef({})

  function handleTabChange(nextId) {
    setActiveTab(nextId)
    setSuccessMessage('')
  }

  function handleTabKeyDown(event, index) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const nextIndex =
      event.key === 'ArrowRight'
        ? (index + 1) % TABS.length
        : (index - 1 + TABS.length) % TABS.length
    const nextTab = TABS[nextIndex]
    handleTabChange(nextTab.id)
    tabRefs.current[nextTab.id]?.focus()
  }

  return (
    <div className="settings-page-stack">
      {successMessage && (
        <div className="settings-notice--success" role="status" aria-live="polite">
          <span>{successMessage}</span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSuccessMessage('')}
            aria-label="ปิดข้อความแจ้งผลสำเร็จ"
          >
            ปิด
          </button>
        </div>
      )}

      <section className="card settings-card-stack">
        <div className="settings-tabs-bar" role="tablist" aria-label="หมวดหมู่การตั้งค่าระบบ">
          {TABS.map((tab, index) => {
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el
                }}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`panel-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                className={`settings-tab-btn ${isActive ? 'settings-tab-btn--active' : ''}`}
                onClick={() => handleTabChange(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
        >
          {activeTab === 'rules' && <CompanyRulesTab onSuccess={setSuccessMessage} />}
          {activeTab === 'leave' && <LeaveTypesTab onSuccess={setSuccessMessage} />}
          {activeTab === 'perm' && <PermissionMatrixTab />}
          {activeTab === 'notify' && <NotificationRulesTab />}
        </div>
      </section>
    </div>
  )
}
