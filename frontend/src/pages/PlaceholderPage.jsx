import { StatusBadge } from '../components/common/index.js'
import { useLang } from '../contexts/languageContextValue.js'

export default function PlaceholderPage({ title, featureLabel, description }) {
  const { t } = useLang()
  return (
    <section className="card">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          flexWrap: 'wrap',
          marginBottom: '0.75rem',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>{title}</h2>
        {featureLabel && <StatusBadge variant="info" label={featureLabel} showDot={false} />}
      </div>
      <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
        {description || t('common.underDevelopment')}
      </p>
    </section>
  )
}
