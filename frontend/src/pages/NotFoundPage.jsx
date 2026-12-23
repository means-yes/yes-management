import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { LanguageSwitcher } from '../components/common/index.js'
import ThemeToggle from '../components/common/ThemeToggle.jsx'
import { getDefaultRouteForRole } from '../config/navigation.js'
import { useAuth } from '../contexts/authContextValue.js'
import { useLang } from '../contexts/languageContextValue.js'
import './not-found.css'

const BG_ROWS = [
  { id: 'r1', dir: 'left', speed: '34s' },
  { id: 'r2', dir: 'right', speed: '40s' },
  { id: 'r3', dir: 'left', speed: '30s' },
  { id: 'r4', dir: 'right', speed: '38s' },
  { id: 'r5', dir: 'left', speed: '44s' },
  { id: 'r6', dir: 'right', speed: '32s' },
]

const BG_ITEMS = Array.from({ length: 10 }, (_, i) => i)

export default function NotFoundPage() {
  const { isAuthenticated, loading, role } = useAuth()
  const { t } = useLang()
  const location = useLocation()

  const homeTarget = getDefaultRouteForRole(role)
  const primaryTarget = isAuthenticated ? homeTarget : '/login'

  useEffect(() => {
    const prevTitle = document.title
    document.title = `${t('notFound.code')} — ${t('notFound.title')} | Yes Attendance`
    return () => {
      document.title = prevTitle
    }
  }, [t])

  return (
    <div className="nf-page">
      <div className="nf-bg-marquee" aria-hidden="true">
        {BG_ROWS.map((row) => (
          <div
            key={row.id}
            className={`nf-bg-row nf-bg-row--${row.dir}`}
            style={{ '--nf-speed': row.speed }}
          >
            <div className="nf-bg-track">
              {BG_ITEMS.map((n) => (
                <span key={`a-${n}`} className="nf-bg-word">
                  {t('notFound.code')}
                </span>
              ))}
              {BG_ITEMS.map((n) => (
                <span key={`b-${n}`} className="nf-bg-word">
                  {t('notFound.code')}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <header className="nf-topbar">
        <Link to={loading ? '/' : primaryTarget} className="nf-brand">
          <div className="brand-mark">
            <img src="/Yes-Attendance_logo.svg" alt="Yes Attendance" />
          </div>
          <span className="nf-brand__title">Yes Attendance</span>
        </Link>
        <div className="nf-controls">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
      </header>

      <main id="main-content" className="nf-main">
        <section className="nf-card" aria-labelledby="nf-title">
          <p className="nf-code" aria-hidden="true">
            {t('notFound.code')}
          </p>
          <h1 id="nf-title" className="nf-title">
            {t('notFound.title')}
          </h1>
          <p className="nf-desc">{t('notFound.description')}</p>

          <div className="nf-path-box">
            <span className="nf-path-label">{t('notFound.pathLabel')}</span>
            <code className="nf-path-value">{location.pathname}</code>
          </div>

          <div className="nf-actions">
            {loading ? (
              <button type="button" className="btn btn-primary nf-btn" disabled>
                {t('common.loading')}
              </button>
            ) : (
              <Link to={primaryTarget} replace className="btn btn-primary nf-btn">
                {t('notFound.goBack')}
              </Link>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}
