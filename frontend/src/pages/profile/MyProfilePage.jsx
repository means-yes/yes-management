import { useState } from 'react'
import { api } from '../../api/client.js'
import { useAuth } from '../../auth/useAuth.js'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'
import FormField from '../../components/common/FormField.jsx'
import { PASSWORD_HINT } from '../../components/common/passwordRules.js'

const EMPTY = { current_password: '', password: '', password_confirmation: '' }

// ข้อมูลของฉัน: ดูข้อมูลบัญชี และเปลี่ยนรหัสผ่าน (Feature 1)
export default function MyProfilePage() {
  const { user } = useAuth()
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setSuccess(null)
    try {
      const response = await api.put('/v1/auth/password', form)
      setSuccess(`${response.message} ระบบได้ออกจากระบบในอุปกรณ์อื่นทั้งหมดแล้ว`)
      setForm(EMPTY)
    } catch (apiError) {
      setError(apiError)
    } finally {
      setBusy(false)
    }
  }

  const update = (field) => (event) => setForm({ ...form, [field]: event.target.value })

  return (
    <section>
      <h1>ข้อมูลของฉัน</h1>
      <dl className="summary">
        <dt>อีเมล</dt>
        <dd>{user.email}</dd>
        <dt>รหัสพนักงาน</dt>
        <dd>{user.employee?.employee_code ?? '-'}</dd>
        <dt>Role</dt>
        <dd>{user.role?.name}</dd>
        <dt>บริษัท</dt>
        <dd>{user.company?.name ?? '-'}</dd>
      </dl>
      <p className="muted">ข้อมูลส่วนตัว ที่อยู่ และข้อมูลการจ้างงานจะแสดงที่หน้านี้เมื่อ Feature 3 พร้อมใช้งาน</p>

      <h2>เปลี่ยนรหัสผ่าน</h2>
      <form className="narrow" onSubmit={handleSubmit} noValidate>
        <ErrorMessage error={error} success={success} />
        <FormField
          label="รหัสผ่านปัจจุบัน"
          name="current_password"
          type="password"
          autoComplete="current-password"
          value={form.current_password}
          onChange={update('current_password')}
          errors={error?.errors}
          required
        />
        <FormField
          label="รหัสผ่านใหม่"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          value={form.password}
          onChange={update('password')}
          errors={error?.errors}
          required
        />
        <FormField
          label="ยืนยันรหัสผ่านใหม่"
          name="password_confirmation"
          type="password"
          autoComplete="new-password"
          value={form.password_confirmation}
          onChange={update('password_confirmation')}
          required
        />
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'กำลังบันทึก' : 'เปลี่ยนรหัสผ่าน'}
        </button>
      </form>
    </section>
  )
}
