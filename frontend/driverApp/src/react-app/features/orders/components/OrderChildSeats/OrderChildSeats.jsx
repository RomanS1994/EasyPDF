import {useI18n} from '@shared/app/i18n/useI18n.js';
import {readOrderChildSeats} from './orderChildSeats.js';
import './OrderChildSeats.css';

export function OrderChildSeats({order,compact=false}){
  const {t}=useI18n();
  const seats=readOrderChildSeats(order);
  if(!seats.known||(compact&&!seats.total)) return null;
  return <section className={`orderChildSeats${compact?' orderChildSeats--compact':''}${seats.total?' orderChildSeats--required':''}`} aria-label={t('contract.childSeatsSummary')}>
    <div className="orderChildSeats-title">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10" cy="5" r="2"/><path d="M5 8v7a4 4 0 0 0 4 4h9m-8-10 2 5h4l3 5M3 19h2m12 0v2M8 19v2"/></svg>
      <strong>{t('contract.childSeatsSummary')}{seats.total?` · ${seats.total}`:''}</strong>
    </div>
    {seats.total?<ul className="orderChildSeats-items">{seats.items.map(item=><li key={item.type}><span>{t(item.label)}</span><b>×{item.count}</b></li>)}</ul>:<p>{t('contract.noChildSeats')}</p>}
  </section>;
}
