import { StatusBadge } from '../components/common/index.js'

/**
 * หน้าโครงร่างชั่วคราวสำหรับ Phase 0 เพื่อยืนยันโครงสร้างเส้นทาง (Router) และสิทธิ์การแสดงผลเมนู
 * จะถูกแทนที่ด้วยหน้าจริงของแต่ละ Feature ใน Phase 1–3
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
        {description || 'หน้านี้อยู่ระหว่างเตรียมการพัฒนาตามแผนการดำเนินงาน'}
      </p>
    </section>
  )
}
