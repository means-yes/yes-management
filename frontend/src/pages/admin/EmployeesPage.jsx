import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import {
  listEmployees,
  normalizeEmployeeError,
} from '../../api/employees.js'
import {
  listCompanies,
  listPositions,
  listTeams,
} from '../../api/organization.js'
import { DataTable, EmployeeAvatar, ErrorMessage, FormModal, StatusBadge, Toast, ConfirmDialog, SelectDropdown, MenuButton } from '../../components/common/index.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import EmployeeCreateForm from './EmployeeCreateForm.jsx'
import EmployeeDetailModal from './EmployeeDetailModal.jsx'
import { formatEmployeeDisplayName, getEmployeeBaseName } from '../../utils/employeeName.js'
import { durationText } from '../../utils/durationText.js'
import { roundInternship } from '../../utils/internshipDuration.js'
import ForceDeleteModal from './ForceDeleteModal.jsx'
import RehireModal from './RehireModal.jsx'
import ResignModal from './ResignModal.jsx'
import TransferModal from './TransferModal.jsx'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'
import './users.css'
import './employees.css'

// YYYY-MM-DD → DD/MM/YYYY สำหรับป้ายวันที่มีผลลาออก
function formatIsoDate(value) {
  const [y, m, d] = String(value || '').split('-')
  return y && m && d ? `${d}/${m}/${y}` : value || '-'
}

const ROLE_BADGE_VARIANT = {
  SA: 'danger',
  ADMIN: 'warning',
  HR: 'info',
  LEAD: 'info',
  // Employee สีเขียวน้ำทะเลให้เด่นขึ้นจากสีเทาเดิม ไม่ซ้ำสีของ role อื่นและสถานะ Active (ผู้ใช้สั่ง 22 ธ.ค. 2569)
  EMP: 'teal',
  // สีม่วงเข้าชุดกับป้าย "นักศึกษาฝึกงาน" ใต้ชื่อ แยกจาก Employee (ผู้ใช้สั่ง 22 ธ.ค. 2569)
  INTERN: 'purple',
}

