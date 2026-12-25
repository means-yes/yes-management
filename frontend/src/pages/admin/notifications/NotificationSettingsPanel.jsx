import { useEffect, useId, useState } from 'react'
import { getNotificationSettings } from '../../../api/notifications.js'
import { listCompanies } from '../../../api/organization.js'
import { ErrorMessage, LoadingState, SelectDropdown, Toast } from '../../../components/common/index.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import NotificationRuleList from './NotificationRuleList.jsx'
import SlackChannelForm from './SlackChannelForm.jsx'
import '../users.css'
import '../settings.css'
import '../notifications.css'

const INITIAL_FILTERS = { search: '', role: '', channel: '', enabled: '' }

/**
 * กติกาหรือการเชื่อมต่อ Slack ของบริษัทที่เลือก · section = 'rules' | 'slack'
 * ใช้ร่วมกันระหว่างหน้าตั้งค่าระบบ (Super admin) และหน้าการแจ้งเตือน (HR และ Admin เฉพาะกติกา)
 */
export default function NotificationSettingsPanel({ section }) {
  const { t } = useLang()
  const companySelectId = useId()
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState('')
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [toast, setToast] = useState('')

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
      <Toast message={toast} onClose={() => setToast('')} />

      <div className="settings-section-head">
        <h2 className="settings-section-title">{t(`notifications.tabs.${section}`)}</h2>
        {companies.length > 1 && (
          <label className="settings-company-picker" htmlFor={companySelectId}>
            <span>{t('notifications.company')}</span>
            <SelectDropdown
              id={companySelectId}
              className="input-control"
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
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

      {companyId ? (
        // key: ผลบันทึกของบริษัทเดิมที่ตอบกลับช้าต้องไม่ทับข้อมูลของบริษัทที่เพิ่งเลือก
        <CompanySettings
          key={companyId}
          companyId={companyId}
          section={section}
          filters={filters}
          onFiltersChange={setFilters}
          onNotify={setToast}
        />
      ) : (
        <LoadingState compact />
      )}
    </div>
  )
}

function CompanySettings({ companyId, section, filters, onFiltersChange, onNotify }) {
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getNotificationSettings(companyId)
      .then((response) => !cancelled && setSettings(response.data))
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [companyId, reloadKey])

  function handleSaved(data, message) {
    setSettings(data)
    onNotify(message)
  }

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
  if (!settings) return <LoadingState compact />

  return section === 'rules' ? (
    <NotificationRuleList
      companyId={companyId}
      settings={settings}
      filters={filters}
      onFiltersChange={onFiltersChange}
      onSaved={handleSaved}
    />
  ) : (
    <SlackChannelForm companyId={companyId} slack={settings.slack} onSaved={handleSaved} onTested={onNotify} />
  )
}
