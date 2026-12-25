import { useRef, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import CompanyRulesTab from './settings/CompanyRulesTab.jsx'
import LeaveTypesTab from './settings/LeaveTypesTab.jsx'
import NotificationRulesTab from './settings/NotificationRulesTab.jsx'
import PermissionMatrixTab from './settings/PermissionMatrixTab.jsx'
import './settings.css'

const TAB_KEYS = [
  { id: 'rules', labelKey: 'settings.tabRules' },
  { id: 'leave', labelKey: 'settings.tabLeave' },
  { id: 'perm', labelKey: 'settings.tabPerm' },
  // ถูกลบโดยไม่ตั้งใจใน 9a69104 คืนเมื่อ 15 ธ.ค. 2569
  { id: 'notify', labelKey: 'settings.tabNotify' },
]

export default function SettingsPage() {
  const { t } = useLang()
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
        ? (index + 1) % TAB_KEYS.length
        : (index - 1 + TAB_KEYS.length) % TAB_KEYS.length
    const nextTab = TAB_KEYS[nextIndex]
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
            aria-label={t('common.close')}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      <section className="card settings-card-stack">
        <div className="settings-tabs-bar" role="tablist" aria-label={t('settings.tabsAria')}>
          {TAB_KEYS.map((tab, index) => {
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
                {t(tab.labelKey)}
              </button>
            )
          })}
        </div>

        <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
          {activeTab === 'rules' && <CompanyRulesTab onSuccess={setSuccessMessage} />}
          {activeTab === 'leave' && <LeaveTypesTab onSuccess={setSuccessMessage} />}
          {activeTab === 'perm' && <PermissionMatrixTab onSuccess={setSuccessMessage} />}
          {activeTab === 'notify' && <NotificationRulesTab />}
        </div>
      </section>
    </div>
  )
}
