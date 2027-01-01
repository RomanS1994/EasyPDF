// Display-only aggregates over the already scoped dashboard response.
// Never add sums across currencies or treat a quoted trip as paid commission.
export const isActiveOrder = o => !o.archived && ['available','assigned'].includes(o.status);
export const pickupMonth = value => String(value || '').match(/^\d{4}-\d{2}/)?.[0] || '';
export function filterPeriod(orders,month) {
  return month ? orders.filter(o=>pickupMonth(o.pickupTime)===month) : orders;
}
export function monthOptions(orders) {
  const current=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit'}).format(new Date());
  return [...new Set([current,...orders.map(o=>pickupMonth(o.pickupTime)).filter(Boolean)])].sort().reverse();
}
export function financialSummaries(orders) {
  const map=new Map();
  for(const order of orders) {
    const f=order.finance;
    if(!f || f.test || ['canceled','cancelled','untracked'].includes(order.status) || !f.currency || !Number.isSafeInteger(f.grossMinor))continue;
    const g=map.get(f.currency)||{currency:f.currency,grossMinor:0,commissionMinor:0,driverNetMinor:0,completedGrossMinor:0,completedCommissionMinor:0,completedDriverNetMinor:0,paidCommissionMinor:0,dueCommissionMinor:0};
    g.grossMinor+=f.grossMinor;
    g.commissionMinor+=f.commissionMinor;
    g.driverNetMinor+=f.driverNetMinor;
    if(order.status==='completed'){
      g.completedGrossMinor+=f.grossMinor;
      g.completedCommissionMinor+=f.selfOperated?0:f.commissionMinor;
      g.completedDriverNetMinor+=f.selfOperated?f.grossMinor:f.driverNetMinor;
      if(!f.selfOperated){
        if(f.settlementStatus==='paid')g.paidCommissionMinor+=f.commissionMinor;
        else g.dueCommissionMinor+=f.commissionMinor;
      }
    }
    map.set(f.currency,g);
  }
  return [...map.values()].sort((a,b)=>a.currency.localeCompare(b.currency));
}
export function overviewMetrics(orders) {
  return {
    active:orders.filter(isActiveOrder).length,
    available:orders.filter(o=>!o.archived&&o.status==='available').length,
    completed:orders.filter(o=>o.status==='completed').length,
    testCount:orders.filter(o=>o.finance?.test).length,
    commission:financialSummaries(orders),
  };
}
