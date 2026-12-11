import { useEffect, useState } from 'react'
import {
  listCompanies,
  listLeadCandidates,
  listOfficeLocations,
  listPositions,
  listTeams,
} from '../../api/organization.js'
import { ErrorMessage } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import CheckinLocationsTab from './organization/CheckinLocationsTab.jsx'
import CompaniesTab from './organization/CompaniesTab.jsx'
import PositionsTab from './organization/PositionsTab.jsx'
import TeamsTab from './organization/TeamsTab.jsx'
import './organization.css'
import './users.css'

export default function OrganizationPage() {
  const { t } = useLang()
  const [activeTab, setActiveTab] = useState('company')
  const [companies, setCompanies] = useState([])
  const [locations, setLocations] = useState([])
  const [teams, setTeams] = useState([])
  const [positions, setPositions] = useState([])
  const [leadCandidates, setLeadCandidates] = useState([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      listCompanies(),
      listOfficeLocations(),
      listTeams(),
      listPositions(),
      listLeadCandidates(),
    ])
      .then(([compRes, locRes, teamRes, posRes, leadRes]) => {
        if (cancelled) return
        setCompanies(compRes?.data || [])
        setLocations(locRes?.data || [])
        setTeams(teamRes?.data || [])
        setPositions(posRes?.data || [])
        setLeadCandidates(leadRes?.data || [])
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
    { id: 'company', label: t('organization.tabCompany'), count: companies.length },
    { id: 'checkin', label: t('organization.tabCheckin'), count: locations.length },
    { id: 'team', label: t('organization.tabTeam'), count: teams.length },
    { id: 'position', label: t('organization.tabPosition'), count: positions.length },
  ]

  const uniqueCompanyCount = new Set(companies.map((c) => c.name)).size

  return (
    <div className="page-stack">
      <section className="kpi-grid" aria-label={t('organization.kpiAria')}>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiCompanies')}</div>
          <div className="kpi-val">{companies.length}</div>
          <div className="kpi-sub">
            {t('organization.kpiCompaniesSub', { count: uniqueCompanyCount })}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiCheckin')}</div>
          <div className="kpi-val">{locations.length}</div>
          <div className="kpi-sub">{t('organization.kpiCheckinSub')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiTeams')}</div>
          <div className="kpi-val">{teams.length}</div>
          <div className="kpi-sub">{t('organization.kpiTeamsSub')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiPositions')}</div>
          <div className="kpi-val">{positions.length}</div>
          <div className="kpi-sub">{t('organization.kpiPositionsSub')}</div>
        </div>
      </section>

      {error && (
        <ErrorMessage
          error={error}
          showCode
          onRetry={() => handleDataChanged('')}
          onDismiss={() => setError(null)}
        />
      )}

      {successMessage && (
        <div className="notice-banner--success" role="status">
          <span>{successMessage}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setSuccessMessage('')}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      <section className="card card-stack">
        <div className="tabs-bar" role="tablist" aria-label={t('organization.tabsAria')}>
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
              <span className="tab-count">{tab.count}</span>
            </button>
          ))}
        </div>

        {activeTab === 'company' && (
          <CompaniesTab companies={companies} loading={loading} onChanged={handleDataChanged} />
        )}

        {activeTab === 'checkin' && (
          <CheckinLocationsTab
            key={locations.length > 0 ? `loc-${locations[0].id}` : 'loc-empty'}
            companies={companies}
            locations={locations}
            onChanged={handleDataChanged}
          />
        )}

        {activeTab === 'team' && (
          <TeamsTab
            companies={companies}
            teams={teams}
            leadCandidates={leadCandidates}
            loading={loading}
            onChanged={handleDataChanged}
          />
        )}

        {activeTab === 'position' && (
          <PositionsTab
            companies={companies}
            positions={positions}
            loading={loading}
            onChanged={handleDataChanged}
          />
        )}
      </section>
    </div>
  )
}
