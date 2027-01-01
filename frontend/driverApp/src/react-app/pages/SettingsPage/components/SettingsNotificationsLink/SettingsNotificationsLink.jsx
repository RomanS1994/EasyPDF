import { Link } from 'react-router-dom';
import { SvgIcon } from '@shared/app/components/SvgIcon/SvgIcon.jsx';
import { useI18n } from '@shared/app/i18n/useI18n.js';
import { notificationCopy } from '../../../../features/push/PushSettings.jsx';
import './SettingsNotificationsLink.css';

export function SettingsNotificationsLink(){
  const {language}=useI18n();
  const t=notificationCopy(language);
  return <section className="settingsNotificationsLink">
    <Link className="settingsNotificationsLink-row" to="/settings/notifications">
      <span className="settingsNotificationsLink-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
      </span>
      <span className="settingsNotificationsLink-copy"><strong>{t.menuTitle}</strong><span>{t.menuDesc}</span></span>
      <span className="settingsNotificationsLink-chevron" aria-hidden="true"><SvgIcon name="chevron-right" /></span>
    </Link>
  </section>;
}
