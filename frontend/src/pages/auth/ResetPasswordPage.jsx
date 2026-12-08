import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../../api/client.js'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'
import FormField from '../../components/common/FormField.jsx'
import { PASSWORD_HINT } from '../../components/common/passwordRules.js'
import AuthCard from './AuthCard.jsx'

// เปิดจากลิงก์ในอีเมลลืมรหัสผ่าน: /reset-password?token=...&email=...
export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState({ password: '', password_confirmation: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const token = params.get('token')
  const email = params.get('email')

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await api.post('/v1/auth/reset-password', { token, email, ...form })
      navigate('/login', { replace: true, state: { message: response.message } })
    } catch (apiError) {
      setError(apiError)
    } finally {
      setBusy(false)
    }
  }

  if (!token || !email) {
    return (
      <AuthCard title="ตั้งรหัสผ่านใหม่">
        <p className="notice error">ลิงก์ไม่ครบถ้วน กรุณาเปิดลิงก์จากอีเมลอีกครั้ง หรือขอลิงก์ใหม่</p>
        <p className="auth-links">
          <Link to="/forgot-password">ขอลิงก์ใหม่</Link>
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="ตั้งรหัสผ่านใหม่">
      <p>บัญชี {email}</p>
      <form onSubmit={handleSubmit} noValidate>
        <ErrorMessage error={error} />
        <FormField
          label="รหัสผ่านใหม่"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
          errors={error?.errors}
          required
        />
        <FormField
          label="ยืนยันรหัสผ่านใหม่"
          name="password_confirmation"
          type="password"
          autoComplete="new-password"
          value={form.password_confirmation}
          onChange={(event) => setForm({ ...form, password_confirmation: event.target.value })}
          required
        />
        <button type="submit" className="button block" disabled={busy}>
          {busy ? 'กำลังบันทึก' : 'บันทึกรหัสผ่านใหม่'}
        </button>
      </form>
      {error?.code === 'RESET_LINK_INVALID' && (
        <p className="auth-links">
          <Link to="/forgot-password">ขอลิงก์ใหม่</Link>
        </p>
      )}
    </AuthCard>
  )
}
