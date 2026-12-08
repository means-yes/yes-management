import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { requestPasswordReset, resetPassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import './auth.css'

export default function ForgotPasswordPage() {
  const [searchParams] = useSearchParams()
  const initialToken = searchParams.get('token') || ''
  const initialEmail = searchParams.get('email') || ''
  const isResetMode = Boolean(initialToken)

  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const fieldErrors = error?.errors || {}

  async function handleRequestLink(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await requestPasswordReset({ email: email.trim() })
      setSuccessMessage(
        response?.message ||
          'หากอีเมลดังกล่าวมีอยู่ในระบบ ระบบได้ส่งลิงก์สำหรับตั้งรหัสผ่านใหม่เรียบร้อยแล้ว',
      )
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await resetPassword({
        token: initialToken,
        email: email.trim(),
        password,
        password_confirmation: passwordConfirmation,
      })
      setSuccessMessage(
        response?.message || 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่',
      )
      setPassword('')
      setPasswordConfirmation('')
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="forgot-heading">
        <div className="auth-brand">
          <div className="brand-mark brand-mark--lg">
            <img src="/logo.svg" alt="Yes Web" />
          </div>
          <div>
            <h1 className="auth-brand__title">Yes Web Management</h1>
            <p className="auth-brand__subtitle">ระบบบริหารงานบุคคลภายในองค์กร</p>
          </div>
        </div>

        <h2 id="forgot-heading" className="auth-heading">
          {isResetMode ? 'ตั้งรหัสผ่านใหม่' : 'ลืมรหัสผ่าน'}
        </h2>
        <p className="auth-lead">
          {isResetMode
            ? 'กรุณากำหนดรหัสผ่านใหม่สำหรับบัญชีของท่าน เมื่อบันทึกสำเร็จระบบจะออกจากระบบทุกอุปกรณ์'
            : 'ระบุอีเมลบริษัทของท่าน เพื่อรับลิงก์สำหรับตั้งรหัสผ่านใหม่ทางอีเมล'}
        </p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {successMessage && (
          <div className="auth-success-box" role="status">
            <p className="auth-success-box__title">ดำเนินการเรียบร้อยแล้ว</p>
            <p style={{ margin: 0 }}>{successMessage}</p>
          </div>
        )}

        {!isResetMode ? (
          <form onSubmit={handleRequestLink} noValidate>
            <FormField
              label="อีเมลบริษัท"
              htmlFor="forgot-email"
              required
              error={fieldErrors.email}
            >
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                className="input-control"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </FormField>

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? 'กำลังส่งลิงก์...' : 'ส่งลิงก์ตั้งรหัสผ่านใหม่'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} noValidate>
            <ul className="auth-rules">
              <li>ความยาวอย่างน้อย 8 ตัวอักษร</li>
              <li>ประกอบด้วยตัวอักษรภาษาอังกฤษและตัวเลข</li>
              <li>ต้องไม่ตรงกับอีเมลผู้ใช้งาน</li>
            </ul>

            <FormField
              label="อีเมลบริษัท"
              htmlFor="reset-email"
              required
              error={fieldErrors.email}
            >
              <input
                id="reset-email"
                type="email"
                className="input-control"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </FormField>

            <FormField
              label="รหัสผ่านใหม่"
              htmlFor="reset-password"
              required
              error={fieldErrors.password}
            >
              <input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                className="input-control"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password)}
              />
            </FormField>

            <FormField
              label="ยืนยันรหัสผ่านใหม่"
              htmlFor="reset-password-confirm"
              required
              error={fieldErrors.password_confirmation}
            >
              <input
                id="reset-password-confirm"
                type="password"
                autoComplete="new-password"
                className="input-control"
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password_confirmation)}
              />
            </FormField>

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
            </button>
          </form>
        )}

        <div className="auth-links">
          <Link to="/login">กลับไปหน้าเข้าสู่ระบบ</Link>
        </div>
      </section>
    </main>
  )
}
