import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  listRoles,
  listUsers,
  resendVerificationEmail,
  updateUserRole,
  updateUserStatus,
} from '../../api/auth.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge,
} from '../../components/common/index.js'
import { ROLE_LABELS, ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import './users.css'

const GENERAL_ROLE_OPTIONS = [ROLES.EMP, ROLES.LEAD]
const ALL_ROLE_OPTIONS = [ROLES.SA, ROLES.ADMIN, ROLES.HR, ROLES.LEAD, ROLES.EMP]

function PrivilegedRoleModal({ users, onClose, onSaved }) {
  const titleId = useId()
  const userSelectId = useId()
  const roleSelectId = useId()
  const guardId = useId()
  const reasonId = useId()

  const activeUsers = users.filter((u) => u.is_active)
  const [selectedUserId, setSelectedUserId] = useState(
    activeUsers[0]?.id ? String(activeUsers[0].id) : '',
  )
  const [selectedRole, setSelectedRole] = useState(ROLES.ADMIN)
  const [confirmed, setConfirmed] = useState(false)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    if (!selectedUserId || !confirmed || !reason.trim()) return
    setError(null)
    setSubmitting(true)
    try {
      const response = await updateUserRole(Number(selectedUserId), { role_code: selectedRole, reason: reason.trim() })
      onSaved(response?.message || 'อัปเดตบทบาทระดับผู้ดูแลเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose()
      }}
    >
      <div className="priv-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="priv-modal-top">
          <div>
            <span className="b-priv">AUTH-06 · PRIVILEGED ACCESS</span>
            <h2 id={titleId} className="priv-modal-top__title">
              หน้าต่างแยกพิเศษ: กำหนด Role Admin / Super Admin
            </h2>
            <div className="priv-modal-top__sub">
              สำหรับแต่งตั้งหรือปรับเปลี่ยนสิทธิ์ผู้ดูแลระดับสูง (เฉพาะ Super Admin เท่านั้น)
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={submitting}
          >
            ปิด
          </button>
        </div>

        <form className="priv-modal-body" onSubmit={handleSubmit} noValidate>
          {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

          <FormField label="เลือกบัญชีพนักงานที่ต้องการปรับสิทธิ์" htmlFor={userSelectId} required>
            <select
              id={userSelectId}
              className="input-control"
              value={selectedUserId}
              onChange={(event) => setSelectedUserId(event.target.value)}
              disabled={submitting || activeUsers.length === 0}
            >
              {activeUsers.map((account) => (
                <option key={account.id} value={String(account.id)}>
                  {account.employee_code} — {account.full_name} ({ROLE_LABELS[account.role] || account.role})
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="บทบาท (Role) ที่ต้องการกำหนด" htmlFor={roleSelectId} required>
            <select
              id={roleSelectId}
              className="input-control"
              value={selectedRole}
              onChange={(event) => setSelectedRole(event.target.value)}
              disabled={submitting}
            >
              {ALL_ROLE_OPTIONS.map((code) => (
                <option key={code} value={code}>
                  {ROLE_LABELS[code]}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            label="เหตุผลการแต่งตั้ง / ปรับเปลี่ยนสิทธิ์ (บันทึกลง Audit Log)"
            htmlFor={reasonId}
            required
            error={error?.errors?.reason?.[0]}
          >
            <textarea
              id={reasonId}
              className="input-control"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <div className="warn-note">
            <strong>คำเตือนด้านความปลอดภัย:</strong> การแต่งตั้งบทบาท Admin หรือ Super Admin
            มีผลต่อสิทธิ์การเข้าถึงข้อมูลพนักงานและการอนุมัติในระบบ และจะถูกบันทึกประวัติลง Audit Log
          </div>

          <label className="chk-wrap" htmlFor={guardId}>
            <input
              id={guardId}
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={submitting}
            />
            <span>ยืนยันว่าตรวจสอบรายชื่อและขอบเขตสิทธิ์ของบัญชีนี้เรียบร้อยแล้ว</span>
          </label>

          <div className="modal-foot">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              disabled={submitting}
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={submitting || !selectedUserId || !confirmed || !reason.trim()}
            >
              {submitting ? 'กำลังบันทึก...' : 'ยืนยันบันทึกบทบาท'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function UsersPage() {
  const { user: currentUser, role: currentRole } = useAuth()
  const isSuperAdmin = currentRole === ROLES.SA

  const [users, setUsers] = useState([])
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)

  const [busyUserId, setBusyUserId] = useState(null)
  const [statusDialogUser, setStatusDialogUser] = useState(null)
  const [showPrivilegedModal, setShowPrivilegedModal] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    listUsers({
      search,
      role: roleFilter,
      status: statusFilter,
      page,
      per_page: 10,
    })
      .then((response) => {
        if (cancelled) return
        setUsers(response?.data || [])
        setMeta(response?.meta || { current_page: 1, last_page: 1, total: 0 })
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
  }, [search, roleFilter, statusFilter, page, reloadTick])

  useEffect(() => {
    listRoles()
      .then((res) => setRoles(res?.data || []))
      .catch(() => {})
  }, [])

  function triggerReload() {
    setLoading(true)
    setReloadTick((prev) => prev + 1)
  }

  async function handleInlineRoleChange(targetUser, nextRole) {
    if (nextRole === targetUser.role) return
    setError(null)
    setSuccessMessage('')
    setBusyUserId(targetUser.id)
    try {
      const response = await updateUserRole(targetUser.id, { role_code: nextRole })
      setSuccessMessage(response?.message || 'อัปเดตบทบาทผู้ใช้งานเรียบร้อยแล้ว')
      triggerReload()
    } catch (err) {
      setError(err)
    } finally {
      setBusyUserId(null)
    }
  }

  async function handleConfirmToggleStatus(reason) {
    if (!statusDialogUser) return
    const nextActive = !statusDialogUser.is_active
    setError(null)
    setSuccessMessage('')
    setBusyUserId(statusDialogUser.id)
    try {
      const response = await updateUserStatus(statusDialogUser.id, {
        is_active: nextActive,
        reason,
      })
      setSuccessMessage(response?.message || 'อัปเดตสถานะบัญชีเรียบร้อยแล้ว')
      setStatusDialogUser(null)
      triggerReload()
    } catch (err) {
      setError(err)
    } finally {
      setBusyUserId(null)
    }
  }

  async function handleResendVerification(targetUser) {
    setError(null)
    setSuccessMessage('')
    setBusyUserId(targetUser.id)
    try {
      const response = await resendVerificationEmail(targetUser.id)
      setSuccessMessage(response?.message || 'ส่งอีเมลยืนยันซ้ำเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setBusyUserId(null)
    }
  }

  const activeCount = users.filter((u) => u.is_active).length
  const unverifiedCount = users.filter((u) => u.is_active && !u.email_verified).length
  const inactiveCount = users.filter((u) => !u.is_active).length

  const userColumns = [
    {
      key: 'full_name',
      label: 'พนักงาน / อีเมลเข้าสู่ระบบ',
      render: (row) => (
        <div>
          <div className="user-cell__name">
            <span className="mono">{row.employee_code}</span> · {row.full_name}
          </div>
          <div className="user-cell__sub">{row.email}</div>
        </div>
      ),
    },
    {
      key: 'company_name',
      label: 'ขอบเขตบริษัท',
      render: (row) => <StatusBadge variant="info" label={row.company_name} showDot={false} />,
    },
    {
      key: 'role',
      label: 'Role ปัจจุบัน',
      render: (row) => {
        const isPrivileged = [ROLES.SA, ROLES.ADMIN].includes(row.role)
        const canEditGeneralRole =
          GENERAL_ROLE_OPTIONS.includes(row.role) && row.is_active && row.id !== currentUser?.id

        if (isPrivileged) {
          return <span className="b-priv">{ROLE_LABELS[row.role] || row.role}</span>
        }
        if (!canEditGeneralRole) {
          return <StatusBadge variant="info" label={ROLE_LABELS[row.role] || row.role} showDot={false} />
        }
        return (
          <select
            aria-label={`เปลี่ยนบทบาทของ ${row.full_name}`}
            className="role-select"
            value={row.role}
            disabled={busyUserId === row.id}
            onChange={(event) => handleInlineRoleChange(row, event.target.value)}
          >
            {GENERAL_ROLE_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {ROLE_LABELS[code]}
              </option>
            ))}
          </select>
        )
      },
    },
    {
      key: 'email_verified',
      label: 'ยืนยันอีเมล',
      render: (row) =>
        row.email_verified ? (
          <StatusBadge variant="success" label="ยืนยันแล้ว" showDot={false} />
        ) : (
          <StatusBadge variant="warning" label="รอยืนยันอีเมล" showDot={false} />
        ),
    },
    {
      key: 'is_active',
      label: 'สถานะบัญชี',
      render: (row) =>
        row.is_active ? (
          <StatusBadge variant="success" label="เปิดใช้งาน" showDot={false} />
        ) : (
          <StatusBadge variant="danger" label="ปิดใช้งาน" showDot={false} />
        ),
    },
    {
      key: 'actions',
      label: 'จัดการ',
      render: (row) => {
        const isSelf = row.id === currentUser?.id
        const isPrivilegedTarget = !isSuperAdmin && [ROLES.ADMIN, ROLES.SA].includes(row.role)
        return (
          <div className="row-actions">
            {row.is_active && !row.email_verified && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyUserId === row.id}
                onClick={() => handleResendVerification(row)}
              >
                ส่งอีเมลยืนยันซ้ำ
              </button>
            )}
            {!isSelf && !isPrivilegedTarget && (
              <button
                type="button"
                className={row.is_active ? 'btn btn-danger btn-sm' : 'btn btn-success btn-sm'}
                disabled={busyUserId === row.id}
                onClick={() => setStatusDialogUser(row)}
              >
                {row.is_active ? 'ปิดบัญชี' : 'เปิดบัญชีคืน'}
              </button>
            )}
          </div>
        )
      },
    },
  ]

  const roleColumns = [
    {
      key: 'name',
      label: 'บทบาท (Role)',
      render: (row) => <StatusBadge variant="info" label={row.name} showDot={false} />,
    },
    { key: 'position_equivalent', label: 'เทียบตำแหน่ง' },
    { key: 'scope', label: 'ขอบเขตข้อมูล' },
    { key: 'permissions_summary', label: 'สิทธิ์หลักในระบบ' },
  ]

  return (
    <div className="page-stack">
      {/* CEO Privileged Role Window Banner (AUTH-06 — CEO ONLY) */}
      {isSuperAdmin ? (
        <div className="priv-banner">
          <div>
            <div className="priv-banner__title">
              หน้าต่างแยกพิเศษ: กำหนด Role ระดับสูง (Admin / Super Admin · AUTH-06)
            </div>
            <div className="priv-banner__desc">
              Role Admin และ Super Admin ไม่สามารถเลือกจากตารางปกติหรือหน้าเพิ่มพนักงานได้
              ต้องกำหนดจากหน้าต่างพิเศษนี้พร้อม Confirmation Guard เท่านั้น
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowPrivilegedModal(true)}
          >
            เปิดหน้าต่างแต่งตั้ง Admin / CEO
          </button>
        </div>
      ) : (
        <div className="scope-banner">
          <span>
            ท่านสามารถจัดการได้เฉพาะบัญชีภายในบริษัทที่สังกัด และเปลี่ยน Role ได้เฉพาะระดับ{' '}
            <strong>Employee ↔ Lead</strong> เท่านั้น
          </span>
          <StatusBadge variant="info" label={currentUser?.company_name || 'บริษัทที่สังกัด'} showDot={false} />
        </div>
      )}

      {/* KPI Strip (4 Cards — accounts.html) */}
      <section className="kpi-grid" aria-label="สรุปจำนวนบัญชีผู้ใช้งาน">
        <div className="kpi">
          <div className="kpi-label">บัญชีทั้งหมดในขอบเขต</div>
          <div className="kpi-val">{meta.total}</div>
          <div className="kpi-sub">สร้างบัญชีใหม่พร้อมหน้าเพิ่มพนักงาน</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">เปิดใช้งาน (Active)</div>
          <div className="kpi-val">{activeCount}</div>
          <div className="kpi-sub">สามารถเข้าสู่ระบบได้ตามสิทธิ์</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">รอยืนยันอีเมล</div>
          <div className="kpi-val">{unverifiedCount}</div>
          <div className="kpi-sub">สามารถกดส่งอีเมลยืนยันซ้ำได้</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">ปิดใช้งาน (Inactive)</div>
          <div className="kpi-val">{inactiveCount}</div>
          <div className="kpi-sub">ถูกปิดอัตโนมัติเมื่อลาออก</div>
        </div>
      </section>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {successMessage && (
        <div className="notice-banner--success" role="status">
          <span>{successMessage}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSuccessMessage('')}>
            ปิด
          </button>
        </div>
      )}

      {/* Accounts Table Card */}
      <section className="card card-stack">
        <div className="card-head">
          <div>
            <h2 className="h2">รายชื่อบัญชีผู้ใช้งาน (USER_ACCOUNT)</h2>
            <div className="mut">
              ในตารางปกติเปลี่ยน Role ได้เฉพาะระดับทั่วไป (Employee ↔ Lead) · ทุกการเปลี่ยน Role
              หรือเปิด/ปิดบัญชีจะถูกบันทึกลง Audit Log
            </div>
          </div>
          <Link to="/admin/employees" className="btn btn-secondary btn-sm">
            + เพิ่มพนักงาน (สร้างบัญชีใหม่)
          </Link>
        </div>

        <DataTable
          columns={userColumns}
          rows={users}
          loading={loading}
          emptyMessage="ไม่พบบัญชีผู้ใช้งานตามเงื่อนไขที่ค้นหา"
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value)
            setPage(1)
          }}
          searchPlaceholder="ค้นหาชื่อ รหัส YESxxx หรืออีเมล..."
          filters={
            <>
              <select
                aria-label="กรองตามบทบาท"
                className="filter-select"
                value={roleFilter}
                onChange={(event) => {
                  setRoleFilter(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">ทุก Role</option>
                {ALL_ROLE_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_LABELS[code]}
                  </option>
                ))}
              </select>

              <select
                aria-label="กรองตามสถานะบัญชี"
                className="filter-select"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">ทุกสถานะบัญชี</option>
                <option value="active">เปิดใช้งาน (ยืนยันแล้ว)</option>
                <option value="pending_verification">รอยืนยันอีเมล</option>
                <option value="inactive">ปิดใช้งาน (Inactive)</option>
              </select>
            </>
          }
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: setPage,
          }}
        />
      </section>

      {/* Role Permission Table */}
      <section className="card card-stack">
        <div>
          <h2 className="h2">ตารางสิทธิ์ตามบทบาท (Role Permission Table)</h2>
          <div className="mut">
            สรุปขอบเขตข้อมูลและสิทธิ์หลักของทั้ง 5 บทบาทในระบบ (Backend ตรวจสอบสิทธิ์ 3 ชั้นทุกคำขอตาม ADR-0006)
          </div>
        </div>
        <DataTable columns={roleColumns} rows={roles} rowKey="code" />
      </section>

      <ConfirmDialog
        open={Boolean(statusDialogUser)}
        title={
          statusDialogUser?.is_active
            ? `ยืนยันการปิดการใช้งานบัญชีของ ${statusDialogUser?.full_name}`
            : `ยืนยันการเปิดใช้งานบัญชีคืนให้ ${statusDialogUser?.full_name}`
        }
        description={
          statusDialogUser?.is_active
            ? 'เมื่อปิดบัญชีแล้ว ผู้ใช้งานจะไม่สามารถเข้าสู่ระบบหรือขอลิงก์ลืมรหัสผ่านได้ และระบบจะตัด session ที่ค้างอยู่ทันที โดยไม่ลบข้อมูลเดิม'
            : 'บัญชีนี้จะกลับมาสามารถเข้าสู่ระบบได้ตามบทบาทเดิม'
        }
        confirmLabel={statusDialogUser?.is_active ? 'ยืนยันปิดบัญชี' : 'ยืนยันเปิดบัญชี'}
        variant={statusDialogUser?.is_active ? 'danger' : 'primary'}
        showReason={Boolean(statusDialogUser?.is_active)}
        reasonLabel="หมายเหตุ / เหตุผลการปิดบัญชี (ถ้ามี)"
        loading={busyUserId === statusDialogUser?.id}
        onCancel={() => setStatusDialogUser(null)}
        onConfirm={handleConfirmToggleStatus}
      />

      {showPrivilegedModal && isSuperAdmin && (
        <PrivilegedRoleModal
          users={users}
          onClose={() => setShowPrivilegedModal(false)}
          onSaved={(message) => {
            setShowPrivilegedModal(false)
            setSuccessMessage(message)
            triggerReload()
          }}
        />
      )}
    </div>
  )
}
