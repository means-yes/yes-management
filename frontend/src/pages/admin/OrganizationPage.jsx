import { useEffect, useState } from 'react'
import {
  listCompanies,
  listLeadCandidates,
  listOfficeLocations,
  listPositions,
  listTeams,
} from '../../api/organization.js'
import { ErrorMessage, SelectDropdown, Toast } from '../../components/common/index.js'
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
  const [companyFilter, setCompanyFilter] = useState('ALL')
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

  const filteredCompanies =
    companyFilter === 'ALL'
      ? companies
      : companies.filter((c) => String(c.id) === companyFilter)
  const filteredLocations =
    companyFilter === 'ALL'
      ? locations
      : locations.filter((l) => String(l.company_id) === companyFilter)
  const filteredTeams =
    companyFilter === 'ALL'
      ? teams
      : teams.filter((tm) => String(tm.company_id) === companyFilter)
  const filteredPositions =
    companyFilter === 'ALL'
      ? positions
      : positions.filter((p) => String(p.company_id) === companyFilter)

  const tabs = [
    { id: 'company', label: t('organization.tabCompany'), count: filteredCompanies.length },
    // จุด check in (IP สาธารณะ + พิกัด GPS + รัศมี) ที่ Super admin ตั้ง · ถูกลบโดยไม่ตั้งใจใน 9a69104 คืนเมื่อ 15 ธ.ค. 2569
    { id: 'checkin', label: t('organization.tabCheckin'), count: filteredLocations.length },
    { id: 'team', label: t('organization.tabTeam'), count: filteredTeams.length },
    { id: 'position', label: t('organization.tabPosition'), count: filteredPositions.length },
  ]

  const uniqueCompanyCount = new Set(filteredCompanies.map((c) => c.name)).size

  return (
    <div className="page-stack">
      <section className="kpi-grid" aria-label={t('organization.kpiAria')}>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiCompanies')}</div>
          <div className="kpi-val">{filteredCompanies.length}</div>
          <div className="kpi-sub">
            {t('organization.kpiCompaniesSub', { count: uniqueCompanyCount })}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiCheckin')}</div>
          <div className="kpi-val">{filteredLocations.length}</div>
          <div className="kpi-sub">{t('organization.kpiCheckinSub')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiTeams')}</div>
          <div className="kpi-val">{filteredTeams.length}</div>
          <div className="kpi-sub">{t('organization.kpiTeamsSub')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('organization.kpiPositions')}</div>
          <div className="kpi-val">{filteredPositions.length}</div>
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

      <Toast message={successMessage} onClose={() => setSuccessMessage('')} />

      <section className="card card-stack">
        <div className="org-tabs-head">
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
          {companies.length > 0 && (
            <div className="org-company-filter">
              <SelectDropdown
                className="filter-select"
                aria-label={t('organization.colCompany')}
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
              >
                <option value="ALL">{t('common.allCompanies')}</option>
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.label || [c.name, c.branch].filter(Boolean).join(' — ')}
                  </option>
                ))}
              </SelectDropdown>
            </div>
          )}
        </div>

        {activeTab === 'company' && (
          <CompaniesTab companies={filteredCompanies} loading={loading} onChanged={handleDataChanged} />
        )}

        {activeTab === 'checkin' && (
          <CheckinLocationsTab
            key={filteredLocations.length > 0 ? `loc-${companyFilter}-${filteredLocations[0].id}` : `loc-${companyFilter}-empty`}
            companies={companies}
            locations={filteredLocations}
            onChanged={handleDataChanged}
          />
        )}

        {activeTab === 'team' && (
          <TeamsTab
            companies={companies}
            teams={filteredTeams}
            leadCandidates={leadCandidates}
            loading={loading}
            onChanged={handleDataChanged}
          />
        )}

        {activeTab === 'position' && (
          <PositionsTab
            companies={companies}
            positions={filteredPositions}
            loading={loading}
            onChanged={handleDataChanged}
          />
        )}
      </section>
    </div>
  )
}
