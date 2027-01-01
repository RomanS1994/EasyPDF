import { Outlet } from 'react-router-dom';

import { AppLayout } from './layouts/AppLayout/AppLayout.jsx';
import './App.css';

export function App({ standalone = false }) {
  return (
    <div className="appRoot">
      <AppLayout standalone={standalone}>
        <Outlet />
      </AppLayout>
    </div>
  );
}
