import {useEffect} from 'react';
import {useSelector} from 'react-redux';
import {baseApi} from './baseApi.js';
import {selectToken,selectUser} from '../../features/auth/authSlice.js';

const api=baseApi.injectEndpoints({endpoints:builder=>({
  getAvailableOrderCount:builder.query({
    query:()=>'/orders/available/count',
    providesTags:[{type:'AvailableOrders',id:'LIST'}],
  }),
})});

// The account ID is the cache key, never a request parameter. The server
// derives visibility from the authenticated session; no other driver's count
// is accessible. Both badges share this cache, so there is only one poller.
export function useAvailableOrderCount({watch=false}={}) {
  const user=useSelector(selectUser),token=useSelector(selectToken);
  const enabled=Boolean(user?.id&&token);
  const {currentData,isError,refetch}=api.useGetAvailableOrderCountQuery(user?.id,{skip:!enabled,refetchOnMountOrArgChange:watch});
  useEffect(()=>{
    if(!watch||!enabled)return;
    const refresh=()=>{if(document.visibilityState==='visible')void refetch();};
    const onMessage=event=>{if(event.data?.type==='doctra:available-orders')refresh();};
    const timer=setInterval(refresh,15000);
    document.addEventListener('visibilitychange',refresh);
    navigator.serviceWorker?.addEventListener('message',onMessage);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);navigator.serviceWorker?.removeEventListener('message',onMessage);};
  },[watch,enabled,refetch]);
  return enabled&&!isError&&Number.isSafeInteger(currentData?.count)&&currentData.count>0?currentData.count:0;
}
