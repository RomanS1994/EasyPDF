import {baseApi} from '@shared/app/api/baseApi.js';
export const pushApi=baseApi.injectEndpoints({
  endpoints:builder=>({
    pushConfig:builder.query({query:()=>'/me/push/config'}),
    subscribePush:builder.mutation({query:body=>({url:'/me/push/subscribe',method:'POST',body})}),
    unsubscribePush:builder.mutation({query:body=>({url:'/me/push/unsubscribe',method:'POST',body})}),
    testPush:builder.mutation({query:body=>({url:'/me/push/test',method:'POST',body})}),
  })
});
export const {usePushConfigQuery,useSubscribePushMutation,useUnsubscribePushMutation,useTestPushMutation}=pushApi;
