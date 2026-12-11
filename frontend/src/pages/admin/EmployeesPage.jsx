import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  listEmployees,
  normalizeEmployeeError,
} from '../../api/employees.js'
import {
  listCompanies,
  listPositions,
  listTeams,
} from '../../api/organization.js'
import { DataTable, ErrorMessage, StatusBadge } from '../../components/common/index.js'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import EmployeeCreateForm from './EmployeeCreateForm.jsx'
import EmployeeDetailModal from './EmployeeDetailModal.jsx'
import RehireModal from './RehireModal.jsx'
import ResignModal from './ResignModal.jsx'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'
import './users.css'
import './employees.css'

const ROLE_BADGE_VARIANT = {
  SA: 'danger',
  ADMIN: 'warning',
  HR: 'info',
  LEAD: 'info',
  EMP: 'neutral',
}

export default function EmployeesPage() {
  const { user, role } = useAuth()
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions

  const canManage = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role)
  const isSuperAdmin = role === ROLES.SA
  const isLeadReadOnly = role === ROLES.LEAD
  // ตัวกรองประเภทพนักงานจาก Backend (GET /v1/employees/options) · Lead ไม่มีสิทธิ์เรียก จึงไม่แสดงตัวกรองนี้
  const { options: empOptions } = useEmployeeOptions()
  const EMPLOYEE_TYPE_OPTIONS = canManage ? empOptions.employee_types.map((o) => o.label) : []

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

  // Filters
  const [search, setSearch] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [teamId, setTeamId] = useState('')
  const [employeeType, setEmployeeType] = useState('')
  const [includeResigned, setIncludeResigned] = useState(false)
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)

  // Master Data
  const [companies, setCompanies] = useState([])
  const [teams, setTeams] = useState([])
  const [positions, setPositions] = useState([])

  // UI Mode
  const [showCreateWizard, setShowCreateWizard] = useState(false)
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null)
  const [resignTarget, setResignTarget] = useState(null)
  const [rehireTarget, setRehireTarget] = useState(null)

  // ปุ่ม + เพิ่มพนักงาน ใน Topbar (แสดงเฉพาะ SA/ADMIN/HR และซ่อนขณะเปิด Wizard)
  useEffect(() => {
    if (!setHeaderActions) return undefined
    if (canManage && !showCreateWizard) {
      setHeaderActions(
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setFeedback(null)
            setShowCreateWizard(true)
          }}
        >
          + เพิ่มพนักงาน
        </button>,
      )
    } else {
      setHeaderActions(null)
    }
    return () => setHeaderActions(null)
  }, [setHeaderActions, canManage, showCreateWizard])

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
      .catch(() => {
        // ไม่บล็อกตารางหลักหาก master data บางรายการไม่พร้อม
      })

    return () => {
      cancelled = true
    }
  }, [])

  // โหลดรายชื่อพนักงานตามตัวกรองและสิทธิ์
  useEffect(() => {
    let cancelled = false

    listEmployees({
      search,
      company_id: isSuperAdmin ? companyId : '',
      team_id: isLeadReadOnly ? '' : teamId,
      employee_type: employeeType,
      include_resigned: includeResigned,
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
        if (cancelled) return
        setError(normalizeEmployeeError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [search, companyId, teamId, employeeType, includeResigned, page, reloadKey, isSuperAdmin, isLeadReadOnly])

  const visibleTeams = useMemo(() => {
    if (isLeadReadOnly) return []
    const filterCompId = isSuperAdmin ? companyId : user?.company_id
    return teams.filter((t) => !filterCompId || String(t.company_id) === String(filterCompId))
  }, [teams, isLeadReadOnly, isSuperAdmin, companyId, user?.company_id])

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
    setPage(1)
  }

  function handleTeamFilterChange(nextTeamId) {
    if (nextTeamId === teamId) return
    setLoading(true)
    setError(null)
    setTeamId(nextTeamId)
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
      message:
        response?.message ||
        `เพิ่มพนักงานรหัส ${code} เรียบร้อยแล้ว และระบบได้ส่งอีเมลยืนยันบัญชีไปยัง ${email} แล้ว`,
    })
  }

  function handleEmployeeSaved(response) {
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || `บันทึกการแก้ไขข้อมูลพนักงานรหัส ${code} เรียบร้อยแล้ว`,
    })
  }

  function handleEmployeeRehired(response) {
    setRehireTarget(null)
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || `รับพนักงานรหัส ${code} กลับเข้าทำงานเรียบร้อยแล้ว`,
    })
  }

  function handleEmployeeResigned(response) {
    setResignTarget(null)
    triggerReload(false)
    const code = response?.data?.employee_code || ''
    setFeedback({
      type: 'success',
      message: response?.message || `ปรับสถานะพนักงานรหัส ${code} เป็นลาออกเรียบร้อยแล้ว`,
    })
  }

  const columns = [
    {
      key: 'employee',
      label: 'รหัส / ชื่อพนักงาน',
      render: (row) => (
        <div className="emp-cell-stack">
          <div className="emp-cell-row">
            <span className="mono">{row.employee_code}</span>
            <span className="emp-cell-title">{row.full_name_th}</span>
          </div>
          <span className="emp-cell-sub">{row.full_name_en}</span>
        </div>
      ),
    },
    {
      key: 'nationality',
      label: 'สัญชาติ / เอกสาร',
      render: (row) => {
        const isForeign = row.nationality_type === 'foreign'
        return (
          <div className="emp-cell-stack">
            <div>
              <StatusBadge
                variant={isForeign ? 'warning' : 'info'}
                label={isForeign ? 'ต่างชาติ' : 'ไทย'}
                showDot={false}
              />
            </div>
            <span className="emp-cell-sub">
              {isLeadReadOnly
                ? 'สงวนสิทธิ์การเข้าถึง'
                : row.masked_document_no || 'ไม่ได้ระบุ'}
            </span>
          </div>
        )
      },
    },
    {
      key: 'org',
      label: 'บริษัท / ทีม',
      render: (row) => (
        <div className="emp-cell-stack">
          <span className="emp-cell-title">{row.company?.name || '-'}</span>
          <span className="emp-cell-sub">{row.team?.name || '-'}</span>
        </div>
      ),
    },
    {
      key: 'position',
      label: 'ตำแหน่ง',
      render: (row) => row.position?.name || '-',
    },
    {
      key: 'employee_type',
      label: 'ประเภทพนักงาน',
      render: (row) => (
        <div className="emp-cell-stack">
          <span>{row.employee_type || '-'}</span>
          {row.probation_status && (
            <div>
              <StatusBadge variant="warning" label="ทดลองงาน" showDot={false} />
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'account',
      label: 'บัญชีผู้ใช้ / บทบาท',
      render: (row) => (
        <div className="emp-cell-stack">
          <span className="emp-cell-sub">{row.account?.email || '-'}</span>
          <div className="emp-cell-row">
            <StatusBadge
              variant={ROLE_BADGE_VARIANT[row.account?.role] || 'neutral'}
              label={ROLE_LABELS[row.account?.role] || row.account?.role || '-'}
              showDot={false}
            />
            {row.account && !row.account.email_verified && (
              <StatusBadge variant="warning" label="รอยืนยันอีเมล" showDot={false} />
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'สถานะ',
      render: (row) => (
        <StatusBadge
          variant={row.status === 'active' ? 'success' : 'danger'}
          label={row.status === 'active' ? 'ปกติ' : 'ลาออก'}
        />
      ),
    },
    {
      key: 'actions',
      label: 'จัดการ',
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
              {canManage ? 'ดู / แก้ไข' : 'ดูข้อมูล'}
            </button>
            {canManage && row.status === 'active' && !isSelf && (
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={() => setResignTarget(row)}
              >
                ลาออก
              </button>
            )}
            {canManage && row.status === 'resigned' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRehireTarget(row)}
              >
                รับกลับเข้าทำงาน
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
        <select
          className="filter-select"
          value={companyId}
          onChange={(e) => handleCompanyFilterChange(e.target.value)}
          aria-label="กรองตามบริษัท"
        >
          <option value="">ทั้ง 2 บริษัท</option>
          {companies.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name} — {c.branch}
            </option>
          ))}
        </select>
      )}

      {!isLeadReadOnly && (
        <select
          className="filter-select"
          value={teamId}
          onChange={(e) => handleTeamFilterChange(e.target.value)}
          aria-label="กรองตามทีม"
        >
          <option value="">ทุกทีม</option>
          {visibleTeams.map((t) => (
            <option key={t.id} value={String(t.id)}>
              {t.name}
            </option>
          ))}
        </select>
      )}

      <select
        className="filter-select"
        value={employeeType}
        onChange={(e) => handleEmployeeTypeChange(e.target.value)}
        aria-label="กรองตามประเภทพนักงาน"
      >
        <option value="">ทุกประเภทพนักงาน</option>
        {EMPLOYEE_TYPE_OPTIONS.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>

      <label className="emp-chk-wrap">
        <input
          type="checkbox"
          checked={includeResigned}
          onChange={(e) => handleIncludeResignedChange(e.target.checked)}
        />
        <span>แสดงผู้ลาออกแล้ว</span>
      </label>
    </>
  )

  return (
    <div className="page-stack">
      {/* Feedback Banner */}
      {feedback && (
        <div className="notice-banner--success" role="status" aria-live="polite">
          <span>{feedback.message}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setFeedback(null)}
            aria-label="ปิดข้อความแจ้งเตือน"
          >
            ปิด
          </button>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <ErrorMessage
          title="ไม่สามารถโหลดข้อมูลทะเบียนพนักงานได้"
          error={error}
          onRetry={() => triggerReload(false)}
          showCode
        />
      )}

      {/* Lead Read-Only Banner */}
      {isLeadReadOnly && (
        <div className="info-note" role="note">
          <strong>มุมมองหัวหน้าทีม (Lead):</strong> แสดงเฉพาะสมาชิกภายในทีมของท่านแบบอ่านอย่างเดียว
          ไม่สามารถเพิ่ม แก้ไข บันทึกการลาออก หรือดูข้อมูลเอกสารลับของพนักงานได้
        </div>
      )}

      {/* KPI Summary Strip (4 Cards) */}
      <section className="emp-kpi-grid" aria-label="สรุปจำนวนพนักงาน">
        <div className="emp-kpi">
          <div className="emp-kpi__label">พนักงานปัจจุบัน (Active)</div>
          <div className="emp-kpi__val emp-kpi__val--blue">
            {summary ? `${summary.active_count} คน` : '—'}
          </div>
          <div className="emp-kpi__sub">
            {summary ? `ไม่นับผู้ลาออก (${summary.resigned_count} คน)` : 'กำลังโหลดข้อมูล...'}
          </div>
        </div>

        <div className="emp-kpi">
          <div className="emp-kpi__label">กำลังทดลองงาน</div>
          <div className="emp-kpi__val emp-kpi__val--warning">
            {summary ? `${summary.probation_count} คน` : '—'}
          </div>
          <div className="emp-kpi__sub">อยู่ระหว่างติดตามผลทดลองงาน</div>
        </div>

        <div className="emp-kpi">
          <div className="emp-kpi__label">พนักงานต่างชาติ (Passport)</div>
          <div className="emp-kpi__val emp-kpi__val--navy">
            {summary ? `${summary.foreign_count} คน` : '—'}
          </div>
          <div className="emp-kpi__sub">จัดเก็บหนังสือเดินทางแบบเข้ารหัส</div>
        </div>

        <div className="emp-kpi">
          <div className="emp-kpi__label">รอยืนยันอีเมลตั้งรหัสผ่าน</div>
          <div
            className={`emp-kpi__val ${
              summary && summary.pending_verification_count > 0
                ? 'emp-kpi__val--danger'
                : 'emp-kpi__val--success'
            }`}
          >
            {summary ? `${summary.pending_verification_count} บัญชี` : '—'}
          </div>
          <div className="emp-kpi__sub">รอพนักงานยืนยันตัวตนผ่านอีเมล</div>
        </div>
      </section>

      {/* Inline 3-Step Add Employee Wizard */}
      {showCreateWizard && canManage && (
        <EmployeeCreateForm
          isSuperAdmin={isSuperAdmin}
          userCompanyId={user?.company_id}
          companies={companies}
          teams={teams}
          positions={positions}
          onCancel={() => setShowCreateWizard(false)}
          onCreated={handleEmployeeCreated}
        />
      )}

      {/* Employee Directory Card */}
      <section className="card card-stack">
        <div className="card-head">
          <div>
            <h2 className="h2">ทะเบียนพนักงาน</h2>
            <div className="mut">
              ค่าเริ่มต้นซ่อนพนักงานที่ลาออกแล้ว ·{' '}
              {canManage
                ? 'เลือก "ดู / แก้ไข" เพื่อจัดการข้อมูลแยกตามหมวดหมู่'
                : 'เลือก "ดูข้อมูล" เพื่อตรวจสอบรายละเอียดสมาชิกในทีม'}
            </div>
          </div>
          <StatusBadge
            variant="info"
            label={`ทั้งหมด ${meta.total} รายการ`}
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
              ? 'ไม่พบข้อมูลพนักงานที่ตรงตามเงื่อนไขการค้นหา'
              : 'ยังไม่มีรายชื่อพนักงานในขอบเขตที่ดูแล'
          }
          searchValue={search}
          onSearchChange={handleSearchChange}
          searchPlaceholder="ค้นหาชื่อ รหัส YESxxx หรืออีเมล..."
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

      {/* 3-Tab Detail & Edit Modal */}
      <EmployeeDetailModal
        employeeId={selectedEmployeeId}
        canManage={canManage}
        teams={teams}
        positions={positions}
        onClose={() => setSelectedEmployeeId(null)}
        onSaved={handleEmployeeSaved}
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
    </div>
  )
}
