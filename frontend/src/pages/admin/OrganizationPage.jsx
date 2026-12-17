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

// ตัวกรองของแท็บทีมและแท็บตำแหน่ง (17 ธ.ค. 2569) · กรองฝั่งหน้าจอจากข้อมูลที่โหลดมาแล้ว
// (ข้อมูลองค์กรมีไม่กี่สิบแถว) และใช้ร่วมกับตัวกรองบริษัทด้านบน · ค่า 'ALL' = ไม่กรองตัวเลือกนั้น
// แท็บบริษัทและแท็บจุด Check-in มีรายการน้อย จึงใช้แค่ตัวกรองบริษัท (ผู้ใช้กำหนด 17 ธ.ค. 2569)
const EMPTY_TAB_FILTERS = {
  team: { q: '', lead: 'ALL', members: 'ALL' },
  position: { q: '', usage: 'ALL' },
}

function matchesQuery(query, values) {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return values.some((value) => String(value ?? '').toLowerCase().includes(needle))
}

function matchesCount(mode, count) {
  if (mode === 'HAS') return (count ?? 0) > 0
  if (mode === 'NONE') return (count ?? 0) === 0
  return true
}

function hasActiveFilter(tabId, filter) {
  return Object.entries(filter).some(([field, value]) => value !== EMPTY_TAB_FILTERS[tabId][field])
}

export default function OrganizationPage() {
  const { t } = useLang()
  const [activeTab, setActiveTab] = useState('company')
  const [companyFilter, setCompanyFilter] = useState('ALL')
  const [tabFilters, setTabFilters] = useState(EMPTY_TAB_FILTERS)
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

  function updateTabFilter(tabId, field, value) {
    setTabFilters((prev) => ({ ...prev, [tabId]: { ...prev[tabId], [field]: value } }))
  }

  function clearTabFilter(tabId) {
    setTabFilters((prev) => ({ ...prev, [tabId]: EMPTY_TAB_FILTERS[tabId] }))
  }

  const inCompany = (companyId) => companyFilter === 'ALL' || String(companyId) === companyFilter
  const { team: fTeam, position: fPosition } = tabFilters

  const filteredCompanies = companies.filter((c) => inCompany(c.id))
  const filteredLocations = locations.filter((l) => inCompany(l.company_id))
  const filteredTeams = teams.filter(
    (tm) =>
      inCompany(tm.company_id) &&
      matchesQuery(fTeam.q, [tm.name, tm.company_label, tm.lead_name]) &&
      (fTeam.lead === 'ALL' || (fTeam.lead === 'HAS') === Boolean(tm.lead_employee_id)) &&
      matchesCount(fTeam.members, tm.members_count),
  )
  const filteredPositions = positions.filter(
    (p) =>
      inCompany(p.company_id) &&
      matchesQuery(fPosition.q, [p.name, p.company_label]) &&
      matchesCount(fPosition.usage, p.employees_count),
  )

  // ส่งให้แท็บแสดงแถบตัวกรองในแถวเดียวกับปุ่มเพิ่ม · กรองอยู่แล้วไม่พบรายการ ให้บอกว่าไม่ตรงตัวกรอง
  // ไม่ใช่ "ยังไม่มีข้อมูลในระบบ"
  function filterPropsFor(tabId) {
    const isFiltered = hasActiveFilter(tabId, tabFilters[tabId])
    return {
      filter: tabFilters[tabId],
      isFiltered,
      onFilterChange: (field, value) => updateTabFilter(tabId, field, value),
      onFilterClear: () => clearTabFilter(tabId),
      emptyMessage: isFiltered || companyFilter !== 'ALL' ? t('organization.emptyFiltered') : undefined,
    }
  }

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
            {...filterPropsFor('team')}
          />
        )}

        {activeTab === 'position' && (
          <PositionsTab
            companies={companies}
            positions={filteredPositions}
            loading={loading}
            onChanged={handleDataChanged}
            {...filterPropsFor('position')}
          />
        )}
      </section>
    </div>
  )
}
