import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth.js'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'
import FormField from '../../components/common/FormField.jsx'
import AuthCard from './AuthCard.jsx'

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '', remember: false })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(form)
      navigate(location.state?.from ?? '/', { replace: true })
    } catch (apiError) {
      setError(apiError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title="เข้าสู่ระบบ">
      <form onSubmit={handleSubmit} noValidate>
        <ErrorMessage error={error} success={location.state?.message} />
        <FormField
          label="อีเมลบริษัท"
          name="email"
          type="email"
          autoComplete="username"
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
          errors={error?.code === 'INVALID_CREDENTIALS' ? null : error?.errors}
          required
        />
        <FormField
          label="รหัสผ่าน"
          name="password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
          errors={error?.errors}
          required
        />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.remember}
            onChange={(event) => setForm({ ...form, remember: event.target.checked })}
          />
          จดจำการเข้าสู่ระบบในเครื่องนี้
        </label>
        <button type="submit" className="button block" disabled={busy}>
          {busy ? 'กำลังเข้าสู่ระบบ' : 'เข้าสู่ระบบ'}
        </button>
      </form>
      <p className="auth-links">
        <Link to="/forgot-password">ลืมรหัสผ่าน</Link>
      </p>
    </AuthCard>
  )
}
