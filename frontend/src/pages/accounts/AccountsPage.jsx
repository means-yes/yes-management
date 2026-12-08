import { useEffect, useState } from 'react'
import { api } from '../../api/client.js'
import { ROLE, hasRole, roleLabel } from '../../auth/roles.js'
import { useAuth } from '../../auth/useAuth.js'
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'
import StatusBadge from '../../components/common/StatusBadge.jsx'

const STATUS_OPTIONS = [
  { value: '', label: 'ทุกสถานะ' },
  { value: 'active', label: 'ใช้งานอยู่' },
  { value: 'pending_setup', label: 'รอตั้งรหัสผ่าน' },
  { value: 'disabled', label: 'ปิดใช้งาน' },
]

// หน้าบัญชีผู้ใช้และ Role (Feature 1): ค้นหา เปลี่ยน role เปิด/ปิดบัญชี และส่งลิงก์ตั้งรหัสผ่านซ้ำ
// ปุ่มแสดงตาม can และ assignable_roles ที่ Backend คำนวณจาก Policy เดียวกับที่ใช้ตรวจสิทธิ์
export default function AccountsPage() {
  const { user } = useAuth()
  const [filters, setFilters] = useState({ q: '', role: '', status: '', email_verified: '' })
  const [reason, setReason] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ data: [], meta: null, key: null })
  const [reloadToken, setReloadToken] = useState(0)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const showCompany = hasRole(user, ROLE.SUPER_ADMIN)

  const query = new URLSearchParams({ page: String(page) })
  Object.entries(filters).forEach(([key, value]) => value && query.set(key, value))
  const requestKey = `${query}#${reloadToken}`
  // กำลังโหลดเมื่อผลที่มีอยู่ยังไม่ใช่ของเงื่อนไขปัจจุบัน จึงไม่ต้องตั้งสถานะโหลดใน effect
  const loading = result.key !== requestKey

  useEffect(() => {
    let cancelled = false
    const [search] = requestKey.split('#')
    api
      .get(`/v1/accounts?${search}`)
      .then((response) => !cancelled && setResult({ data: response.data, meta: response.meta, key: requestKey }))
      .catch((apiError) => {
        if (cancelled) return
        setError(apiError)
        setResult((previous) => ({ ...previous, key: requestKey }))
      })
    return () => {
      cancelled = true
    }
  }, [requestKey])

  function updateFilter(field) {
    return (event) => {
      setPage(1)
      setFilters({ ...filters, [field]: event.target.value })
    }
  }

  function ask(action, account, extra = {}) {
    const titles = {
      role: 'ยืนยันการเปลี่ยน role',
      deactivate: 'ยืนยันการปิดบัญชี',
      activate: 'ยืนยันการเปิดบัญชี',
      resend: 'ยืนยันการส่งลิงก์ตั้งรหัสผ่าน',
    }
    const messages = {
      role: `เปลี่ยน role ของ ${account.email} จาก ${account.role.name} เป็น ${roleLabel(extra.roleCode)}`,
      deactivate: `ปิดบัญชี ${account.email} ผู้ใช้จะเข้าระบบไม่ได้ และถูกออกจากระบบในทุกอุปกรณ์ทันที ข้อมูลเดิมไม่ถูกลบ`,
      activate: `เปิดบัญชี ${account.email} ให้กลับมาเข้าระบบได้`,
      resend: `ส่งลิงก์ยืนยันอีเมลและตั้งรหัสผ่านไปที่ ${account.email} อีกครั้ง ลิงก์ใช้ได้ 72 ชั่วโมง`,
    }
    setReason('')
    setError(null)
    setPending({ action, account, title: titles[action], message: messages[action], ...extra })
  }

  async function confirm() {
    const { action, account, roleCode } = pending
    setBusy(true)
    setError(null)
    setSuccess(null)
    try {
      if (action === 'role') {
        await api.put(`/v1/accounts/${account.id}/role`, { role_code: roleCode, reason })
        setSuccess(`เปลี่ยน role ของ ${account.email} เป็น ${roleLabel(roleCode)} แล้ว`)
      } else if (action === 'resend') {
        const response = await api.post(`/v1/accounts/${account.id}/resend-setup`)
        setSuccess(response.message)
      } else {
        await api.post(`/v1/accounts/${account.id}/${action}`, { reason })
        setSuccess(action === 'deactivate' ? `ปิดบัญชี ${account.email} แล้ว` : `เปิดบัญชี ${account.email} แล้ว`)
      }
      setPending(null)
      setReloadToken((token) => token + 1)
    } catch (apiError) {
      // ขาดเหตุผล: คงกล่องยืนยันไว้ให้กรอกต่อ และแสดงข้อความของช่องเหตุผล
      if (apiError.errors?.reason) {
        setError({ message: apiError.errors.reason[0] })
      } else {
        setPending(null)
        setError(apiError)
      }
    } finally {
      setBusy(false)
    }
  }

  const meta = result.meta

  return (
    <section>
      <h1>บัญชีผู้ใช้และ Role</h1>
      <p>
        {hasRole(user, ROLE.SUPER_ADMIN)
          ? 'จัดการบัญชีได้ทุก role ทั้ง 2 บริษัท'
          : 'จัดการได้เฉพาะบัญชี Employee และ Lead ของบริษัทท่าน'}
        {' '}การสร้างบัญชีใหม่อยู่ในขั้นตอนเพิ่มพนักงาน
      </p>

      <div className="filters">
        <label>
          ค้นหา
          <input type="search" placeholder="อีเมลหรือรหัสพนักงาน" value={filters.q} onChange={updateFilter('q')} />
        </label>
        <label>
          Role
          <select value={filters.role} onChange={updateFilter('role')}>
            <option value="">ทุก role</option>
            {[ROLE.SUPER_ADMIN, ROLE.ADMIN, ROLE.HR, ROLE.LEAD, ROLE.EMPLOYEE].map((code) => (
              <option key={code} value={code}>
                {roleLabel(code)}
              </option>
            ))}
          </select>
        </label>
        <label>
          ยืนยันอีเมล
          <select value={filters.email_verified} onChange={updateFilter('email_verified')}>
            <option value="">ทั้งหมด</option>
            <option value="verified">ยืนยันอีเมลแล้ว</option>
            <option value="pending">รอยืนยันอีเมล</option>
          </select>
        </label>
        <label>
          สถานะ
          <select value={filters.status} onChange={updateFilter('status')}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ErrorMessage error={error} success={success} />

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">อีเมล</th>
              <th scope="col">รหัสพนักงาน</th>
              {showCompany && <th scope="col">บริษัท</th>}
              <th scope="col">Role</th>
              <th scope="col">สถานะ</th>
              <th scope="col">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={showCompany ? 6 : 5}>กำลังโหลด</td>
              </tr>
            )}
            {!loading && result.data.length === 0 && (
              <tr>
                <td colSpan={showCompany ? 6 : 5}>ไม่พบบัญชีตามเงื่อนไขที่เลือก</td>
              </tr>
            )}
            {!loading &&
              result.data.map((account) => (
                <tr key={account.id}>
                  <td>{account.email}</td>
                  <td>{account.employee.employee_code}</td>
                  {showCompany && <td>{account.company.name}</td>}
                  <td>
                    {account.can.change_role ? (
                      <select
                        aria-label={`role ของ ${account.email}`}
                        value={account.role.code}
                        onChange={(event) => ask('role', account, { roleCode: event.target.value })}
                      >
                        {account.assignable_roles.includes(account.role.code) ? null : (
                          <option value={account.role.code}>{account.role.name}</option>
                        )}
                        {account.assignable_roles.map((code) => (
                          <option key={code} value={code}>
                            {roleLabel(code)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      account.role.name
                    )}
                  </td>
                  <td>
                    <StatusBadge status={account.status} />
                  </td>
                  <td className="actions">
                    {account.can.toggle_active &&
                      (account.is_active ? (
                        <button type="button" className="button small danger" onClick={() => ask('deactivate', account)}>
                          ปิดบัญชี
                        </button>
                      ) : (
                        <button type="button" className="button small" onClick={() => ask('activate', account)}>
                          เปิดบัญชี
                        </button>
                      ))}
                    {account.can.resend_setup && (
                      <button type="button" className="button small secondary" onClick={() => ask('resend', account)}>
                        ส่งลิงก์ตั้งรหัสผ่านอีกครั้ง
                      </button>
                    )}
                    {!account.can.toggle_active && !account.can.resend_setup && <span className="muted">-</span>}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {meta && meta.last_page > 1 && (
        <nav className="pagination" aria-label="เปลี่ยนหน้า">
          <button type="button" className="button small secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            ก่อนหน้า
          </button>
          <span>
            หน้า {meta.current_page} จาก {meta.last_page} (ทั้งหมด {meta.total} บัญชี)
          </span>
          <button
            type="button"
            className="button small secondary"
            disabled={page >= meta.last_page}
            onClick={() => setPage(page + 1)}
          >
            ถัดไป
          </button>
        </nav>
      )}

      <ConfirmDialog
        open={Boolean(pending)}
        title={pending?.title}
        message={pending?.message}
        danger={pending?.action === 'deactivate'}
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      >
        {pending && <ErrorMessage error={error} />}
        {pending && pending.action !== 'resend' && (
          <label className="field">
            เหตุผล (บันทึกลงประวัติระบบ · บังคับเมื่อแต่งตั้งหรือถอด Admin / Super admin)
            <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
        )}
      </ConfirmDialog>
    </section>
  )
}
