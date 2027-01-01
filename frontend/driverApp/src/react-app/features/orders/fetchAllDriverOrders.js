// Full driver data, not a silently truncated first page. Reject a partial
// result on network error or changed identity; use one large page for usual accounts.
export async function fetchAllDriverOrders(fetchPage, stillCurrent = () => true, pageSize = 1000, maxPages = 20) {
  const orders = new Map();
  for (let page = 1; page <= maxPages; page++) {
    if (!stillCurrent()) return { error: { status: 'CUSTOM_ERROR', error: 'Session changed' } };
    const result = await fetchPage(page, pageSize);
    if (!stillCurrent()) return { error: { status: 'CUSTOM_ERROR', error: 'Session changed' } };
    if (result.error) return { error: result.error };
    const batch = result.data?.orders;
    if (!Array.isArray(batch)) return { error: { status: 'CUSTOM_ERROR', error: 'Invalid orders response' } };
    for (const order of batch) if (order?.id) orders.set(order.id, order);
    if (batch.length < pageSize) return { data: { orders: [...orders.values()] } };
  }
  return { error: { status: 'CUSTOM_ERROR', error: 'Orders limit reached; narrow the date range' } };
}
