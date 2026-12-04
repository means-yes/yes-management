import { useEffect, useState } from 'react'
import {
  listCompanies,
  listLeadCandidates,
  listOfficeLocations,
  listPositions,
  listTeams,
} from '../../api/organization.js'
import { ErrorMessage } from '../../components/common/index.js'
import CheckinLocationsTab from './organization/CheckinLocationsTab.jsx'
import CompaniesTab from './organization/CompaniesTab.jsx'
import PositionsTab from './organization/PositionsTab.jsx'
import TeamsTab from './organization/TeamsTab.jsx'
import './organization.css'
import './users.css'

/**
 * หน้าจัดการโครงสร้างองค์กร — Feature 2 (จำกัดสิทธิ์เฉพาะ Super Admin ตาม ADR-0006)
 * อิงโครงสร้างจาก d:\yeswebmanage\mockup\organization.html
 */
export default function OrganizationPage() {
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
    { id: 'company', label: 'บริษัทและสาขา', count: companies.length },
    { id: 'checkin', label: 'จุด Check-in (IP + GPS)', count: locations.length },
    { id: 'team', label: 'ทีมและ Team Lead', count: teams.length },
    { id: 'position', label: 'ตำแหน่งงาน', count: positions.length },
  ]

  const uniqueCompanyCount = new Set(companies.map((c) => c.name)).size

  return (
    <div className="page-stack">
      {/* KPI Strip 4 การ์ด (organization.html) */}
      <section className="kpi-grid" aria-label="สรุปโครงสร้างองค์กร">
        <div className="kpi">
          <div className="kpi-label">บริษัท / สาขาทั้งหมด</div>
          <div className="kpi-val">{companies.length}</div>
          <div className="kpi-sub">ครอบคลุม {uniqueCompanyCount} บริษัท (Auto-fill ฟอร์มพนักงาน)</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">จุด Check-in (IP + GPS)</div>
          <div className="kpi-val">{locations.length}</div>
          <div className="kpi-sub">ตรวจ IP สาธารณะ + พิกัด GPS + รัศมี</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">สังกัด / ทีม</div>
          <div className="kpi-val">{teams.length}</div>
          <div className="kpi-sub">ใช้ตรวจลาซ้อนและขอบเขตของ Lead</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">ตำแหน่งงาน</div>
          <div className="kpi-val">{positions.length}</div>
          <div className="kpi-sub">แยกตามบริษัทและป้องกันชื่อซ้ำ</div>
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
            ปิด
          </button>
        </div>
      )}

      {/* Main Tabbed Workspace Card (organization.html) */}
      <section className="card card-stack">
        <div className="tabs-bar" role="tablist" aria-label="หมวดข้อมูลโครงสร้างองค์กร">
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
          <CompaniesTab
            companies={companies}
            loading={loading}
            onChanged={handleDataChanged}
          />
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