export default function EmployeesPage() {
  const { user, role } = useAuth()
  const { t, lang } = useLang()
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions

  const canManage = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role)
  const isSuperAdmin = role === ROLES.SA
  const isLeadReadOnly = role === ROLES.LEAD
  // ตัวกรองประเภทพนักงานจาก Backend (GET /v1/employees/options) · Lead ไม่มีสิทธิ์เรียก จึงไม่แสดงตัวกรองนี้
  const { options: empOptions } = useEmployeeOptions()
  const EMPLOYEE_TYPE_OPTIONS = canManage ? empOptions.employee_types.map((o) => o.label) : []
  // ข้อมูลพนักงานเก็บประเภทเป็นชื่อไทย (label) จึงแปลงเป็นชื่อตามภาษาที่เลือก (text) ตอนแสดง
  const employeeTypeText = (label) => empOptions.employee_types.find((o) => o.label === label)?.text || label

  const [employees, setEmployees] = useState([])
  const [meta, setMeta] = useState({
    current_page: 1,
    last_page: 1,
    per_page: 10,
    total: 0,
    summary: null,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const [search, setSearch] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [teamId, setTeamId] = useState('')
  const [positionId, setPositionId] = useState('')
  const [employeeType, setEmployeeType] = useState('')
  const [includeResigned, setIncludeResigned] = useState(false)
  const [cardFilter, setCardFilter] = useState('')
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)

  const [companies, setCompanies] = useState([])
  const [teams, setTeams] = useState([])
  const [positions, setPositions] = useState([])

  const [showCreateWizard, setShowCreateWizard] = useState(false)
  const [createMode, setCreateMode] = useState('permanent')
  const [createFormDirty, setCreateFormDirty] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  // ลิงก์ที่ผู้ใช้กดระหว่างกรอกฟอร์ม (เช่น เมนูด้านข้าง) รอไปต่อหลังยืนยันออกจากแบบฟอร์ม
  const [pendingHref, setPendingHref] = useState(null)
  const navigate = useNavigate()
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null)
  const [resignTarget, setResignTarget] = useState(null)
  const [rehireTarget, setRehireTarget] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [transferTarget, setTransferTarget] = useState(null)

  useEffect(() => {
    if (!setHeaderActions) return undefined
    if (canManage && !showCreateWizard) {
      // กดปุ่มแล้วเลือกประเภทจากเมนูที่ห้อยใต้ปุ่ม แล้วเปิดฟอร์มเพิ่มพนักงานทันที (21 ธ.ค. 2569 เดิมเป็นกล่องเลือกที่โผล่ขึ้นมา)
      const openCreate = (mode) => {
        setFeedback(null)
        setCreateMode(mode)
        setShowCreateWizard(true)
      }
      setHeaderActions(
        <MenuButton
          label={t('employees.addEmployeeBtn')}
          items={[
            { key: 'permanent', label: t('employees.createPermanentBtn'), onSelect: () => openCreate('permanent') },
            { key: 'intern', label: t('employees.createInternBtn'), onSelect: () => openCreate('intern') },
          ]}
        />,
      )
    } else {
      setHeaderActions(null)
    }
    return () => setHeaderActions(null)
  }, [setHeaderActions, canManage, showCreateWizard, t])

  // เตือนก่อนออกจากฟอร์มเพิ่มพนักงานที่มีข้อมูล (16 ธ.ค. 2569)
  // - กดลิงก์ในแอป (เมนูด้านข้าง ฯลฯ): ดักก่อน React Router แล้วเปิด pop up ยืนยันของระบบ
  // - รีเฟรชหรือปิดแท็บ: เบราว์เซอร์แสดงกล่องเตือนของตัวเอง (กำหนดข้อความเองไม่ได้)
  // ปุ่มย้อนกลับของเบราว์เซอร์ดักไม่ได้ เพราะแอปใช้ BrowserRouter ซึ่งไม่รองรับ useBlocker
  const leaveGuardActive = showCreateWizard && createFormDirty
  useEffect(() => {
    if (!leaveGuardActive) return undefined

    function handleBeforeUnload(event) {
      event.preventDefault()
      event.returnValue = ''
    }

    function handleLinkClick(event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      event.preventDefault()
      event.stopPropagation()
      setPendingHref(`${url.pathname}${url.search}${url.hash}`)
      setShowDiscardConfirm(true)
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    document.addEventListener('click', handleLinkClick, true)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      document.removeEventListener('click', handleLinkClick, true)
    }
  }, [leaveGuardActive])

  // โหลด Master Data ครั้งเดียว (Companies, Teams, Positions) · ไม่โหลดจุดลงเวลา เพราะไม่ผูกจุดรายคนแล้ว
  useEffect(() => {
    let cancelled = false
    Promise.all([listCompanies(), listTeams(), listPositions()])
      .then(([compRes, teamRes, posRes]) => {
        if (cancelled) return
        setCompanies(compRes?.data || [])
        setTeams(teamRes?.data || [])
        setPositions(posRes?.data || [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    listEmployees({
      search,
      company_id: isSuperAdmin ? companyId : '',
      team_id: isLeadReadOnly ? '' : teamId,
      position_id: positionId,
      employee_type: employeeType,
      include_resigned: includeResigned,
      card: cardFilter,
      page,
      per_page: 10,
    })
      .then((res) => {
        if (cancelled) return
        setError(null)
        setEmployees(res?.data || [])
        setMeta({
          current_page: res?.meta?.current_page ?? 1,
          last_page: res?.meta?.last_page ?? 1,
          per_page: res?.meta?.per_page ?? 10,
          total: res?.meta?.total ?? 0,
          summary: res?.meta?.summary ?? null,
        })
      })
      .catch((err) => {
        if (!cancelled) setError(normalizeEmployeeError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    search,
    companyId,
    teamId,
    positionId,
    employeeType,
    includeResigned,
    cardFilter,
    page,
    reloadKey,
    isSuperAdmin,
    isLeadReadOnly,
  ])

  const visibleTeams = useMemo(() => {
    if (isLeadReadOnly) return []
    const filterCompId = isSuperAdmin ? companyId : user?.company_id
    return teams.filter((team) => !filterCompId || String(team.company_id) === String(filterCompId))
  }, [teams, isLeadReadOnly, isSuperAdmin, companyId, user?.company_id])

  const visiblePositions = useMemo(() => {
    const filterCompId = isSuperAdmin ? companyId : user?.company_id
    return positions.filter((pos) => !filterCompId || !pos.company_id || String(pos.company_id) === String(filterCompId))
  }, [positions, isSuperAdmin, companyId, user?.company_id])

  const summary = meta.summary

  function handleSearchChange(nextValue) {
    if (nextValue === search) return
    setLoading(true)
    setError(null)
    setSearch(nextValue)
    setPage(1)
  }

  function handleCompanyFilterChange(nextCompanyId) {
    if (nextCompanyId === companyId) return
    setLoading(true)
    setError(null)
    setCompanyId(nextCompanyId)
    setTeamId('')
    setPositionId('')
    setPage(1)
  }

  function handleTeamFilterChange(nextTeamId) {
    if (nextTeamId === teamId) return
    setLoading(true)
    setError(null)
    setTeamId(nextTeamId)
    setPage(1)
  }

  function handlePositionFilterChange(nextPositionId) {
    if (nextPositionId === positionId) return
    setLoading(true)
    setError(null)
    setPositionId(nextPositionId)
    setPage(1)
  }

  function handleEmployeeTypeChange(nextType) {
    if (nextType === employeeType) return
    setLoading(true)
    setError(null)
    setEmployeeType(nextType)
    setPage(1)
  }

  function handleIncludeResignedChange(checked) {
    if (checked === includeResigned) return
    setLoading(true)
    setError(null)
    setIncludeResigned(checked)
    // การ์ดกรองเฉพาะผู้ที่ยังทำงานอยู่ จึงยกเลิกการ์ดเมื่อเลือกแสดงผู้ลาออก
    if (checked) setCardFilter('')
    setPage(1)
  }

  function handleCardFilterChange(nextCard) {
    if (nextCard === cardFilter) return
    setLoading(true)
    setError(null)
    setCardFilter(nextCard)
    if (nextCard) setIncludeResigned(false)
    setPage(1)
  }

  function triggerReload(resetToFirstPage = false) {
    setLoading(true)
    setError(null)
    if (resetToFirstPage) setPage(1)
    setReloadKey((prev) => prev + 1)
  }

  function handleEmployeeCreated(response) {
    setShowCreateWizard(false)
    triggerReload(true)
    const code = response?.data?.employee_code || ''
    const email = response?.data?.account?.email || ''
    setFeedback({
      type: 'success',
      message: response?.message || t('employees.createdFallback', { code, email }),
    })
  }

  function handleEmployeeSaved(response) {
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || t('employees.savedFallback', { code }),
    })
  }

  function handleEmployeeRehired(response) {
    setRehireTarget(null)
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || t('employees.rehiredFallback', { code }),
    })
  }

  function handleEmployeeResigned(response) {
    setResignTarget(null)
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || t('employees.resignedFallback', { code }),
    })
  }

  function handleEmployeeTransferred(response) {
    setTransferTarget(null)
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || t('employees.transferredFallback', { code }),
    })
  }

  function handleEmployeeDeleted(response, employee) {
    setDeleteTarget(null)
    triggerReload(false)
    setFeedback({
      type: 'success',
      message: response?.message || t('employees.forceDeletedFallback', { code: employee?.employee_code || '' }),
    })
  }

  const columns = [
    {
      key: 'employee',
      label: t('employees.colEmployee'),
      render: (row) => {
        const primaryName = formatEmployeeDisplayName(row, lang)
        const baseTh = row.full_name_th?.trim() || ''
        const baseEn = row.full_name_en?.trim() || ''
        const primaryBase = getEmployeeBaseName(row, lang)
        const secondaryName =
          lang === 'en'
            ? baseTh && baseTh !== primaryBase ? baseTh : ''
            : baseEn && baseEn !== primaryBase ? baseEn : ''
        return (
          <div className="person-cell">
            <EmployeeAvatar code={row.employee_code} name={primaryName} />
            <div className="emp-cell-stack">
              <div className="emp-cell-row">
                <span className="mono">{row.employee_code}</span>
                <span className="emp-cell-title">{primaryName}</span>
              </div>
              {secondaryName && <span className="emp-cell-sub">{secondaryName}</span>}
              {row.is_intern && (
                <span className="intern-tag">
                  {/* ระยะเวลาฝึกงานเป็นเดือน เศษตั้งแต่ 10 วันปัดเป็น 1 เดือน ต่ำกว่านั้นไม่นับ (ผู้ใช้สั่ง 23 ธ.ค. 2569) · จำนวนวันที่เหลือแสดงในหน้ารายละเอียดแทน (ผู้ใช้สั่ง 22 ธ.ค. 2569) */}
                  {row.internship_end_unknown
                    ? t('employees.internEndNotSet')
                    : row.internship_duration == null
                      ? t('employees.internRemainingUnknown')
                      : t('employees.internDuration', { duration: durationText(roundInternship(row.internship_duration), t) })}
                </span>
              )}
            </div>
          </div>
        )
      },
    },
    {
      key: 'nationality',
      label: t('employees.colNationality'),
      render: (row) => {
        const isForeign = row.nationality_type === 'foreign'
        return (
          <div className="emp-cell-stack">
            <div>
              <StatusBadge
                variant={isForeign ? 'warning' : 'info'}
                label={isForeign ? t('profile.foreignShort') : t('profile.thaiShort')}
                showDot={false}
              />
            </div>
            <span className="emp-cell-sub">
              {isLeadReadOnly
                ? t('employees.restrictedDoc')
                : row.masked_document_no || t('profile.notSpecified')}
            </span>
          </div>
        )
      },
    },
    {
      key: 'org',
      label: t('employees.colOrg'),
      render: (row) => (
        <div className="emp-cell-stack">
          <span className="emp-cell-title">{row.company?.name || '-'}</span>
          <span className="emp-cell-sub">{row.team?.name || '-'}</span>
        </div>
      ),
    },
    {
      key: 'position',
      label: t('employees.colPosition'),
      render: (row) => row.position?.name || '-',
    },
    {
      key: 'employee_type',
      label: t('employees.colEmpType'),
      render: (row) => (
        <div className="emp-cell-stack">
          <span>{row.employee_type ? employeeTypeText(row.employee_type) : '-'}</span>
          {row.probation_status && (
            <div>
              <StatusBadge variant="warning" label={t('dashboard.probation')} showDot={false} />
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'account',
      label: t('employees.colAccount'),
      render: (row) => (
        <div className="emp-cell-stack">
          <span className="emp-cell-sub">{row.account?.email || '-'}</span>
          <div className="emp-cell-row">
            <StatusBadge
              variant={ROLE_BADGE_VARIANT[row.account?.role] || 'neutral'}
              label={row.account?.role ? t(`roles.${row.account.role}`) : '-'}
              showDot={false}
            />
            {row.account && !row.account.email_verified && (
              <StatusBadge variant="warning" label={t('profile.pendingVerify')} showDot={false} />
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      label: t('employees.colStatus'),
      render: (row) => (
        <div className="emp-cell-stack">
          <div>
            <StatusBadge
              variant={row.status === 'active' ? 'success' : 'danger'}
              label={row.status === 'active' ? t('employees.statusActive') : t('employees.statusResigned')}
            />
          </div>
          {/* คำขอลาออกที่ยังเปิดอยู่ แสดงจนกว่า CEO จะตัดสินและจนถึงวันที่มีผล (Backend ส่งเฉพาะ HR, Admin, Super admin) */}
          {row.resignation && (
            <div>
              <StatusBadge
                variant={row.resignation.status === 'pending' ? 'warning' : 'info'}
                label={
                  row.resignation.status === 'pending'
                    ? t('employees.resignationPending')
                    : t('employees.resignationApproved', { date: formatIsoDate(row.resignation.end_date) })
                }
                showDot={false}
              />
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('employees.colActions'),
      align: 'right',
      render: (row) => {
        const isSelf = row.user_id === user?.id || row.employee_code === user?.employee_code
        return (
          <div className="emp-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedEmployeeId(row.id)}
            >
              {canManage ? t('employees.viewEditBtn') : t('employees.viewBtn')}
            </button>
            {canManage && row.status === 'active' && !isSelf && !row.resignation && (
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={() => setResignTarget(row)}
              >
                {t('employees.resignBtn')}
              </button>
            )}
            {canManage && row.status === 'resigned' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRehireTarget(row)}
              >
                {t('employees.rehireBtn')}
              </button>
            )}
          </div>
        )
      },
    },
  ]

  const filterControls = (
    <>
      {isSuperAdmin && (
        <SelectDropdown
          className="filter-select"
          value={companyId}
          onChange={(e) => handleCompanyFilterChange(e.target.value)}
          aria-label={t('employees.allCompanies')}
        >
          <option value="">{t('employees.allCompanies')}</option>
          {companies.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.branch ? `${c.name} — ${c.branch}` : c.name}
            </option>
          ))}
        </SelectDropdown>
      )}

      {!isLeadReadOnly && (
        <SelectDropdown
          className="filter-select"
          value={teamId}
          onChange={(e) => handleTeamFilterChange(e.target.value)}
          aria-label={t('employees.allTeams')}
        >
          <option value="">{t('employees.allTeams')}</option>
          {visibleTeams.map((team) => (
            <option key={team.id} value={String(team.id)}>
              {team.name}
            </option>
          ))}
        </SelectDropdown>
      )}

      <SelectDropdown
        className="filter-select"
        value={positionId}
        onChange={(e) => handlePositionFilterChange(e.target.value)}
        aria-label={t('employees.filterPositionAria')}
      >
        <option value="">{t('employees.allPositions')}</option>
        {visiblePositions.map((pos) => (
          <option key={pos.id} value={String(pos.id)}>
            {pos.name}
          </option>
        ))}
      </SelectDropdown>

      <SelectDropdown
        className="filter-select"
        value={employeeType}
        onChange={(e) => handleEmployeeTypeChange(e.target.value)}
        aria-label={t('employees.allTypes')}
      >
        <option value="">{t('employees.allTypes')}</option>
        {EMPLOYEE_TYPE_OPTIONS.map((type) => (
          <option key={type} value={type}>
            {employeeTypeText(type)}
          </option>
        ))}
      </SelectDropdown>

      <label className="emp-chk-wrap">
        <input
          type="checkbox"
          checked={includeResigned}
          onChange={(e) => handleIncludeResignedChange(e.target.checked)}
        />
        <span>{t('employees.showResigned')}</span>
      </label>
    </>
  )

  return (
    <div className="page-stack">
      <Toast message={feedback?.message} onClose={() => setFeedback(null)} />

      {error && (
        <ErrorMessage
          title={t('employees.loadErrorTitle')}
          error={error}
          onRetry={() => triggerReload(false)}
          showCode
        />
      )}

      {isLeadReadOnly && (
        <div className="info-note" role="note">
          <strong>{t('employees.leadBannerTitle')}</strong> {t('employees.leadBannerDesc')}
        </div>
      )}

      {/* การ์ดสรุปกดเพื่อกรองรายชื่อ กดซ้ำเพื่อยกเลิก (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan EK1) */}
      <section className="emp-kpi-grid" aria-label={t('employees.dirTitle')}>
        {[
          {
            key: 'active',
            label: t('employees.kpiActive'),
            tone: 'blue',
            value: summary ? t('employees.peopleCount', { count: summary.active_count }) : '—',
            sub: summary ? t('employees.kpiActiveSub', { count: summary.resigned_count }) : t('common.loading'),
          },
          {
            key: 'probation',
            label: t('employees.kpiProbation'),
            tone: 'warning',
            value: summary ? t('employees.peopleCount', { count: summary.probation_count }) : '—',
            sub: t('employees.kpiProbationSub'),
          },
          {
            key: 'intern',
            label: t('employees.kpiIntern'),
            tone: 'success',
            value: summary ? t('employees.peopleCount', { count: summary.intern_count ?? 0 }) : '—',
            sub: t('employees.kpiInternSub'),
          },
          {
            key: 'foreign',
            label: t('employees.kpiForeign'),
            tone: 'navy',
            value: summary ? t('employees.peopleCount', { count: summary.foreign_count }) : '—',
            sub: t('employees.kpiForeignSub'),
          },
          {
            key: 'pending_verification',
            label: t('employees.kpiPendingVerify'),
            tone: summary && summary.pending_verification_count > 0 ? 'danger' : 'success',
            value: summary ? t('employees.accountsCount', { count: summary.pending_verification_count }) : '—',
            sub: t('employees.kpiPendingVerifySub'),
          },
        ].map((card) => {
          const active = cardFilter === card.key
          return (
            <button
              key={card.key}
              type="button"
              className={`emp-kpi emp-kpi--filter${active ? ' is-active' : ''}`}
              aria-pressed={active}
              title={t(active ? 'employees.kpiFilterOff' : 'employees.kpiFilterOn')}
              onClick={() => handleCardFilterChange(active ? '' : card.key)}
            >
              <span className="emp-kpi__label">{card.label}</span>
              <span className={`emp-kpi__val emp-kpi__val--${card.tone}`}>{card.value}</span>
              <span className="emp-kpi__sub">{card.sub}</span>
            </button>
          )
        })}
      </section>

      {/* เลือกประเภท (พนักงานประจำ / นักศึกษาฝึกงาน) ทำที่เมนู dropdown ของปุ่ม "เพิ่มพนักงาน" (MenuButton) จึงไม่มีกล่องเลือกประเภทอีก
          ฟอร์มเพิ่มพนักงานเปิดใน FormModal ของ dev */}
      <FormModal
        open={showCreateWizard && canManage}
        size="lg"
        onClose={() => {
          if (createFormDirty) {
            setShowDiscardConfirm(true)
          } else {
            setShowCreateWizard(false)
          }
        }}
      >
        <EmployeeCreateForm
          mode={createMode}
          isSuperAdmin={isSuperAdmin}
          userCompanyId={user?.company_id}
          companies={companies}
          teams={teams}
          positions={positions}
          onDirtyChange={setCreateFormDirty}
          onCancel={() => {
            if (createFormDirty) {
              setShowDiscardConfirm(true)
            } else {
              setShowCreateWizard(false)
            }
          }}
          onCreated={(payload) => {
            setCreateFormDirty(false)
            handleEmployeeCreated(payload)
          }}
        />
      </FormModal>

      <section className="card card-stack emp-dir-card">
        <div className="card-head">
          <div>
            <h2 className="h2">{t('employees.dirTitle')}</h2>
            <div className="mut">
              {canManage ? t('employees.dirSubManage') : t('employees.dirSubReadOnly')}
            </div>
          </div>
          <StatusBadge
            variant="info"
            label={t('employees.totalBadge', { total: meta.total })}
            showDot={false}
          />
        </div>

        <DataTable
          columns={columns}
          rows={employees}
          rowKey="id"
          loading={loading}
          emptyMessage={
            search || companyId || teamId || employeeType || includeResigned
              ? t('employees.emptyFiltered')
              : t('employees.emptyDefault')
          }
          searchValue={search}
          onSearchChange={handleSearchChange}
          searchPlaceholder={t('employees.searchPlaceholder')}
          filters={filterControls}
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: (nextPage) => {
              if (nextPage === page) return
              setLoading(true)
              setError(null)
              setPage(nextPage)
            },
          }}
          mobileCardView
        />
      </section>

      <EmployeeDetailModal
        employeeId={selectedEmployeeId}
        canManage={canManage}
        isSuperAdmin={isSuperAdmin}
        currentUser={user}
        teams={teams}
        positions={positions}
        onClose={() => setSelectedEmployeeId(null)}
        onSaved={handleEmployeeSaved}
        onRequestTransfer={(emp) => {
          setSelectedEmployeeId(null)
          setTransferTarget(emp)
        }}
        onRequestForceDelete={(emp) => {
          setSelectedEmployeeId(null)
          setDeleteTarget(emp)
        }}
      />

      {/* Rehire Modal (รหัสเดิม รอบการจ้างใหม่) */}
      <RehireModal
        employee={rehireTarget}
        isSuperAdmin={isSuperAdmin}
        companies={companies}
        teams={teams}
        positions={positions}
        onClose={() => setRehireTarget(null)}
        onRehired={handleEmployeeRehired}
      />

      {/* Resign Confirmation Modal */}
      <ResignModal
        employee={resignTarget}
        onClose={() => setResignTarget(null)}
        onResigned={handleEmployeeResigned}
      />

      {/* ย้ายบริษัท (นับอายุงานต่อเนื่อง) */}
      <TransferModal
        employee={transferTarget}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setTransferTarget(null)}
        onTransferred={handleEmployeeTransferred}
      />

      {/* ลบพนักงานถาวร (Super admin) */}
      <ForceDeleteModal
        employee={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleEmployeeDeleted}
      />

      {/* ยืนยันออกจากแบบฟอร์ม: "แก้ไขต่อ" อยู่ในฟอร์มเดิม · "ดำเนินการต่อ" ล้างข้อมูลแล้วออก (และไปยังลิงก์ที่กดไว้ ถ้ามี) */}
      <ConfirmDialog
        open={showDiscardConfirm}
        title={t('employees.unsavedTitle')}
        description={t('employees.unsavedMessage')}
        confirmLabel={t('employees.unsavedConfirm')}
        cancelLabel={t('employees.unsavedCancel')}
        variant="danger"
        onConfirm={() => {
          setShowDiscardConfirm(false)
          setCreateFormDirty(false)
          setShowCreateWizard(false)
          if (pendingHref) {
            setPendingHref(null)
            navigate(pendingHref)
          }
        }}
        onCancel={() => {
          setShowDiscardConfirm(false)
          setPendingHref(null)
        }}
      />
    </div>
  )
}
