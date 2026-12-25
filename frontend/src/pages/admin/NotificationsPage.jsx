import { useEffect, useRef, useState } from 'react'
import { listCompanies } from '../../api/organization.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import NotificationHistoryTab from './notifications/NotificationHistoryTab.jsx'
import NotificationSettingsPanel from './notifications/NotificationSettingsPanel.jsx'
import './settings.css'
import './notifications.css'

const TABS = ['history', 'rules']

/** การแจ้งเตือน (Feature 11) · ประวัติ และกติกาของบริษัทตน (HR, Admin) · Super admin ตั้งกติกาและ Slack ที่หน้าตั้งค่าระบบ */
export default function NotificationsPage() {
  const { t } = useLang()
  const { role } = useAuth()
  const showTabs = role !== 'SA'
  const [activeTab, setActiveTab] = useState('history')
  const [companies, setCompanies] = useState([])
  const tabRefs = useRef({})

  useEffect(() => {
    let cancelled = false
    // ใช้เฉพาะตัวกรองและคอลัมน์บริษัทของประวัติ โหลดไม่ได้ประวัติยังแสดงได้
    listCompanies()
      .then((response) => !cancelled && setCompanies(response?.data ?? []))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  function handleTabKeyDown(event, index) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = TABS[(index + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]
    setActiveTab(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="settings-page-stack">
      <section className="card settings-card-stack">
        {showTabs ? (
          <>
            <div className="settings-tabs-bar" role="tablist" aria-label={t('notifications.tabsAria')}>
              {TABS.map((tab, index) => (
                <button
                  key={tab}
                  ref={(el) => {
                    tabRefs.current[tab] = el
                  }}
                  id={`tab-${tab}`}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab}
                  aria-controls={`panel-${tab}`}
                  tabIndex={activeTab === tab ? 0 : -1}
                  className={`settings-tab-btn ${activeTab === tab ? 'settings-tab-btn--active' : ''}`}
                  onClick={() => setActiveTab(tab)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  {t(`notifications.tabs.${tab}`)}
                </button>
              ))}
            </div>

            <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
              {activeTab === 'history' ? (
                <NotificationHistoryTab companies={companies} />
              ) : (
                <NotificationSettingsPanel section="rules" />
              )}
            </div>
          </>
        ) : (
          <NotificationHistoryTab companies={companies} />
        )}
      </section>
    </div>
  )
}
