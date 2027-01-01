import { useState, useMemo, useRef, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectUser } from '@shared/features/auth/authSlice.js';
import { useI18n } from '@shared/app/i18n/useI18n.js';
import { usePrimeManagerAccessQuery, usePrimeManagerDashboardQuery, usePrimeManagerEditMutation, usePrimeManagerActionMutation } from '../../features/primeManager/primeManagerApi.js';
import { primeManagerCopy } from '../../features/primeManager/copy.js';
import {filterPeriod,monthOptions,overviewMetrics,financialSummaries,isActiveOrder} from './overview.js';
import './PrimeManagerPage.css';

const icons = {
  overview: <><path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/></>,
  completed: <><rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/></>,
  pending: <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>,
  filter: <><path d="M3 5h18M6 12h12M9 19h6"/><circle cx="8" cy="5" r="1.5" fill="currentColor"/><circle cx="16" cy="12" r="1.5" fill="currentColor"/></>,
  briefcase: <><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6V3h8v3M3 11h18M10 11v3h4v-3"/></>,
  calendar: <><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M8 14h8M8 18h5"/></>,
  orders: <><path d="M3 15v-4l3-7h12l3 7v4M5 18v2M19 18v2"/><rect x="3" y="11" width="18" height="7" rx="2"/><path d="M6 14h2m8 0h2"/></>,
  drivers: <><circle cx="10" cy="7" r="3.5"/><path d="M3 20v-1a7 7 0 0 1 14 0v1H3M17 4a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/></>,
  finance: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v4c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 9v4c0 1.7 3.6 3 8 3s8-1.3 8-3V9M4 13v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4"/></>,
  history: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  refresh: <><path d="M20 11a8 8 0 1 0-2 6M20 3v8h-8"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  edit: <><path d="m15 4 5 5M4 20l5-1L21 7l-4-4L5 15z"/></>,
  car: <><path d="M3 15v-4l3-7h12l3 7v4M5 18v2M19 18v2"/><rect x="3" y="11" width="18" height="7" rx="2"/><path d="M6 14h2m8 0h2"/></>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
  shield: <><path d="M12 3 4 6v5c0 6 3.5 9 8 10 4.5-1 8-4 8-10V6z"/><path d="m9 12 2 2 4-4"/></>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5m0 4h.01"/></>,

};
function Icon({name}) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

