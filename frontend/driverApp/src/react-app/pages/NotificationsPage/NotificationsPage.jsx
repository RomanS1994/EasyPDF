import { BackButton } from '@shared/app/components/BackButton/BackButton.jsx';
import { useI18n } from '@shared/app/i18n/useI18n.js';
import { PushSettings, notificationCopy } from '../../features/push/PushSettings.jsx';
import './NotificationsPage.css';

export function NotificationsPage(){
  const {language}=useI18n();
  const t=notificationCopy(language);
  return <section className="notificationsPage pageStack">
    <header className="notificationsPage-header">
      <BackButton to="/settings" />
      <div className="appTitleBlock"><h1>{t.menuTitle}</h1><p>{t.menuDesc}</p></div>
    </header>
    <PushSettings/>
  </section>;
}
