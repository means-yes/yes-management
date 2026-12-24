import { useEffect, useRef, useState } from 'react'
import { listCompanies } from '../../api/organization.js'
import { getNotificationSettings } from '../../api/notifications.js'
import { ErrorMessage, LoadingState, SelectDropdown, Toast } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import NotificationHistoryTab from './notifications/NotificationHistoryTab.jsx'
import NotificationRuleList from './notifications/NotificationRuleList.jsx'
import SlackChannelForm from './notifications/SlackChannelForm.jsx'
import './settings.css'
import './notifications.css'

/** การแจ้งเตือน (Feature 11) · ประวัติ กติกา และการเชื่อมต่อ Slack (แท็บ Slack เฉพาะ Super admin เพราะมี token) */
export default function NotificationsPage() {
  const { t } = useLang()
  const { role } = useAuth()
  const tabs = role === 'SA' ? ['history', 'rules', 'slack'] : ['history', 'rules']
  const [activeTab, setActiveTab] = useState('history')
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState('')
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [toast, setToast] = useState('')
  const tabRefs = useRef({})

  useEffect(() => {
    let cancelled = false
    listCompanies()
      .then((response) => {
        if (cancelled) return
        const items = response?.data ?? []
        setCompanies(items)
        setCompanyId((prev) => prev || String(items[0]?.id ?? ''))
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  useEffect(() => {
    if (!companyId) return undefined
    let cancelled = false
    getNotificationSettings(companyId)
      .then((response) => !cancelled && setSettings(response.data))
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [companyId, reloadKey])

  function handleTabKeyDown(event, index) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    setActiveTab(next)
    tabRefs.current[next]?.focus()
  }

  function handleSaved(data, message) {
    setSettings(data)
    setToast(message)
  }

  function renderSettings() {
    if (error) {
      return (
        <ErrorMessage
          error={error}
          onRetry={() => {
            setError(null)
            setReloadKey((prev) => prev + 1)
          }}
        />
      )
    }
    return (
      <div className="settings-card-stack">
        <div className="settings-section-head">
          <h2 className="settings-section-title">{t(`notifications.tabs.${activeTab}`)}</h2>
          {companies.length > 1 && (
            <label className="settings-company-picker" htmlFor="notification-company">
              <span>{t('notifications.company')}</span>
              <SelectDropdown
                id="notification-company"
                className="input-control"
                value={companyId}
                onChange={(event) => {
                  if (event.target.value === companyId) return
                  setSettings(null)
                  setCompanyId(event.target.value)
                }}
              >
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </SelectDropdown>
            </label>
          )}
        </div>
        {!settings ? (
          <LoadingState compact />
        ) : activeTab === 'rules' ? (
          <NotificationRuleList companyId={companyId} settings={settings} onSaved={handleSaved} />
        ) : (
          <SlackChannelForm
            key={companyId}
            companyId={companyId}
            slack={settings.slack}
            onSaved={handleSaved}
            onTested={setToast}
          />
        )}
      </div>
    )
  }

  return (
    <div className="settings-page-stack">
      <Toast message={toast} onClose={() => setToast('')} />

      <section className="card settings-card-stack">
        <div className="settings-tabs-bar" role="tablist" aria-label={t('notifications.tabsAria')}>
          {tabs.map((tab, index) => (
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
          {activeTab === 'history' ? <NotificationHistoryTab companies={companies} /> : renderSettings()}
        </div>
      </section>
    </div>
  )
}
