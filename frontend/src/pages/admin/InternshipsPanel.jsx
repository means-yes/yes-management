import { useEffect, useId, useMemo, useState } from 'react'
import { listInternships, normalizeProbationError } from '../../api/probation.js'
import { listCompanies } from '../../api/organization.js'
import { DataTable, EmployeeAvatar, ErrorMessage, SelectDropdown, StatusBadge } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatEmployeeDisplayName, matchesEmployeeSearch } from '../../utils/employeeName.js'
import { formatDate } from '../attendanceFormat.js'
import InternshipEditDialog from './InternshipEditDialog.jsx'
import './employees.css'
import './probation.css'

const PER_PAGE = 10
const STATE_VARIANTS = { in_progress: 'info', due_soon: 'warning', overdue: 'danger' }

// แถบความคืบหน้าแบบเดียวกับพนักงานทดลองงาน (ผ่านไปกี่วัน / ทั้งหมด พร้อมหมุดวันแจ้งเตือน)
function calcProgressPercent(elapsed, total) {
  if (!total || total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((elapsed / total) * 100)))
}

function calcAlertPinPercent(total, alertDays) {
  if (!total || total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round(((total - (alertDays || 0)) / total) * 100)))
}

/**
 * นักศึกษาฝึกงานในหน้าทดลองงาน แยกจากพนักงานทดลองงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN19)
 * ข้อมูลมาจาก GET /v1/probations/internships ที่คำนวณสถานะตามวันนี้และกติกาของบริษัท (ไม่ใช่ตาราง PROBATION)
 * แก้ช่วงฝึกงานรายคนได้ที่ปุ่มแก้ไข (22 ธ.ค. 2569 · InternshipEditDialog) · แปลงประเภทหรือบันทึกสิ้นสุดการจ้างทำที่หน้ารายชื่อพนักงาน
 */
