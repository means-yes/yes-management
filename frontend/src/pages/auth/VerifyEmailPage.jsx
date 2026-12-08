import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { verifyEmailAndSetPassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import './auth.css'

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams()
  const [token, setToken] = useState(searchParams.get('token') || '')
  const [email, setEmail] = useState(searchParams.get('email') || '')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const hasTokenFromUrl = Boolean(searchParams.get('token'))
  const fieldErrors = error?.errors || {}

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await verifyEmailAndSetPassword({
        token: token.trim(),
        email: email.trim(),
        password,
        password_confirmation: passwordConfirmation,
      })
      setSuccessMessage(
        response?.message || 'ยืนยันอีเมลและตั้งรหัสผ่านเรียบร้อยแล้ว สามารถเข้าสู่ระบบได้ทันที',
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
      <section className="auth-card" aria-labelledby="verify-heading">
        <div className="auth-brand">
          <div className="brand-mark brand-mark--lg">
            <img src="/logo.svg" alt="Yes Web" />
          </div>
          <div>
            <h1 className="auth-brand__title">Yes Web Management</h1>
            <p className="auth-brand__subtitle">ระบบบริหารงานบุคคลภายในองค์กร</p>
          </div>
        </div>

        <h2 id="verify-heading" className="auth-heading">
          ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรก
        </h2>
        <p className="auth-lead">
          สำหรับพนักงานใหม่ กรุณากำหนดรหัสผ่านของท่านเพื่อเปิดใช้งานบัญชีและเข้าสู่ระบบ
        </p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {successMessage ? (
          <div>
            <div className="auth-success-box" role="status">
              <p className="auth-success-box__title">ยืนยันอีเมลสำเร็จ</p>
              <p style={{ margin: 0 }}>{successMessage}</p>
            </div>
            <Link to="/login" className="btn btn-primary auth-submit">
              ไปยังหน้าเข้าสู่ระบบ
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <ul className="auth-rules">
              <li>ความยาวอย่างน้อย 8 ตัวอักษร</li>
              <li>ประกอบด้วยตัวอักษรภาษาอังกฤษและตัวเลข</li>
              <li>ต้องไม่ตรงกับอีเมลผู้ใช้งาน</li>
            </ul>

            {!hasTokenFromUrl && (
              <FormField
                label="รหัสยืนยันจากอีเมล (Token)"
                htmlFor="verify-token"
                required
                helperText="ปกติระบบจะกรอกอัตโนมัติเมื่อเปิดจากลิงก์ในอีเมล"
                error={fieldErrors.token}
              >
                <input
                  id="verify-token"
                  type="text"
                  className="input-control"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.token)}
                />
              </FormField>
            )}

            <FormField
              label="อีเมลบริษัท"
              htmlFor="verify-email"
              required
              error={fieldErrors.email}
            >
              <input
                id="verify-email"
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

            <FormField
              label="ตั้งรหัสผ่าน"
              htmlFor="verify-password"
              required
              error={fieldErrors.password}
            >
              <input
                id="verify-password"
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
              label="ยืนยันรหัสผ่าน"
              htmlFor="verify-password-confirm"
              required
              error={fieldErrors.password_confirmation}
            >
              <input
                id="verify-password-confirm"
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
              {submitting ? 'กำลังยืนยัน...' : 'ยืนยันอีเมลและตั้งรหัสผ่าน'}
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
