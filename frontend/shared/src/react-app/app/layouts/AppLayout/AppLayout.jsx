import { useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';

import { AuthSessionErrorModal } from '../../components/AuthSessionErrorModal/AuthSessionErrorModal.jsx';
import { SubscriptionExpiredNotice } from '../../components/SubscriptionExpiredNotice/SubscriptionExpiredNotice.jsx';
import { BottomTabs } from '../../components/BottomTabs/BottomTabs.jsx';
import { GlobalRequestLoader } from '../../components/RequestLoader/RequestLoader.jsx';
import { SessionNotice } from '../../components/SessionNotice/SessionNotice.jsx';
import { selectToken, selectUser } from '../../../features/auth/authSlice.js';
import './AppLayout.css';

export function AppLayout({ children, standalone = false }) {
  const location = useLocation();
  const token = useSelector(selectToken);
  const user = useSelector(selectUser);
  const showBottomTabs = Boolean(token && user && !standalone);
  const isHomeScreen = location.pathname === '/' && showBottomTabs;
  const layoutClassName = [
    'appLayout',
    standalone ? 'appLayout--standalone' : 'appLayout--workspace',
    showBottomTabs ? 'appLayout--withNav' : '',
    isHomeScreen ? 'appLayout--home' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={layoutClassName}>
      <GlobalRequestLoader />
      <AuthSessionErrorModal />
      <SubscriptionExpiredNotice />
      <SessionNotice />
      <div className="appLayout-workspaceBody">
        <div className="pageContainer">
          <main className="appLayout-main">{children}</main>
        </div>
      </div>

      {showBottomTabs ? <BottomTabs /> : null}
    </div>
  );
}