export default function InternshipsPanel() {
  const { user, role } = useAuth()
  const { t, lang } = useLang()
  const isSuperAdmin = role === 'SA'
  const companySelectId = useId()
  const statusSelectId = useId()

  const [companyId, setCompanyId] = useState('')
  const [companies, setCompanies] = useState([])
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)

  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState({ counts: { all: 0, in_progress: 0, due_soon: 0, overdue: 0 }, rules: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!isSuperAdmin) return undefined
    let cancelled = false
    listCompanies()
      .then((res) => {
        if (!cancelled) setCompanies(Array.isArray(res?.data) ? res.data : [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isSuperAdmin])

  const effectiveCompanyId = isSuperAdmin ? companyId : user?.company_id ? String(user.company_id) : ''

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const res = await listInternships({ company_id: effectiveCompanyId })
        if (cancelled) return
        setRows(Array.isArray(res?.data) ? res.data : [])
        setMeta({ counts: res?.meta?.counts || { all: 0, in_progress: 0, due_soon: 0, overdue: 0 }, rules: res?.meta?.rules || null })
      } catch (err) {
        if (!cancelled) setError(normalizeProbationError(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [effectiveCompanyId, reloadKey])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (status && row.state !== status) return false
      if (!q) return true
      // ชื่อทั้งไทยและอังกฤษ ชื่อเล่น รหัสพนักงาน ทีม และอีเมล (test-plan NS2)
      return matchesEmployeeSearch(q, row, [row.employee_code, row.team_name, row.email])
    })
  }, [rows, status, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
  const safePage = Math.min(page, totalPages)
  const pageRows = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE)

  const stateLabel = (state) =>
    t(`probation.internships.${state === 'due_soon' ? 'stateDueSoon' : state === 'overdue' ? 'stateOverdue' : 'stateInProgress'}`)

  const columns = [
    {
      key: 'employee',
      label: t('probation.internships.colEmployee'),
      render: (row) => (
        <div className="person-cell">
          <EmployeeAvatar code={row.employee_code} name={formatEmployeeDisplayName(row, lang)} />
          <div className="emp-cell-stack">
            <div className="emp-cell-row">
              <span className="mono">{row.employee_code}</span>
              <span className="emp-cell-title">{formatEmployeeDisplayName(row, lang)}</span>
            </div>
            {/* ใต้ชื่อ: นักศึกษาฝึกงาน (Intern) */}
            <span className="intern-tag">{t('common.internLabel')}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'team',
      label: t('probation.internships.colTeam'),
      render: (row) => (
        <div className="emp-cell-stack">
          <span className="emp-cell-title">{row.company_label || '-'}</span>
          <span className="emp-cell-sub">{row.team_name || '-'}</span>
        </div>
      ),
    },
    { key: 'position', label: t('probation.internships.colPosition'), render: (row) => row.position_name || '-' },
    { key: 'type', label: t('probation.internships.colEmploymentType'), render: (row) => row.employment_type_label || '-' },
    {
      key: 'period',
      label: t('probation.internships.colPeriod'),
      render: (row) => (
        <div className="emp-cell-stack">
          <span>
            {row.start_date ? formatDate(row.start_date) : '-'} –{' '}
            {row.end_date ? formatDate(row.end_date) : row.end_date_unknown ? t('employees.internshipEnd.unknown') : '-'}
          </span>
          {row.total_days != null && <span className="emp-cell-sub">{t('probation.internships.totalDays', { count: row.total_days })}</span>}
          {row.end_date_calculated && <span className="emp-cell-sub">{t('probation.internships.endCalculated')}</span>}
        </div>
      ),
    },
    { key: 'alert', label: t('probation.internships.colAlertDate'), render: (row) => (row.alert_date ? formatDate(row.alert_date) : '-') },
    {
      key: 'progress',
      label: t('probation.internships.colProgress'),
      render: (row) => {
        if (row.total_days == null) return '-'
        const pct = calcProgressPercent(row.days_elapsed, row.total_days)
        const pinPct = calcAlertPinPercent(row.total_days, row.alert_days)
        const due = row.state === 'due_soon' || row.state === 'overdue'
        return (
          <div className="prb-progress-wrap">
            <div
              className="prb-progress-track"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('probation.internships.progressAria', {
                name: row.full_name_th || row.employee_code,
                elapsed: row.days_elapsed,
                total: row.total_days,
              })}
            >
              <div className={`prb-progress-fill ${due ? 'prb-progress-fill--due' : ''}`} style={{ width: `${pct}%` }} />
              {pinPct > 0 && pinPct < 100 && (
                <span
                  className="prb-progress-pin"
                  style={{ left: `${pinPct}%` }}
                  title={t('probation.internships.alertPinTitle', { days: row.alert_days })}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="prb-progress-text">
              <span>{t('probation.internships.daysFraction', { elapsed: row.days_elapsed, total: row.total_days })}</span>
              <span className={due ? 'prb-progress-left--due' : ''}>
                {row.state === 'overdue'
                  ? t('probation.internships.overdueBy', { count: row.days_overdue })
                  : t('probation.internships.daysLeft', { count: row.days_left ?? 0 })}
              </span>
            </div>
          </div>
        )
      },
    },
    {
      key: 'state',
      label: t('probation.internships.colState'),
      render: (row) => <StatusBadge variant={STATE_VARIANTS[row.state] || 'neutral'} label={stateLabel(row.state)} />,
    },
    // แก้ช่วงฝึกงานรายคน (ผู้ใช้สั่ง 22 ธ.ค. 2569) · หน้านี้เปิดให้เฉพาะ SA, Admin, HR ซึ่งแก้ได้ทุกคน (Backend ตรวจบริษัทซ้ำ)
    {
      key: 'actions',
      label: t('probation.internships.colActions'),
      render: (row) => (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(row)}>
          {t('probation.internships.editBtn')}
        </button>
      ),
    },
  ]

  const rules = meta.rules
  const counts = meta.counts
  const totalAlerts = (counts.due_soon || 0) + (counts.overdue || 0)
  const alertDescParts = [
    counts.overdue > 0 && t('probation.internships.alertDescOverdue', { count: counts.overdue }),
    counts.due_soon > 0 && t('probation.internships.alertDescDue', { count: counts.due_soon }),
  ].filter(Boolean)

  return (
    <section className="prb-page" aria-label={t('probation.internships.pageAria')}>
      {totalAlerts > 0 ? (
        <div
          className="prb-alert-banner"
          role="region"
          aria-label={t('probation.internships.alertTitle')}
        >
          <div className="prb-alert-banner__body">
            <h2 className="prb-alert-banner__title">
              {t('probation.internships.alertTitle')}
            </h2>
            <p className="prb-alert-banner__desc">{alertDescParts.join(' · ')}</p>
          </div>
          <div className="prb-alert-banner__actions">
            <StatusBadge
              variant="danger"
              label={t('probation.internships.peopleCount', { count: totalAlerts })}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setStatus(counts.overdue > 0 ? 'overdue' : 'due_soon')
                setPage(1)
              }}
            >
              {t('probation.internships.viewDueBtn')}
            </button>
          </div>
        </div>
      ) : (
        <div
          className="prb-alert-banner prb-alert-banner--clear"
          role="region"
          aria-label={t('probation.internships.alertClearTitle')}
        >
          <div className="prb-alert-banner__body">
            <h2 className="prb-alert-banner__title">
              {t('probation.internships.alertClearTitle')}
            </h2>
            <p className="prb-alert-banner__desc">
              {t('probation.internships.alertClearDesc')}
            </p>
          </div>
          <StatusBadge variant="success" label={t('probation.internships.alertClearBadge')} />
        </div>
      )}

      {(rules?.internship_days || effectiveCompanyId) && (
        <p className="mut" style={{ margin: 0 }}>
          {rules?.internship_days
            ? t('probation.internships.rulesHint', { days: rules.internship_days, alert: rules.internship_alert_days ?? '-' })
            : t('probation.internships.rulesMissing')}
        </p>
      )}

      <div className="prb-kpi-grid" aria-label={t('probation.kpiAria')}>
        <button
          type="button"
          className={`prb-kpi-card prb-kpi-card--btn ${status === '' ? 'prb-kpi-card--active' : ''}`}
          onClick={() => {
            setStatus('')
            setPage(1)
          }}
        >
          <span className="prb-kpi-card__label">{t('probation.internships.kpiAll')}</span>
          <strong className="prb-kpi-card__value prb-kpi-card__value--info">
            {t('probation.internships.peopleCount', { count: counts.all })}
          </strong>
          <span className="prb-kpi-card__hint">{t('probation.internships.kpiAllHint')}</span>
        </button>
        <button
          type="button"
          className={`prb-kpi-card prb-kpi-card--btn ${status === 'in_progress' ? 'prb-kpi-card--active' : ''}`}
          onClick={() => {
            setStatus('in_progress')
            setPage(1)
          }}
        >
          <span className="prb-kpi-card__label">{t('probation.internships.kpiInProgress')}</span>
          <strong className="prb-kpi-card__value">{t('probation.internships.peopleCount', { count: counts.in_progress })}</strong>
          <span className="prb-kpi-card__hint">{t('probation.internships.kpiInProgressHint')}</span>
        </button>
        <button
          type="button"
          className={`prb-kpi-card prb-kpi-card--btn ${status === 'due_soon' ? 'prb-kpi-card--active' : ''}`}
          onClick={() => {
            setStatus('due_soon')
            setPage(1)
          }}
        >
          <span className="prb-kpi-card__label">{t('probation.internships.kpiDueSoon')}</span>
          <strong className="prb-kpi-card__value prb-kpi-card__value--warning">
            {t('probation.internships.peopleCount', { count: counts.due_soon })}
          </strong>
          <span className="prb-kpi-card__hint">{t('probation.internships.kpiDueSoonHint')}</span>
        </button>
        <button
          type="button"
          className={`prb-kpi-card prb-kpi-card--btn ${status === 'overdue' ? 'prb-kpi-card--active' : ''}`}
          onClick={() => {
            setStatus('overdue')
            setPage(1)
          }}
        >
          <span className="prb-kpi-card__label">{t('probation.internships.kpiOverdue')}</span>
          <strong
            className={`prb-kpi-card__value ${counts.overdue > 0 ? 'prb-kpi-card__value--danger' : 'prb-kpi-card__value--success'}`}
          >
            {t('probation.internships.peopleCount', { count: counts.overdue })}
          </strong>
          <span className="prb-kpi-card__hint">{t('probation.internships.kpiOverdueHint')}</span>
        </button>
      </div>

      {notice && (
        <p className="mut" role="status" aria-live="polite" style={{ margin: 0 }}>
          {notice}
        </p>
      )}

      <div className="prb-table-card">
        {error && (
          <ErrorMessage
            title={t('probation.loadErrorTitle')}
            error={error}
            onRetry={() => setReloadKey((k) => k + 1)}
            showCode
          />
        )}
        <DataTable
          columns={columns}
          rows={pageRows}
          rowKey="id"
          loading={loading}
          emptyMessage={t('probation.internships.empty')}
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value)
            setPage(1)
          }}
          searchPlaceholder={t('probation.internships.searchPlaceholder')}
          filters={
            <div className="prb-filters-inline">
              {isSuperAdmin && (
                <>
                  <label className="sr-only" htmlFor={companySelectId}>
                    {t('probation.companyScopeLabel')}
                  </label>
                  <SelectDropdown
                    id={companySelectId}
                    className="prb-filter-select"
                    value={companyId}
                    onChange={(event) => {
                      setCompanyId(event.target.value)
                      setPage(1)
                    }}
                  >
                    <option value="">{t('probation.allCompanies')}</option>
                    {companies.map((comp) => (
                      <option key={comp.id} value={String(comp.id)}>
                        {comp.name}
                        {comp.branch ? ` — ${comp.branch}` : ''}
                      </option>
                    ))}
                  </SelectDropdown>
                </>
              )}
              <label className="sr-only" htmlFor={statusSelectId}>
                {t('probation.internships.filterAria')}
              </label>
              <SelectDropdown
                id={statusSelectId}
                className="prb-filter-select"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">{t('probation.internships.filterAll')}</option>
                <option value="in_progress">{t('probation.internships.stateInProgress')}</option>
                <option value="due_soon">{t('probation.internships.stateDueSoon')}</option>
                <option value="overdue">{t('probation.internships.stateOverdue')}</option>
              </SelectDropdown>
            </div>
          }
          pagination={{
            page: safePage,
            totalPages,
            total: filtered.length,
            onPageChange: (nextPage) => setPage(nextPage),
          }}
        />
        <p className="mut" style={{ margin: '12px 0 0' }}>
          {t('probation.internships.manageHint')}
        </p>
      </div>

      {editing && (
        <InternshipEditDialog
          row={editing}
          internshipDays={editing.company_internship_days ?? rules?.internship_days ?? null}
          onCancel={() => setEditing(null)}
          onSaved={(res) => {
            setEditing(null)
            setNotice(res?.message || t('probation.internships.editSaved'))
            setReloadKey((k) => k + 1)
          }}
        />
      )}
    </section>
  )
}
