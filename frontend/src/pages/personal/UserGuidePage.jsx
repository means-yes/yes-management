import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../../contexts/languageContextValue.js'
import './userGuide.css'

const GUIDE_SECTIONS = [
  {
    id: 'gettingStarted',
    route: '/profile',
    icon: 'compass',
    steps: ['login', 'mobileNav', 'themeLang', 'password'],
  },
  {
    id: 'attendance',
    route: '/attendance',
    icon: 'clock',
    steps: ['checkIn', 'checkOut', 'calendar', 'correction', 'earlyLeave'],
  },
  {
    id: 'leave',
    route: '/leave',
    icon: 'calendar',
    steps: ['quota', 'request', 'track'],
  },
  {
    id: 'myAssets',
    route: '/my-assets',
    icon: 'box',
    steps: ['view', 'request'],
  },
  {
    id: 'feedbackProfile',
    route: '/feedback',
    icon: 'message',
    steps: ['feedback', 'updates', 'profile'],
  },
]

function SectionIcon({ type }) {
  const props = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '2',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  }
  switch (type) {
    case 'compass':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
        </svg>
      )
    case 'clock':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 14" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      )
    case 'box':
      return (
        <svg {...props}>
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </svg>
      )
    case 'message':
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      )
    default:
      return null
  }
}

/**
 * หน้าคู่มือการใช้งานเบื้องต้น (เฉพาะเมนูพนักงานทั่วไป · Mobile-first)
 * ข้อความทั้งหมดอ่านจาก i18n userGuide.* และไม่ hard-code ค่ากติกาธุรกิจ
 */
export default function UserGuidePage() {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  const [openIds, setOpenIds] = useState(() => new Set(['gettingStarted']))

  const trimmedQuery = query.trim().toLowerCase()

  const filteredSections = useMemo(() => {
    return GUIDE_SECTIONS.map((sec) => {
      const title = t(`userGuide.sections.${sec.id}.title`)
      const summary = t(`userGuide.sections.${sec.id}.summary`)
      const steps = sec.steps.map((stepKey) => ({
        key: stepKey,
        title: t(`userGuide.sections.${sec.id}.steps.${stepKey}.title`),
        body: t(`userGuide.sections.${sec.id}.steps.${stepKey}.body`),
      }))
      const linkLabel = t(`userGuide.sections.${sec.id}.linkLabel`)

      if (!trimmedQuery) {
        return { ...sec, title, summary, steps, linkLabel }
      }

      const sectionMatch =
        title.toLowerCase().includes(trimmedQuery) ||
        summary.toLowerCase().includes(trimmedQuery)
      const matchingSteps = sectionMatch
        ? steps
        : steps.filter(
            (s) =>
              s.title.toLowerCase().includes(trimmedQuery) ||
              s.body.toLowerCase().includes(trimmedQuery),
          )

      if (matchingSteps.length === 0) return null
      return { ...sec, title, summary, steps: matchingSteps, linkLabel }
    }).filter(Boolean)
  }, [t, trimmedQuery])

  function toggleSection(id) {
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  return (
    <div className="guide-page">
      {/* แถวหัว + ช่องค้นหาหัวข้อคู่มือ */}
      <section className="guide-hero" aria-label={t('userGuide.heroTitle')}>
        <div className="guide-hero__text">
          <h2 className="guide-hero__title">{t('userGuide.heroTitle')}</h2>
          <p className="guide-hero__desc">{t('userGuide.heroDesc')}</p>
        </div>

        <div className="guide-search">
          <svg className="guide-search__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
          <input
            type="search"
            className="guide-search__input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('userGuide.searchPlaceholder')}
            aria-label={t('userGuide.searchPlaceholder')}
          />
          {query && (
            <button
              type="button"
              className="guide-search__clear"
              onClick={() => setQuery('')}
              aria-label={t('userGuide.clearSearch')}
            >
              ✕
            </button>
          )}
        </div>
      </section>

      {/* รายการหัวข้อคู่มือแบบ Accordion */}
      {filteredSections.length === 0 ? (
        <section className="guide-empty" role="status">
          <p>{t('userGuide.noResults')}</p>
          <button type="button" className="btn btn-secondary" onClick={() => setQuery('')}>
            {t('userGuide.clearSearch')}
          </button>
        </section>
      ) : (
        <div className="guide-list">
          {filteredSections.map((sec) => {
            const isOpen = trimmedQuery ? true : openIds.has(sec.id)
            const panelId = `guide-panel-${sec.id}`
            return (
              <section key={sec.id} className="guide-card">
                <button
                  type="button"
                  className={`guide-card__head ${isOpen ? 'is-open' : ''}`}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleSection(sec.id)}
                >
                  <span className="guide-card__icon">
                    <SectionIcon type={sec.icon} />
                  </span>
                  <span className="guide-card__meta">
                    <span className="guide-card__title">{sec.title}</span>
                    <span className="guide-card__summary">{sec.summary}</span>
                  </span>
                  <svg className="guide-card__chevron" viewBox="0 0 24 24" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {isOpen && (
                  <div id={panelId} className="guide-card__body">
                    <ol className="guide-steps">
                      {sec.steps.map((step, idx) => (
                        <li key={step.key} className="guide-step">
                          <span className="guide-step__num" aria-hidden="true">
                            {idx + 1}
                          </span>
                          <div className="guide-step__content">
                            <h3 className="guide-step__title">{step.title}</h3>
                            <p className="guide-step__text">{step.body}</p>
                          </div>
                        </li>
                      ))}
                    </ol>

                    <div className="guide-card__foot">
                      <Link to={sec.route} className="btn btn-secondary guide-card__link">
                        {sec.linkLabel}
                      </Link>
                    </div>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      <p className="guide-note">{t('userGuide.policyNote')}</p>
    </div>
  )
}
