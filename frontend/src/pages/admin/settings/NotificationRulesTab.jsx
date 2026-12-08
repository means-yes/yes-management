import { StatusBadge } from '../../../components/common/index.js'

const CHANNELS = [
  {
    id: 'email',
    title: 'Email (SMTP / Transactional)',
    active: true,
    badgeVariant: 'success',
    badgeLabel: 'เปิดใช้งานหลัก',
    description: 'ส่งการแจ้งเตือนอัตโนมัติสำหรับทุกเหตุการณ์สำคัญในระบบ',
    meta: 'รองรับการแจ้งเตือนการอนุมัติใบลา คำขอแก้ไขเวลา ครบกำหนดทดลองงาน และการตั้งค่าบัญชี',
  },
  {
    id: 'line',
    title: 'LINE Messaging API',
    active: false,
    badgeVariant: 'neutral',
    badgeLabel: 'รอดำเนินการ',
    description: 'รองรับการขยายเพื่อเชื่อมต่อ LINE OA ในระยะถัดไป',
    meta: 'พร้อมเชื่อมต่อผ่าน Webhook และ Channel Access Token เมื่อเปิดใช้งานในระยะถัดไป',
  },
  {
    id: 'slack',
    title: 'Slack Webhook / Bot API',
    active: false,
    badgeVariant: 'neutral',
    badgeLabel: 'รอดำเนินการ',
    description: 'รองรับการขยายเพื่อเชื่อมต่อ Slack Webhook ในระยะถัดไป',
    meta: 'เหมาะสำหรับการแจ้งเตือนสรุปประจำวันไปยังช่องสื่อสารของแต่ละทีม',
  },
]

export default function NotificationRulesTab() {
  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">ภาพรวมช่องทางการแจ้งเตือนของระบบ</h2>
          <p className="settings-section-sub">
            สถานะช่องทางการส่งข้อความแจ้งเตือนอัตโนมัติขององค์กร
          </p>
        </div>
      </div>

      <div className="settings-info-note">
        การตั้งค่ารายละเอียดกติกาการแจ้งเตือนรายเหตุการณ์ (ผู้รับและระยะเวลาแจ้งเตือนล่วงหน้า)
        จะเปิดให้จัดการเต็มรูปแบบในเมนู &ldquo;การแจ้งเตือน&rdquo; (Feature 11)
      </div>

      <div className="settings-grid-3">
        {CHANNELS.map((channel) => (
          <article
            key={channel.id}
            className={`ch-card ${channel.active ? 'ch-card--active' : ''}`}
          >
            <div className="ch-card__head">
              <h3 className="ch-card__title">{channel.title}</h3>
              <StatusBadge variant={channel.badgeVariant} label={channel.badgeLabel} />
            </div>
            <p className="ch-card__desc">{channel.description}</p>
            <div className="ch-card__meta">{channel.meta}</div>
          </article>
        ))}
      </div>
    </div>
  )
}
