import { baseApi } from '@shared/app/api/baseApi.js';

export const primeManagerApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    primeManagerAccess: builder.query({
      query: () => ({ url: '/prime-manager/access', cache: 'no-store' }),
      keepUnusedDataFor: 0,
    }),
    primeManagerDashboard: builder.query({
      query: () => ({ url: '/prime-manager/dashboard', cache: 'no-store' }),
      keepUnusedDataFor: 0,
    }),
    primeManagerAction: builder.mutation({
      query: ({ id, ...body }) => ({ url: "/prime-manager/orders/" + encodeURIComponent(id) + "/action", method: "POST", body, cache: "no-store" }),
    }),
    primeManagerEdit: builder.mutation({
      query: ({ id, ...body }) => ({ url: '/prime-manager/orders/' + encodeURIComponent(id), method: 'PATCH', body, cache: 'no-store' }),
    }),
  }),
});

export const { usePrimeManagerAccessQuery, usePrimeManagerDashboardQuery, usePrimeManagerEditMutation, usePrimeManagerActionMutation } = primeManagerApi;
