import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectUser } from '@shared/features/auth/authSlice.js';
import { SvgIcon } from '@shared/app/components/SvgIcon/SvgIcon.jsx';
import { useI18n } from '@shared/app/i18n/useI18n.js';
import { primeManagerCopy } from './copy.js';
import { usePrimeManagerAccessQuery } from './primeManagerApi.js';
import '../../pages/SettingsPage/components/SettingsNotificationsLink/SettingsNotificationsLink.css';

export function SettingsPrimeManagerLink() {
  const user = useSelector(selectUser);
  const {language} = useI18n();
  const t = primeManagerCopy(language);
  const access = usePrimeManagerAccessQuery(user?.id, {skip: !user?.id, refetchOnMountOrArgChange: true});
  if (!user?.id || access.isFetching || access.isError || access.currentData?.allowed !== true) return null;
  return <section className="settingsNotificationsLink">
      <Link className="settingsNotificationsLink-row" to="/settings/prime-manager">
        <span className="settingsNotificationsLink-icon" aria-hidden="true" style={{background:'linear-gradient(180deg,#315b94,#243f68)'}}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6V3h8v3M3 11h18M10 11v3h4v-3"/></svg>
        </span>
        <span className="settingsNotificationsLink-copy"><strong>{t.title}</strong><span>{t.subtitle}</span></span>
        <span className="settingsNotificationsLink-chevron"><SvgIcon name="chevron-right" /></span>
      </Link>
  </section>;
}
