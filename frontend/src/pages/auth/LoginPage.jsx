import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  ErrorMessage,
  FormField,
  LanguageSwitcher,
  PasswordInput,
} from '../../components/common/index.js'
import { getDefaultRouteForRole } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { getLoginReturnPath } from '../../utils/loginReturnPath.js'
import './auth.css'

const DEV_SAMPLE_ACCOUNTS = [
  { label: 'Super Admin', email: 'sa.demo@example.com' },
  { label: 'Admin', email: 'admin.demo@example.com' },
  { label: 'HR', email: 'hr.demo@example.com' },
  { label: 'Lead', email: 'lead.demo@example.com' },
  { label: 'Employee', email: 'emp.demo@example.com' },
]

// "จดจำฉัน": จำเฉพาะอีเมลไว้ในเบราว์เซอร์เครื่องนี้ ครั้งถัดไปหน้า login เติมอีเมลและติ๊กไว้ให้ ผู้ใช้กรอกรหัสผ่านเอง
// ห้ามเก็บรหัสผ่านใน localStorage เพราะไม่เข้ารหัสและสคริปต์ในหน้าอ่านได้
const REMEMBER_EMAIL_KEY = 'yes.login.rememberedEmail'
// key ของรุ่นทดลองที่เก็บ token แทนรหัสผ่าน (เลิกใช้ 16 ธ.ค. 2569) ลบทิ้งเมื่อเปิดหน้า login
const RETIRED_REMEMBER_KEY = 'yes.login.remembered'

function readRememberedEmail() {
  try {
    window.localStorage.removeItem(RETIRED_REMEMBER_KEY)
    return window.localStorage.getItem(REMEMBER_EMAIL_KEY) || ''
  } catch {
    return ''
  }
}

function writeRememberedEmail(email) {
  try {
    if (email) window.localStorage.setItem(REMEMBER_EMAIL_KEY, email)
    else window.localStorage.removeItem(REMEMBER_EMAIL_KEY)
  } catch {
    // เบราว์เซอร์ปิด storage (เช่น โหมดส่วนตัวบางแบบ) ก็ยังเข้าระบบได้ตามปกติ แค่ไม่ถูกจดจำ
  }
}

export default function LoginPage() {
  const { isAuthenticated, role, isDevMode, login } = useAuth()
  const { t } = useLang()
  const navigate = useNavigate()
  const location = useLocation()

  const [savedEmail] = useState(readRememberedEmail)
  const [email, setEmail] = useState(savedEmail)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(savedEmail !== '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  const isMobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches

  // หน้าที่เปิดจากลิงก์ก่อนเข้าสู่ระบบมาก่อน ถ้าไม่มีให้ไปหน้าเริ่มต้นตาม role
  function getTargetPath(userRole) {
    return (
      getLoginReturnPath(location.state?.from) ??
      (isMobile ? '/attendance' : getDefaultRouteForRole(userRole))
    )
  }

  if (isAuthenticated) {
    return <Navigate to={getTargetPath(role)} replace />
  }

  const fieldErrors = error?.errors || {}

  function getErrorTitleByCode(code) {
    const key = `auth.errors.${code}`
    const translated = t(key)
    return translated !== key ? translated : t('auth.errors.DEFAULT')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    const trimmedEmail = email.trim()
    try {
      const nextUser = await login({ email: trimmedEmail, password, remember })
      writeRememberedEmail(remember ? trimmedEmail : '')
      navigate(getTargetPath(nextUser?.role), { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-heading">
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div className="auth-brand">
            <div className="brand-mark brand-mark--lg">
              <img src="/Yes-Attendance_logo.svg" alt="Yes Attendance" />
            </div>
            <div>
              <h1 className="auth-brand__title">Yes Attendance</h1>
              <p className="auth-brand__subtitle">{t('auth.brandSubtitle')}</p>
            </div>
          </div>
          <LanguageSwitcher />
        </div>

        <h2 id="login-heading" className="auth-heading">
          {t('auth.signIn')}
        </h2>
        <p className="auth-lead">{t('auth.signInLead')}</p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage
              title={getErrorTitleByCode(error.code)}
              error={error}
              showCode
              onDismiss={() => setError(null)}
            />
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <FormField
            label={t('auth.companyEmail')}
            htmlFor="login-email"
            required
            error={fieldErrors.email}
          >
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              className="input-control"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t('auth.emailPlaceholder')}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </FormField>

          <FormField
            label={t('auth.password')}
            htmlFor="login-password"
            required
            error={fieldErrors.password}
          >
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t('auth.passwordPlaceholder')}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.password)}
            />

          </FormField>

          <label
            htmlFor="login-remember"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              minHeight: '44px',
              marginBottom: '8px',
              fontSize: '14px',
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <input
              id="login-remember"
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              disabled={submitting}
            />
            <span>{t('auth.rememberMe')}</span>
          </label>

          <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
            {submitting ? t('auth.signingIn') : t('auth.signIn')}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/forgot-password">{t('auth.forgotPasswordLink')}</Link>
          <Link to="/verify-email">{t('auth.verifyEmailLink')}</Link>
        </div>

        {isDevMode && (
          <div className="auth-dev-box">
            <strong>{t('auth.devMockTitle')}</strong> {t('auth.devMockDesc')}
            <div className="auth-dev-box__list">
              {DEV_SAMPLE_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  className="auth-dev-chip"
                  onClick={() => {
                    setEmail(account.email)
                    setPassword('Demo1234')
                    setError(null)
                  }}
                >
                  {account.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  )
}
