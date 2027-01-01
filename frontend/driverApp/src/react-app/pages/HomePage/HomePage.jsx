import { useSelector } from 'react-redux';

import { selectUser } from '@shared/features/auth/authSlice.js';
import { useDriverOrdersQuery } from '../../features/orders/ordersApi.js';
import { GuestStage } from './components/GuestStage/GuestStage.jsx';
import { WorkspaceOverview } from './components/WorkspaceOverview/WorkspaceOverview.jsx';

export function HomePage() {
  const user = useSelector(selectUser);
  const { data, isLoading, isError } = useDriverOrdersQuery(undefined, { skip: !user });
  const orders = data?.orders || [];

  if (!user) {
    return <GuestStage defaultMode="login" />;
  }

  return <WorkspaceOverview user={user} orders={orders} isOrdersLoading={isLoading} isOrdersError={isError} />;
}