const locales={uk:'uk-UA',cs:'cs-CZ',en:'en-GB'};
function fmtMoney(value, currency, language, compact=false) {
  if (value == null || !Number.isSafeInteger(Number(value)) || !currency) return '—';
  try { return new Intl.NumberFormat(locales[language] || 'en-GB',{style:'currency',currency,...(compact?{currencyDisplay:'narrowSymbol'}:{})}).format(Number(value)/100); }
  catch { return (Number(value)/100).toFixed(2)+' '+currency; }
}
function fmtDate(value,language) {
  if (!value) return '—';
  const date=new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(locales[language] || 'en-GB',{dateStyle:'medium',timeStyle:'short'}).format(date);
}
function inputDate(value) {
  if (!value) return '';
  const naive=String(value).replace(' ','T');
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(naive)) return naive.slice(0,16);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function pickupHasPassed(value) {
  const local=inputDate(value);
  const now=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
  return Boolean(local && local < now);
}
function textValue(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(textValue).filter(Boolean).join(' · ');
  if(v.type && v.count != null) return String(v.type)+' ×'+String(v.count);
  return v.label || v.name || v.address || v.formattedAddress || v.value || v.model || v.type || '';
}
function translate(t,value) { 
  if(value == null || value==='') return t.missing;
  if (typeof value === 'object') return textValue(value) || '—';
  return t[String(value).toLowerCase()] || (value==='not-sent'?t.notSent:String(value));
}
function Field({label,value,t,wide=false}) { return <div className={wide?"pmField pmField--wide":"pmField"}><dt>{label}</dt><dd>{textValue(value) || t.missing}</dd></div>; }
function DriverDetails({driver,t,showTaxNote=true}) {
  if(!driver) return <p className="pmMuted">{t.unassigned}</p>;
  return <>{showTaxNote&&<p className="pmMuted pmDisclaimer">{t.taxProfileNote}</p>}<dl className="pmFields pmDriverFields">
    <Field label={t.businessName} value={driver.businessName || driver.name} t={t} wide/>
    <Field label={t.email} value={driver.email} t={t}/>
    <Field label={t.phone} value={driver.phone} t={t}/>
    <Field label={t.ico} value={driver.ico} t={t}/>
    <Field label={t.dic} value={driver.dic} t={t}/>
    <Field label={t.address} value={driver.address} t={t} wide/>
    <Field label={t.vehicle} value={driver.vehicle} t={t}/>
    <Field label={t.plate} value={driver.plate} t={t}/>
  </dl></>;
}
function PriceFields({f,t,language}) {
  return <dl className="pmFields pmPrices">
    <Field label={t.gross} value={fmtMoney(f?.grossMinor,f?.currency,language)} t={t}/>
    <Field label={t.commission} value={fmtMoney(f?.commissionMinor,f?.currency,language)} t={t}/>
    <Field label={t.driverNet} value={fmtMoney(f?.driverNetMinor,f?.currency,language)} t={t}/>
    <Field label={t.settlementStatus} value={translate(t,f?.settlementStatus)} t={t}/>
  </dl>;
}
function WorkspaceState({icon,title,description,actionLabel,onAction,loading=false,error=false}) {
  return <section className={'pmPanel pmState'+(loading?' pmState--loading':'')} role={error?'alert':'status'} aria-busy={loading||undefined}>
    <span className={'pmStateIcon'+(loading?' pmStateIcon--pulse':'')} aria-hidden="true"><Icon name={icon}/></span>
    <div><h3>{title}</h3><p>{description}</p></div>
    {actionLabel&&onAction&&<button type="button" className="pmSecondary pmStateAction" onClick={onAction}><Icon name={error?'refresh':icon==='search'?'close':'refresh'}/>{actionLabel}</button>}
  </section>;
}
function StatusBadge({order,t}) {
  return <span className="pmBadge" data-status={order.status}>{order.status==='available'?t.waitingDriver:translate(t,order.status)}</span>;
}
function OrderFlags({order,t}) {
  return <>{order.finance?.test&&<span className="pmBadge" data-status="test">{t.test}</span>}{order.archived&&<span className="pmBadge" data-status="archived">{t.archived}</span>}{order.finance?.selfOperated&&<span className="pmBadge" data-status="self-operated">{t.selfOperated}</span>}</>;
}
function OrderRoute({order,t}) {
  return <span className="pmRoute"><span><Icon name="pin"/><span className="pmRouteAddress">{textValue(order.from)||t.missing}</span></span><span><Icon name="pin"/><span className="pmRouteAddress">{textValue(order.to)||t.missing}</span></span></span>;
}
function OrderListHeader({t}) {
  return <div className="pmOrderListHeader" aria-hidden="true"><span>{t.dateTime}</span><span>{t.route}</span><span>{t.status}</span><span>{t.drivers}</span><span>{t.price}</span></div>;
}
function OrderPreview({order,t,language,onClick}) {
  return <button type="button" className="pmPreviewRow" onClick={onClick}>
    <span className="pmPreviewDate"><Icon name="calendar"/><span>{fmtDate(order.pickupTime,language)}</span></span>
    <OrderRoute order={order} t={t}/>
    <span className="pmPreviewStatus"><StatusBadge order={order} t={t}/><OrderFlags order={order} t={t}/></span>
    <span className="pmPreviewDriver"><Icon name="drivers"/><span>{textValue(order.driver?.name)||'—'}</span></span>
    <span className="pmPreviewPrice"><strong>{fmtMoney(order.finance?.grossMinor,order.finance?.currency,language,true)}</strong><Icon name="chevron"/></span>
  </button>;
}
function DriverIdentity({driver,t,showPlate=false}) {
  const name=driver.name||t.missing;
  const initials=name.trim().split(/\s+/).slice(0,2).map(p=>p.charAt(0).toUpperCase()).join('');
  return <><span className="pmAvatar" aria-hidden="true">{initials||'?'}</span><span className="pmIdentityText"><strong>{name}</strong><span><Icon name="car"/>{driver.vehicle||t.missing}{showPlate&&driver.plate?' · '+driver.plate:''}</span></span></>;
}
function PeriodPicker({orders,value,onChange,t,language}) {
  return <label className="pmPeriod"><Icon name="calendar"/><select aria-label={t.period} value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">{t.allPeriods}</option>{monthOptions(orders).map(m=><option key={m} value={m}>{new Intl.DateTimeFormat(locales[language]||'en-GB',{month:'short',year:'numeric',timeZone:'UTC'}).formatToParts(new Date(m+'-01T00:00:00Z')).filter(p=>p.type==='month'||p.type==='year').map(p=>p.value).join(' ')}</option>)}
  </select></label>;
}
function Rules({title,children}) {return <details className="pmRules"><summary><Icon name="shield"/>{title}<Icon name="chevron"/></summary><p>{children}</p></details>;}
function Overview({data,t,language,period,orderStatus,onOpenOrder,onOpenTab,onFilterStatus}) {
  const scoped=filterPeriod(data.orders||[],period);
  const metrics=overviewMetrics(scoped);
  const recent=scoped.filter(o=>!orderStatus||o.status===orderStatus).slice().sort((a,b)=>{
    const aActive=isActiveOrder(a),bActive=isActiveOrder(b);
    if(aActive!==bActive)return aActive?-1:1;
    return aActive?String(a.pickupTime).localeCompare(String(b.pickupTime)):String(b.pickupTime).localeCompare(String(a.pickupTime));
  }).slice(0,6);
  const drivers=(data.drivers||[]).slice(0,5);
  const metricCard=(icon,label,value,action)=><button type="button" className="pmMetric" onClick={action}><Icon name={icon}/><span><span>{label}</span><strong>{value}</strong></span></button>;
  return <>
    <div className="pmMetrics">
      {metricCard('car',t.activeTrips,metrics.active,()=>onFilterStatus('active'))}
      {metricCard('pending',t.availableTrips,metrics.available,()=>onFilterStatus('available'))}
      {metricCard('completed',t.completedTrips,metrics.completed,()=>onFilterStatus('completed'))}
      <button type="button" className="pmMetric pmMetric--money" onClick={()=>onOpenTab('finance')}><Icon name="finance"/><span><span>{t.earnedCommission}</span><strong>{metrics.commission.length?metrics.commission.map(c=><span key={c.currency}>{fmtMoney(c.completedCommissionMinor,c.currency,language,true)}</span>):t.noCommission}</strong><small>{t.earnedHint}</small></span></button>
    </div>
    {metrics.testCount>0&&<p className="pmTestNote">{t.testsVisible}</p>}
    <div className="pmOverviewGrid">
      <section className="pmOverviewPanel">
        <header className="pmOverviewHeading"><h3>{t.orders}</h3><button type="button" onClick={()=>onOpenTab('orders')}>{t.viewAll}<Icon name="chevron"/></button></header>
        <OrderListHeader t={t}/>
        <div className="pmOverviewOrders">{recent.map(o=><OrderPreview key={o.id} order={o} t={t} language={language} onClick={()=>onOpenOrder(o.id)}/>)}</div>
        {!recent.length&&<p className="pmInlineEmpty"><Icon name="orders"/>{t.noRecentOrders}</p>}
      </section>
      <section className="pmOverviewPanel pmOverviewDrivers">
        <header className="pmOverviewHeading"><h3>{t.drivers}</h3><button type="button" onClick={()=>onOpenTab('drivers')}>{t.viewAll}<Icon name="chevron"/></button></header>
        {drivers.map(d=>{const assigned=scoped.filter(o=>isActiveOrder(o)&&o.status==='assigned'&&o.driver?.id===d.id).length;return <button type="button" className="pmDriverPreview" key={d.id} onClick={()=>onOpenTab('drivers')}><DriverIdentity driver={d} t={t}/>{assigned>0&&<span className="pmBadge" data-status="assigned" title={t.activeAssignments}>{assigned}</span>}<Icon name="chevron"/></button>})}
        {!drivers.length&&<p className="pmInlineEmpty"><Icon name="drivers"/>{t.driversEmpty}</p>}
      </section>
    </div>
  </>;
}
function OrderCard({order,expanded,onToggle,onEdit,onAction,eligibleDrivers,t,language}) {
  const f=order.finance;
  return <article className="pmOrder">
    <button className="pmOrderButton" type="button" aria-expanded={expanded} onClick={onToggle}>
      <span className="pmOrderHead">
        <span className="pmIconBox"><Icon name="calendar"/></span>
        <span className="pmOrderMeta"><strong title={order.orderNumber || order.id}>{order.orderNumber || order.id}</strong><span>{fmtDate(order.pickupTime,language)}</span></span>
      </span>
      <span className="pmOrderTail"><span className="pmGross">{fmtMoney(f?.grossMinor,f?.currency,language,true)}</span><span className="pmChevron"><Icon name="chevron"/></span></span>
      <OrderRoute order={order} t={t}/>
      <span className="pmCardFoot"><StatusBadge order={order} t={t}/><OrderFlags order={order} t={t}/></span><span className="pmDriverInline"><Icon name="drivers"/><span>{textValue(order.driver?.name) || t.unassigned}</span></span>
    </button>
    {expanded && <div className="pmDetails">
      <dl className="pmFields">
        <Field label={t.bookingNumber} value={order.bookingNumber} t={t}/><Field label={t.leg} value={translate(t,order.leg)} t={t}/>
        <Field label={t.flightNumber} value={order.flightNumber} t={t}/><Field label={t.cars} value={order.cars} t={t}/>
        <Field label={t.customerName} value={order.customer?.name} t={t}/><Field label={t.customerEmail} value={order.customer?.email} t={t}/><Field label={t.customerPhone} value={order.customer?.phone} t={t}/>
        <Field label={t.comment} value={order.comment} t={t} wide/><Field label={t.dispatchStatus} value={translate(t,order.dispatchStatus)} t={t}/>
        <Field label={t.syncStatus} value={translate(t,order.syncStatus)} t={t}/><Field label={t.mailStatus} value={translate(t,order.mailStatus)} t={t}/>
      </dl>
      <details className="pmDetailSection"><summary><Icon name="drivers"/>{t.driverDetails}<Icon name="chevron"/></summary><DriverDetails driver={order.driver} t={t}/></details>
      <details className="pmDetailSection"><summary><Icon name="finance"/>{t.finance}<Icon name="chevron"/></summary><PriceFields f={f} t={t} language={language}/></details>
      {order.status==='untracked' && <p className="pmDisclaimer">{t.untrackedNotice}</p>}
      <div className="pmActions">{!order.archived && order.status!=='untracked' && <button className="pmPrimary" type="button" onClick={()=>onEdit(order)}><Icon name="edit"/>{t.edit}</button>}
      {order.status==='assigned'&&!order.archived&&pickupHasPassed(order.pickupTime)&&<button className="pmSecondary" type="button" onClick={()=>onAction(order,'complete')}>{t.complete}</button>}
      {['available','assigned'].includes(order.status)&&!order.archived&&order.finance?.settlementStatus!=='paid'&&<button className="pmSecondary pmDanger" type="button" onClick={()=>onAction(order,'cancel')}>{t.cancelOrder}</button>}
      {['available','assigned','canceled','untracked'].includes(order.status)&&!order.archived&&order.finance?.settlementStatus!=='paid'&&<button className="pmSecondary" type="button" onClick={()=>onAction(order,'reopen')}>{t.reopen}</button>}
      {['available','assigned','canceled','untracked'].includes(order.status)&&!order.archived&&order.finance?.settlementStatus!=='paid'&&eligibleDrivers?.some(d=>d.id!==order.driver?.id)&&<button className="pmSecondary" type="button" onClick={()=>onAction(order,'offer')}>{t.offer}</button>}
      </div>
    </div>}
  </article>;
}
function useDialogFocus(dialog,reset) {
  useEffect(()=>{
    const element=dialog.current;
    const opener=document.activeElement;
    if(element&&!element.open)element.showModal();
    // Focus the heading rather than automatically opening the phone keyboard.
    element?.querySelector('[data-dialog-heading]')?.focus({preventScroll:true});
    return ()=>{
      if(element?.open)element.close();
      if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});
      reset();
    };
  },[dialog,reset]);
}
function EditDialog({order,onClose,onSaved,t,language}) {
  const initial={
    from:textValue(order.from),to:textValue(order.to),pickupTime:inputDate(order.pickupTime),flightNumber:textValue(order.flightNumber),
    comment:textValue(order.comment),customerName:textValue(order.customer?.name),customerEmail:textValue(order.customer?.email),customerPhone:textValue(order.customer?.phone),
    grossMinor:order.finance?.grossMinor == null ? '' : (Number(order.finance.grossMinor)/100).toFixed(2),
    isTest:!!order.finance?.test,
    ...(order.status==='completed' && !order.finance?.test && !order.finance?.selfOperated ? {settlementStatus:order.finance?.settlementStatus || 'unbilled'} : {}),
  };
  const locked=['completed','canceled'].includes(order.status);
  const [values,setValues]=useState(initial);
  const [contact,setContact]=useState(false);
  const [notify,setNotify]=useState(false);
  const [reason,setReason]=useState('');
  const [error,setError]=useState('');
  const [edit,{isLoading,reset}]=usePrimeManagerEditMutation();
  const dialog=useRef(null);
  useDialogFocus(dialog,reset);
  const requiresContact=order.status==='assigned'&&Object.keys(values).some(k=>!['isTest','settlementStatus'].includes(k)&&values[k]!==initial[k]);
  function update(key,value){setValues(prev=>({...prev,[key]:value}));setError('');}
  async function submit(event) {
    event.preventDefault();
    if(isLoading) return;
    const changes={};
    for (const [k,v] of Object.entries(values)) {
      if(v===initial[k] || (locked && !['isTest','settlementStatus'].includes(k))) continue;
      if(k==='grossMinor'){
        if(!/^\d+(?:\.\d{1,2})?$/.test(v) || !Number.isSafeInteger(Math.round(Number(v)*100))) {setError(t.invalidPrice);return;}
        changes[k]=Math.round(Number(v)*100);
      } else if(k==='pickupTime') {
        if (!v || Number.isNaN(new Date(v).getTime())) {setError(t.failure);return;}
        changes[k]=v;
      } else changes[k]=v;
    }
    if(!Object.keys(changes).length){setError(t.noChanges);return;}
    if(!reason.trim() || (requiresContact&&!contact&&!notify)) return;
    try {
      await edit({id:order.id,expectedVersion:order.version,changes,reason:reason.trim(),...(requiresContact&&notify?{notifyCustomer:true}:{}),...(requiresContact&&contact?{customerContactConfirmed:true}:{})}).unwrap();
      onSaved();
    } catch (e) {
      setError(e?.status === 409 || e?.status === 412 ? t.conflict : t.failure);
    }
  }
  return <dialog className="pmDialog pmDialog--edit" ref={dialog} aria-labelledby="pmEditTitle" onCancel={e=>{e.preventDefault();if(!isLoading)onClose();}}>
    <form onSubmit={submit}>
      <header><div><h2 id="pmEditTitle" data-dialog-heading tabIndex={-1}>{t.edit}</h2><p>{order.orderNumber}</p></div><button type="button" aria-label={t.close} onClick={onClose} disabled={isLoading}><Icon name="close"/></button></header>
      <div className="pmForm">
        {Object.keys(initial).filter(k=>!locked&&!['isTest','settlementStatus'].includes(k)).map(k=><label key={k} className={['from','to','comment','customerName','customerEmail'].includes(k)?'pmFormWide':undefined}>{t[k]}{k==='grossMinor' && ' ('+(order.finance?.currency || '—')+')'}
        {k==='comment' ? <textarea value={values[k]} onChange={e=>update(k,e.target.value)}/> :
        <input type={k==='pickupTime'?'datetime-local':k==='customerEmail'?'email':k==='grossMinor'?'number':'text'}
          step={k==='grossMinor'?'0.01':undefined} min={k==='grossMinor'?'0':undefined}
          disabled={k==='grossMinor'&&!order.finance?.currency} value={values[k]} onChange={e=>update(k,e.target.value)} />}
        </label>)}
        <label className="pmCheck"><input type="checkbox" disabled={order.finance?.settlementStatus==='paid'} checked={values.isTest} onChange={e=>update('isTest',e.target.checked)}/>{t.isTest}</label>
        {'settlementStatus' in initial&&<label>{t.settlementStatus}<select value={values.settlementStatus} onChange={e=>update('settlementStatus',e.target.value)}>{['unbilled','invoiced','paid'].map(s=><option key={s} value={s}>{t[s]}</option>)}</select></label>}
        <label className="pmFormWide">{t.reason}<textarea required value={reason} onChange={e=>setReason(e.target.value)}/></label>
        {requiresContact&&<label className="pmCheck"><input type="checkbox" checked={contact} onChange={e=>{setContact(e.target.checked);if(e.target.checked)setNotify(false);}}/>{t.contactConfirmed}</label>}
        {requiresContact&&order.canNotifyCustomer===true&&<label className="pmCheck"><input type="checkbox" checked={notify} onChange={e=>{setNotify(e.target.checked);if(e.target.checked)setContact(false);}}/>{t.notifyCustomer}</label>}
        {error && <p className="pmError" role="alert">{error}</p>}
      </div>
      <footer><button type="button" className="pmSecondary" onClick={onClose} disabled={isLoading}>{t.cancel}</button>
        <button type="submit" className="pmPrimary" disabled={isLoading || !reason.trim() || (requiresContact&&!contact&&!notify)}>{isLoading?t.loading:t.save}</button></footer>
    </form>
  </dialog>;
}
function ActionDialog({order,action,eligibleDrivers,onClose,onSaved,t}) {
  const [reason,setReason]=useState(''),[contact,setContact]=useState(false),[error,setError]=useState(''),[driverId,setDriverId]=useState('');
  const [send,{isLoading,reset}]=usePrimeManagerActionMutation();
  const dialog=useRef(null);
  const requiresContact=['cancel','reopen','offer'].includes(action)&&order.status==='assigned';
  const actionLabel=action==='cancel'?t.cancelOrder:t[action];
  useDialogFocus(dialog,reset);
  async function submit(event){
    event.preventDefault();
    if(isLoading||!reason.trim()||(requiresContact&&!contact)||(action==='offer'&&!driverId))return;
    try{await send({id:order.id,expectedVersion:order.version,action,reason:reason.trim(),...(requiresContact?{customerContactConfirmed:contact}:{}),...(action==='offer'?{driverId}:{})}).unwrap();onSaved();}
    catch(e){setError([409,412].includes(e?.status)?t.conflict:t.failure);}
  }
  return <dialog className="pmDialog" ref={dialog} aria-labelledby="pmActionTitle" onCancel={e=>{e.preventDefault();if(!isLoading)onClose();}}>
    <form onSubmit={submit}>
      <header><div><h2 id="pmActionTitle" data-dialog-heading tabIndex={-1}>{actionLabel}</h2><p>{order.orderNumber}</p></div><button type="button" onClick={onClose} disabled={isLoading} aria-label={t.close}><Icon name="close"/></button></header>
      <div className="pmForm">
        <label>{t.reason}<textarea required value={reason} onChange={e=>setReason(e.target.value)}/></label>
        {action==='offer'&&<label>{t.chooseDriver}<select required value={driverId} onChange={e=>setDriverId(e.target.value)}><option value="">{t.chooseDriver}</option>{eligibleDrivers?.filter(d=>d.id!==order.driver?.id).map(d=><option key={d.id} value={d.id}>{d.name || d.email}</option>)}</select></label>}
        {requiresContact&&<label className="pmCheck"><input type="checkbox" required checked={contact} onChange={e=>setContact(e.target.checked)}/>{t.contactConfirmed}</label>}
        {error&&<p className="pmError" role="alert">{error}</p>}
      </div>
      <footer><button type="button" className="pmSecondary" onClick={onClose} disabled={isLoading}>{t.cancel}</button><button type="submit" className="pmPrimary" disabled={isLoading||!reason.trim()||(requiresContact&&!contact)||(action==='offer'&&!driverId)}>{isLoading?t.loading:t.confirmAction}</button></footer>
    </form>
  </dialog>;
}
function Finance({dashboard,period,t,language,onRefresh}) {
  const scoped=filterPeriod(dashboard.orders||[],period);
  const summaries=financialSummaries(scoped);
  const byDriver=new Map();
  for(const order of scoped){
    const driver=order.driver;const f=order.finance;
    if(!driver?.id || !f?.currency || f.grossMinor==null || f.commissionMinor==null || f.driverNetMinor==null || f.test || f.selfOperated || ['cancelled','canceled'].includes(String(order.status).toLowerCase()))continue;
    let key=JSON.stringify([driver.id,f.currency]);
    if(!byDriver.has(key))byDriver.set(key,{driver,currency:f.currency,grossMinor:0,commissionMinor:0,driverNetMinor:0,completedMinor:0,paidMinor:0,dueMinor:0});
    const group=byDriver.get(key);
    for(const k of ['grossMinor','commissionMinor','driverNetMinor'])if(Number.isSafeInteger(f[k]))group[k]+=f[k];
    if(['completed','done'].includes(String(order.status).toLowerCase()) && Number.isSafeInteger(f.grossMinor)){group.completedMinor+=f.grossMinor;if(f.settlementStatus==='paid')group.paidMinor+=f.commissionMinor;else group.dueMinor+=f.commissionMinor;}
  }
  return <>

    {!summaries.length?<WorkspaceState icon="finance" title={t.financeEmpty} description={t.financeEmptyBody} actionLabel={t.refreshData} onAction={onRefresh}/>:<>
    <div className="pmGrid pmFinanceGrid">
      {summaries.map(s=><article className="pmPanel pmSummary" key={s.currency}>
        <div className="pmSummaryHeader"><span className="pmIconBox"><Icon name="finance"/></span><h3>{s.currency}</h3></div><div className="pmSummaryAmount"><span className="pmMuted">{t.projected}</span><strong className="pmLarge">{fmtMoney(s.grossMinor,s.currency,language)}</strong></div>
        <div className="pmProgress" role="meter" aria-label={t.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.grossMinor?Math.round(s.completedGrossMinor/s.grossMinor*100):0}><span style={{width:(s.grossMinor?Math.min(100,s.completedGrossMinor/s.grossMinor*100):0)+'%'}}/></div><dl className="pmFields"><Field label={t.projectedCommission} value={fmtMoney(s.commissionMinor,s.currency,language)} t={t}/><Field label={t.projectedDriverNet} value={fmtMoney(s.driverNetMinor,s.currency,language)} t={t}/>
          <Field label={t.completedGross} value={fmtMoney(s.completedGrossMinor,s.currency,language)} t={t}/><Field label={t.completedCommission} value={fmtMoney(s.completedCommissionMinor,s.currency,language)} t={t}/><Field label={t.completedDriverNet} value={fmtMoney(s.completedDriverNetMinor,s.currency,language)} t={t}/><Field label={t.paidCommission} value={fmtMoney(s.paidCommissionMinor,s.currency,language)} t={t}/><Field label={t.dueCommission} value={fmtMoney(s.dueCommissionMinor,s.currency,language)} t={t}/>
        </dl></article>)}
    </div>
    <h3 className="pmSectionHeading">{t.driverReport}</h3>
    <div className="pmGrid pmFinanceGrid">{[...byDriver.values()].map(group=><article className="pmPanel pmSummary" key={group.driver.id+group.currency}>
      <h3>{group.driver.name} · {group.currency}</h3>
      <dl className="pmFields"><Field label={t.projected} value={fmtMoney(group.grossMinor,group.currency,language)} t={t}/><Field label={t.projectedCommission} value={fmtMoney(group.commissionMinor,group.currency,language)} t={t}/><Field label={t.projectedDriverNet} value={fmtMoney(group.driverNetMinor,group.currency,language)} t={t}/><Field label={t.completedGross} value={fmtMoney(group.completedMinor,group.currency,language)} t={t}/><Field label={t.paidCommission} value={fmtMoney(group.paidMinor,group.currency,language)} t={t}/><Field label={t.dueCommission} value={fmtMoney(group.dueMinor,group.currency,language)} t={t}/></dl>
    </article>)}</div>
    {!byDriver.size&&<p className="pmPanel pmMuted">{t.noDriverReport}</p>}</>}
    <Rules title={t.financeRules}>{t.financialNote}</Rules>
  </>;
}
function HistoryEntry({entry,dashboard,t,language}) {
  const before=entry.before&&typeof entry.before==='object'&&!Array.isArray(entry.before)?entry.before:{};
  const after=entry.after&&typeof entry.after==='object'&&!Array.isArray(entry.after)?entry.after:{};
  const changed=Array.from(new Set([...Object.keys(before),...Object.keys(after)]))
    .filter(key=>key!=='fields' && JSON.stringify(before[key]??null)!==JSON.stringify(after[key]??null));
  const order=dashboard.orders?.find(o=>o.id===entry.orderId);
  const drivers=[...(dashboard.drivers||[]),...(dashboard.eligibleDrivers||[])];
  function value(key,v) {
    if(v==null || v==='')return '—';
    if(typeof v==='boolean')return v?t.yes:t.no;
    if(key==='grossMinor'&&order?.finance?.currency)return fmtMoney(v,order.finance.currency,language);
    if(key==='pickupTime')return fmtDate(v,language);
    if(['driverId','targetUserId'].includes(key))return drivers.find(d=>d.id===v)?.name||String(v);
    if(['status','settlementStatus','dispatchStatus'].includes(key))return translate(t,v);
    return textValue(v) || (typeof v==='object'?JSON.stringify(v):String(v));
  }
  return <article className="pmPanel pmHistory">
    <span className="pmIconBox"><Icon name="history"/></span><div className="pmHistoryBody">
      <strong>{translate(t,entry.action)}</strong><small>{fmtDate(entry.date,language)} · {entry.orderNumber||entry.orderId}</small>
      {entry.reason&&<p>{entry.reason}</p>}
      {changed.length>0?<details>
        <summary className="pmHistorySummary">{t.changedValues} · {changed.length}</summary>
        <dl className="pmHistoryChanges">
          {changed.map(key=><div className="pmField" key={key}><dt>{t[key]||key}</dt><dd>
            <span className="pmHistoryValue pmHistoryValue--before"><small>{t.before}</small>{value(key,before[key])}</span>
            <span className="pmHistoryValue pmHistoryValue--after"><small>{t.after}</small>{value(key,after[key])}</span>
          </dd></div>)}
        </dl>
      </details>:entry.description&&entry.description!==entry.reason?<p className="pmMuted">{textValue(entry.description)}</p>:null}
    </div>
  </article>;
}
const CRM_TABS=['overview','orders','drivers','finance','history'];
function OwnerDashboard({userId,t,language}) {
  const [params,setParams]=useSearchParams();
  const tab=CRM_TABS.includes(params.get('tab'))?params.get('tab'):'overview';
  useEffect(()=>{window.scrollTo({top:0,left:0,behavior:'auto'});},[tab]);
  function setTab(key) {
    if(key===tab)return;
    const next=new URLSearchParams(params);
    if(key==='overview')next.delete('tab');else next.set('tab',key);
    setParams(next);
  }
  const [search,setSearch]=useState(''),[status,setStatus]=useState(''),[fromDate,setFromDate]=useState(''),[toDate,setToDate]=useState('');
  const [period,setPeriod]=useState(()=>monthOptions([])[0]||''),[overviewStatus,setOverviewStatus]=useState(''),[financePeriod,setFinancePeriod]=useState('');
  const [mobileFilters,setMobileFilters]=useState(false);
  const hasFilters=!!(search.trim()||status||fromDate||toDate);
  function clearFilters(){setSearch('');setStatus('');setFromDate('');setToDate('');}
  const [expanded,setExpanded]=useState(null), [editOrder,setEditOrder]=useState(null), [actionOrder,setActionOrder]=useState(null);
  const dashboard=usePrimeManagerDashboardQuery(userId,{refetchOnMountOrArgChange:true, pollingInterval:30000, skipPollingIfUnfocused:true});
  const data=dashboard.currentData;
  const orders=data?.orders || [];
  const filtered=useMemo(()=>{
    const query=search.trim().toLocaleLowerCase();
    return orders.filter(o=>{
      const date=inputDate(o.pickupTime).slice(0,10);
      return (!status || (status==='active'?isActiveOrder(o):o.status===status))&&(!fromDate || date>=fromDate)&&(!toDate || date<=toDate)&&(!query || [
        o.orderNumber,o.bookingNumber,textValue(o.from),textValue(o.to),o.customer?.name,o.driver?.name,o.flightNumber,
      ].some(v=>String(v||'').toLocaleLowerCase().includes(query)));
    });
  },[orders,search,status,fromDate,toDate]);
  return <div className="pmWorkspace">
    <aside className="pmSidebar">
      <div className="pmSidebarBrand"><span className="pmBrandMark" aria-hidden="true"><i/><i/></span><div><strong>DocTra</strong><small>Prime-Transfer</small></div></div>
      <nav className="pmTabs" aria-label={t.title}>
        {CRM_TABS.map(k=><button type="button" key={k} aria-current={tab===k?'page':undefined} className={tab===k?'active':''} onClick={()=>setTab(k)}><Icon name={k}/><span>{t[k]}</span></button>)}
      </nav>
      <Link className="pmSidebarFoot" to="/settings"><Icon name="chevron"/><span>{t.exit}</span></Link>
    </aside>
    <div className="pmContent">
      <div className={"pmToolbar pmToolbar--"+tab+(mobileFilters?" pmToolbar--filtersOpen":"")}>
        <div><h2 className={tab==='overview'?'pmTitleOverview':''}>{tab==='overview'?<><span className="pmDesktopTitle">{t.title}</span><span className="pmMobileTitle">{t.overview}</span></>:t[tab]}</h2></div>
        <div className="pmToolbarControls">{tab==='overview'&&<button type="button" className="pmFilterToggle" aria-label={t.filters} aria-expanded={mobileFilters} onClick={()=>setMobileFilters(v=>!v)}><Icon name="filter"/></button>}{tab==='overview'&&<><PeriodPicker orders={orders} value={period} onChange={setPeriod} t={t} language={language}/><select className="pmOverviewStatus" aria-label={t.status} value={overviewStatus} onChange={e=>setOverviewStatus(e.target.value)}><option value="">{t.allOrders}</option>{['available','assigned','completed','canceled','untracked'].map(s=><option key={s} value={s}>{translate(t,s)}</option>)}</select></>}{tab==='finance'&&<PeriodPicker orders={orders} value={financePeriod} onChange={setFinancePeriod} t={t} language={language}/>}
        <button className="pmRefresh" type="button" onClick={()=>dashboard.refetch()} title={t.refresh} aria-label={t.refresh} disabled={dashboard.isFetching}><Icon name="refresh"/></button></div>
      </div>
      {dashboard.isError ? <WorkspaceState icon={dashboard.error?.status===403?'shield':'alert'} title={dashboard.error?.status===403?t.denied:t.unavailable} description={dashboard.error?.status===403?t.deniedBody:t.errorBody} actionLabel={t.retry} onAction={()=>dashboard.refetch()} error/> : !data ? <WorkspaceState icon="refresh" title={t.loading} description={t.loadBody} loading/> : <>
    {data.hasMore&&<p className="pmDisclaimer" role="status">{t.more}</p>}
    {tab==='overview'&&<Overview data={data} t={t} language={language} period={period} orderStatus={overviewStatus} onOpenOrder={id=>{clearFilters();setExpanded(id);setTab('orders');}} onOpenTab={key=>{if(key==='orders')clearFilters();if(key==='finance')setFinancePeriod(period);setTab(key);}} onFilterStatus={key=>{clearFilters();setStatus(key);if(period){setFromDate(period+'-01');const [y,m]=period.split('-').map(Number);setToDate(period+'-'+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0'));}setTab('orders');}}/>}
    {tab==='orders' && <>
      {(orders.length>0||hasFilters)&&<>
      <div className="pmFilters">
        <label className="pmSearch"><Icon name="search"/><input type="search" aria-label={t.search} placeholder={t.searchShort} value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <select aria-label={t.status} value={status} onChange={e=>setStatus(e.target.value)}><option value="">{t.all}</option><option value="active">{t.activeTrips}</option>{[...new Set([...orders.map(o=>o.status).filter(Boolean),...(['available','completed'].includes(status)?[status]:[])])].map(s=><option key={s} value={s}>{translate(t,s)}</option>)}</select>
        <label>{t.fromDate}<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}/></label>
        <label>{t.toDate}<input type="date" value={toDate} onChange={e=>setToDate(e.target.value)}/></label>
      </div>
      <div className="pmListTools"><p className="pmListCount">{t.orders} · {filtered.length} / {orders.length}</p>{hasFilters&&filtered.length>0&&<button className="pmClear" type="button" onClick={clearFilters}><Icon name="close"/>{t.reset}</button>}</div>
      </>}
      <div className="pmList pmOrderList">{filtered.length>0&&<OrderListHeader t={t}/>} {filtered.map(o=><OrderCard key={o.id} order={o} expanded={expanded===o.id} t={t} language={language} onToggle={()=>setExpanded(old=>old===o.id?null:o.id)} onEdit={setEditOrder} eligibleDrivers={data.eligibleDrivers} onAction={(order,action)=>setActionOrder({order,action})}/>)}</div>
      {!filtered.length&&(hasFilters?<WorkspaceState icon="search" title={t.noMatches} description={t.noMatchesBody} actionLabel={t.reset} onAction={clearFilters}/>:<WorkspaceState icon="orders" title={t.ordersEmpty} description={t.ordersEmptyBody} actionLabel={t.refreshData} onAction={()=>dashboard.refetch()}/>)}
    </>}
    {tab==='drivers'&&(data.drivers?.length?<><div className="pmGrid pmDriverGrid">{data.drivers.map(d=><details className="pmPanel pmDriverCard" key={d.id}><summary><DriverIdentity driver={d} t={t} showPlate/><Icon name="chevron"/></summary><DriverDetails driver={d} t={t} showTaxNote={false}/></details>)}</div><Rules title={t.taxRules}>{t.taxProfileNote}</Rules></>:<WorkspaceState icon="drivers" title={t.driversEmpty} description={t.driversEmptyBody} actionLabel={t.refreshData} onAction={()=>dashboard.refetch()}/>)}
    {tab==='finance'&&<Finance dashboard={data} period={financePeriod} t={t} language={language} onRefresh={()=>dashboard.refetch()}/>}
    {tab==='history'&&<div className="pmList">{(data.history || []).map(h=><HistoryEntry key={h.id} entry={h} dashboard={data} t={t} language={language}/>)}{!data.history?.length&&<WorkspaceState icon="history" title={t.historyEmpty} description={t.historyEmptyBody} actionLabel={t.refreshData} onAction={()=>dashboard.refetch()}/>}</div>}
    {actionOrder&&<ActionDialog key={actionOrder.order.id+actionOrder.action} {...actionOrder} eligibleDrivers={data.eligibleDrivers} t={t} onClose={()=>setActionOrder(null)} onSaved={()=>{setActionOrder(null);dashboard.refetch();}}/>}
    {editOrder&&<EditDialog key={editOrder.id} order={editOrder} t={t} language={language} onClose={()=>setEditOrder(null)} onSaved={()=>{setEditOrder(null);dashboard.refetch();}}/>}
      </>}
    </div>
  </div>;
}
export function PrimeManagerPage() {
  const user=useSelector(selectUser);
  const {language}=useI18n();const t=primeManagerCopy(language);
  const access=usePrimeManagerAccessQuery(user?.id,{skip:!user?.id,refetchOnMountOrArgChange:true});
  const allowed=!!user?.id&&!access.isFetching&&!access.isError&&access.currentData?.allowed===true;
  return <section className={"pmPage"+(allowed?" pmPage--owner":"")}>
    <header className="pmHeader">
      <div className="pmBrand"><span className="pmBrandMark" aria-hidden="true"><i/><i/></span><div><h1>DocTra</h1><p>Prime-Transfer</p></div></div>
      <span className="pmOwnerBadge">{t.subtitle}</span>
      <Link className="pmBack" to="/settings"><Icon name="chevron"/><span>{t.exit}</span></Link>
    </header>
    {allowed?<OwnerDashboard key={user.id} userId={user.id} t={t} language={language}/>:<div className="pmBlocked"><WorkspaceState icon={access.isFetching?"refresh":access.isError?"alert":"shield"} title={access.isFetching?t.loading:access.isError?t.unavailable:t.denied} description={access.isFetching?t.loadBody:access.isError?t.errorBody:t.deniedBody} loading={access.isFetching} error={access.isError} actionLabel={access.isError?t.retry:undefined} onAction={access.isError?()=>access.refetch():undefined}/></div>}
  </section>;
}
