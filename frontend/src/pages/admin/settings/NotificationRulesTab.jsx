import { useLang } from '../../../contexts/languageContextValue.js'
import { StatusBadge } from '../../../components/common/index.js'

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
      badgeVariant: 'neutral',
      badgeLabel: t('settings.notifyBadgePending'),
      description: t('settings.notifySlackDesc'),
      meta: t('settings.notifySlackMeta'),
    },
  ]
}

export default function NotificationRulesTab() {
  const { t } = useLang()
  const channels = buildChannels(t)

  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">{t('settings.notifyTitle')}</h2>
          <p className="settings-section-sub">
            {t('settings.notifySubtitle')}
          </p>
        </div>
      </div>

      <div className="settings-info-note">
        {t('settings.notifyInfoNote')}
      </div>

      <div className="settings-grid-3">
        {channels.map((channel) => (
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
