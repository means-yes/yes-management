import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getOrganizationChart } from '../../api/orgChart.js'
import { useLang } from '../../contexts/languageContextValue.js'
import '../../pages/personal/orgChart.css'

/**
 * การ์ดสรุปโครงสร้างองค์กรขนาดกะทัดรัดสำหรับหน้า Admin Dashboard
 * โหลดแยกจาก API Dashboard หลัก เพื่อไม่ให้ชะลอ KPI และไม่ทำให้หน้า Dashboard พังหากโหลดไม่สำเร็จ
 */
export default function OrgChartSummaryCard({ companyId = '' }) {
  const { t } = useLang()
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    let cancelled = false
    getOrganizationChart({ company_id: companyId || '' })
      .then((res) => {
        if (!cancelled && res) setSummary(res)
      })
      .catch(() => {
        if (!cancelled) setSummary(null)
      })
    return () => {
      cancelled = true
    }
  }, [companyId])

  if (!summary) return null

  const { total_active = 0, teams_count = 0, unassigned_count = 0 } = summary.summary || {}
  const teams = (summary.teams || []).slice(0, 6)

  return (
    <section className="dash-card" aria-label={t('orgChart.summaryTitle')}>
      <div className="dash-card__head">
        <div>
          <h2 className="dash-card__title">{t('orgChart.summaryTitle')}</h2>
          <p className="dash-muted">{t('orgChart.summarySub')}</p>
        </div>
        <Link to="/org-chart" className="dash-btn dash-btn--secondary dash-btn--sm">
          {t('orgChart.summaryViewAll')} →
        </Link>
      </div>

      <div className="orgc-sum-grid">
        <div className="orgc-sum-stat">
          <div className="orgc-sum-stat__label">{t('orgChart.summaryTotal')}</div>
          <div className="orgc-sum-stat__val">{t('orgChart.peopleCount', { count: total_active })}</div>
        </div>
        <div className="orgc-sum-stat">
          <div className="orgc-sum-stat__label">{t('orgChart.summaryTeams')}</div>
          <div className="orgc-sum-stat__val">{teams_count}</div>
        </div>
        <div className="orgc-sum-stat">
          <div className="orgc-sum-stat__label">{t('orgChart.summaryUnassigned')}</div>
          <div className="orgc-sum-stat__val">{t('orgChart.peopleCount', { count: unassigned_count })}</div>
        </div>
      </div>

      {teams.length > 0 ? (
        <div className="orgc-sum-teams" aria-label={t('orgChart.summaryTeamTop')}>
          {teams.map((team) => (
            <span key={team.id} className="orgc-sum-chip">
              <span>{team.name}</span>
              <span className="orgc-sum-chip__count">{team.members_count ?? team.members?.length ?? 0}</span>
            </span>
          ))}
        </div>
      ) : (
        <p className="dash-muted">{t('orgChart.summaryEmpty')}</p>
      )}
    </section>
  )
}
