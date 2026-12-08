import { useEffect, useState } from 'react'
import { listLeaveTypes, listSystemSettings } from '../../api/settings.js'
import { ErrorMessage } from '../../components/common/index.js'
import AuditLogTab from './settings/AuditLogTab.jsx'
import CompanyRulesTab from './settings/CompanyRulesTab.jsx'
import LeaveTypesTab from './settings/LeaveTypesTab.jsx'
import './organization.css'
import './users.css'

/** หน้าตั้งค่าระบบ — Feature 14 (Super admin เท่านั้น) */
export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState('rules')
  const [settings, setSettings] = useState([])
  const [leaveTypes, setLeaveTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([listSystemSettings(), listLeaveTypes()])
      .then(([settingRes, typeRes]) => {
        if (cancelled) return
        setSettings(settingRes?.data || [])
        setLeaveTypes(typeRes?.data || [])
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
  }, [reloadTick])

  function handleDataChanged(message) {
    if (message) setSuccessMessage(message)
    setLoading(true)
    setReloadTick((prev) => prev + 1)
  }

  const tabs = [
    { id: 'rules', label: 'กติกาทั้งบริษัท', count: settings.length },
    { id: 'leave', label: 'ประเภทลา', count: leaveTypes.length },
    { id: 'audit', label: 'ประวัติระบบ' },
  ]

  return (
    <div className="page-stack">
      {error && (
        <ErrorMessage error={error} showCode onRetry={() => handleDataChanged('')} onDismiss={() => setError(null)} />
      )}

      {successMessage && (
        <div className="notice-banner--success" role="status">
          <span>{successMessage}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSuccessMessage('')}>
            ปิด
          </button>
        </div>
      )}

      <section className="card card-stack">
        <div className="tabs-bar" role="tablist" aria-label="หมวดการตั้งค่าระบบ">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`tab-btn ${activeTab === tab.id ? 'tab-btn--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
            </button>
          ))}
        </div>

        {activeTab === 'rules' && (
          <CompanyRulesTab settings={settings} loading={loading} onChanged={handleDataChanged} />
        )}
        {activeTab === 'leave' && (
          <LeaveTypesTab leaveTypes={leaveTypes} loading={loading} onChanged={handleDataChanged} />
        )}
        {activeTab === 'audit' && <AuditLogTab />}
      </section>
    </div>
  )
}
