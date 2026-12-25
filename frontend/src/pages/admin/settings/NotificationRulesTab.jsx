import { useState } from 'react'
import { useLang } from '../../../contexts/languageContextValue.js'
import { StatusBadge } from '../../../components/common/index.js'
import NotificationSettingsPanel from '../notifications/NotificationSettingsPanel.jsx'

const SECTION_TABS = [
  { id: 'rules', labelKey: 'notifications.tabs.rules' },
  { id: 'slack', labelKey: 'settings.notifyTabChannels' },
]

function buildChannels(t) {
  return [
    {
      id: 'email',
      title: t('settings.notifyEmailTitle'),
      active: true,
      badgeVariant: 'success',
      badgeLabel: t('settings.notifyBadgeActive'),
      description: t('settings.notifyEmailDesc'),
      meta: t('settings.notifyEmailMeta'),
    },
    {
      id: 'line',
      title: t('settings.notifyLineTitle'),
      active: false,
      badgeVariant: 'neutral',
      badgeLabel: t('settings.notifyBadgePending'),
      description: t('settings.notifyLineDesc'),
      meta: t('settings.notifyLineMeta'),
    },
    {
      id: 'slack',
      title: t('settings.notifySlackTitle'),
      active: false,
      badgeVariant: 'info',
      badgeLabel: t('settings.notifyBadgePerCompany'),
      description: t('settings.notifySlackDesc'),
      meta: t('settings.notifySlackMeta'),
    },
  ]
}

/** กติกาการแจ้งเตือนและช่องทาง (Super admin) · ย้ายมาจากหน้าการแจ้งเตือน 25 ธ.ค. 2569 */
export default function NotificationRulesTab() {
  const { t } = useLang()
  const [section, setSection] = useState('rules')

  return (
    <div className="settings-card-stack">
      <div className="settings-tabs-bar" role="tablist" aria-label={t('settings.tabNotify')}>
        {SECTION_TABS.map(({ id, labelKey }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            className={`settings-tab-btn ${section === id ? 'settings-tab-btn--active' : ''}`}
            onClick={() => setSection(id)}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {section === 'slack' && <ChannelOverview />}
      <NotificationSettingsPanel section={section} />
    </div>
  )
}

function ChannelOverview() {
  const { t } = useLang()

  return (
    <>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">{t('settings.notifyTitle')}</h2>
          <p className="settings-section-sub">
            {t('settings.notifySubtitle')}
          </p>
        </div>
      </div>

      <div className="settings-grid-3">
        {buildChannels(t).map((channel) => (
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
    </>
  )
}
