import { StatusBadge } from '../components/common/index.js'

/**
 * Temporary placeholder page for routes under development.
 */
export default function PlaceholderPage({ title, featureLabel, description }) {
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
        {description || 'This page is currently under development.'}
      </p>
    </section>
  )
}
