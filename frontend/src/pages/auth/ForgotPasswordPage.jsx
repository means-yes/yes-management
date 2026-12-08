import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api/client.js'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'
import FormField from '../../components/common/FormField.jsx'
import AuthCard from './AuthCard.jsx'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await api.post('/v1/auth/forgot-password', { email })
      setSuccess(response.message)
    } catch (apiError) {
      setError(apiError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title="ลืมรหัสผ่าน">
      <p>กรอกอีเมลบริษัทของท่าน ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลนี้ ลิงก์ใช้ได้ 60 นาที</p>
      <form onSubmit={handleSubmit} noValidate>
        <ErrorMessage error={error} success={success} />
        <FormField
          label="อีเมลบริษัท"
          name="email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          errors={error?.errors}
          required
        />
        <button type="submit" className="button block" disabled={busy || Boolean(success)}>
          {busy ? 'กำลังส่ง' : 'ส่งลิงก์ตั้งรหัสผ่านใหม่'}
        </button>
      </form>
      <p className="auth-links">
        <Link to="/login">กลับไปหน้าเข้าสู่ระบบ</Link>
      </p>
    </AuthCard>
  )
}
