// Prime operational amounts are not evidence of payment or tax treatment. Keep
// them separate from the legacy income totals and never combine currencies.
export const isPrimeOrder = order => order?.source === 'prime-transfer';
const meta = order => order?.metadata?.primeManagement || {};
const prime = order => order?.metadata?.primeTransfer || {};
const testLabel = /(?:^|[^\p{L}\p{N}])(?:test|тест)(?:$|[^\p{L}\p{N}])/iu;
export const isPrimeTestOrder = order => isPrimeOrder(order) && (meta(order).isTest === true || testLabel.test(String(order?.contractData?.customer?.name || order?.customer?.name || '')) || /^(test|тест)$/iu.test(String(order?.contractData?.comment || prime(order).note || '').trim()));
export const isPrimeCanceledOrder = order => isPrimeOrder(order) && (meta(order).status === 'canceled' || order?.status === 'canceled');
export const isPrimeExcludedOrder = order => isPrimeTestOrder(order) || isPrimeCanceledOrder(order);
export function parsePrimeQuotedPrice(order) {
  const match = String(prime(order).originalPrice || order?.contractData?.originalQuotedPrice || '').trim().match(/^(\d+)(?:[.,](\d{1,2}))?\s*(EUR|CZK|USD)$/);
  if (!match) return null;
  const grossMinor = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(grossMinor) && grossMinor <= 100_000_000 ? { grossMinor, currency: match[3] } : null;
}
function validTimestamp(value) { return typeof value === 'string' && value.trim() !== '' && Number.isFinite(Date.parse(value)); }
export function primeOperationalAmounts(order) {
  if (!isPrimeOrder(order) || isPrimeExcludedOrder(order)) return null;
  const { status, assignedDriver, completedAt } = meta(order);
  const creatorId = order.createdByUserId || order.createdBy?.id;
  const assignedId = order.userId || order.user?.id;
  const quote = parsePrimeQuotedPrice(order);
  // The actual accepted driver is recorded atomically and not inferred from a
  // historical timestamp, generated PDF or arbitrary user contact fields.
  const actualAssignment = assignedDriver && typeof assignedDriver === 'object' && String(assignedDriver.driverName || '').trim() && String(assignedDriver.driverPhone || '').trim() && String(assignedDriver.vehicle || '').trim();
  if (!quote || !creatorId || !assignedId || !actualAssignment || !['assigned','completed'].includes(status)) return { state: 'unverified' };
  const state = status === 'completed' && validTimestamp(completedAt) ? 'completed' : 'planned';
  const commissionMinor = creatorId === assignedId ? 0 : Math.floor((quote.grossMinor * 1000 + 5000) / 10000);
  return { ...quote, state, commissionMinor, balanceMinor: quote.grossMinor - commissionMinor };
}
export function summarizePrimeOperations(orders = []) {
  const rows = new Map(); let unverifiedCount = 0;
  for (const order of orders) {
    const info = primeOperationalAmounts(order);
    if (!info) continue;
    if (info.state === 'unverified') { unverifiedCount++; continue; }
    const key = `${info.state}:${info.currency}`;
    const row = rows.get(key) || { state: info.state, currency: info.currency, count: 0, grossMinor: 0, commissionMinor: 0, balanceMinor: 0 };
    row.count++; row.grossMinor += info.grossMinor; row.commissionMinor += info.commissionMinor; row.balanceMinor += info.balanceMinor;
    rows.set(key,row);
  }
  return { rows: [...rows.values()].sort((a,b) => a.state.localeCompare(b.state) || a.currency.localeCompare(b.currency)), unverifiedCount };
}
export const primeLedgerCopy = {
  uk:{title:'Prime-Transfer · операційний облік',note:'Окремо від інших доходів. Суми за бронюваннями, не підтвердження оплати, фактури чи податкового обліку. Валюти не об’єднуються.',completed:'Підтверджено виконання',planned:'Призначено · очікує завершення',gross:'Повна сума',fee:'Комісія Prime-Transfer (10%, якщо застосовується)',balance:'Залишок (арифметично)',count:'Поїздки',unverified:'Не включено до сум: непідтверджені дані',legacy:'Підсумки вище не включають Prime-Transfer.',header:'Інші замовлення'},
  cs:{title:'Prime-Transfer · provozní přehled',note:'Odděleně od ostatních příjmů. Částky rezervací nejsou potvrzením úhrady, fakturace ani daňového zacházení. Měny se nesčítají.',completed:'Potvrzené dokončení',planned:'Přiřazeno · čeká na dokončení',gross:'Plná částka',fee:'Provize Prime-Transfer (10 %, pokud platí)',balance:'Zůstatek (výpočtem)',count:'Jízdy',unverified:'Nezahrnuto: neověřené údaje',legacy:'Výše uvedené součty nezahrnují Prime-Transfer.',header:'Ostatní objednávky'},
  en:{title:'Prime-Transfer · operational ledger',note:'Separate from other income. Booking values are not proof of payment, invoices or tax treatment. Currencies are not combined.',completed:'Completion confirmed',planned:'Assigned · awaiting completion',gross:'Full amount',fee:'Prime-Transfer commission (10% where applicable)',balance:'Arithmetic balance',count:'Trips',unverified:'Not included in totals: unverified details',legacy:'The totals above exclude Prime-Transfer.',header:'Other orders'},
};
