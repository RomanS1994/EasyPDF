import { useEffect, useId, useRef, useState } from 'react';
import {useSelector} from 'react-redux';
import {selectUser} from '@shared/features/auth/authSlice.js';

import { RequestLoader, RequestLoadingState } from '@shared/app/components/RequestLoader/RequestLoader.jsx';
import { SvgIcon } from '@shared/app/components/SvgIcon/SvgIcon.jsx';
import { useI18n } from '@shared/app/i18n/useI18n.js';
import { resolveErrorMessage } from '@shared/app/utils/errorMessages.js';
import { WorkspaceTabs } from '../../components/WorkspaceTabs/WorkspaceTabs.jsx';
import {
  useAcceptOrderOfferMutation,
  useGetAvailableOrdersQuery,
  useSkipOrderOfferMutation,
} from '../../features/orders/ordersApi.js';
import { readOrderChildSeats } from '../../features/orders/components/OrderChildSeats/orderChildSeats.js';
import { OrderChildSeats } from '../../features/orders/components/OrderChildSeats/OrderChildSeats.jsx';
import { formatDateTime, getOrderTripTime } from '../HistoryPage/historyUtils.js';
import '../HistoryPage/components/HistoryOrderCard/HistoryOrderCard.css';
import {getDateKey} from '../shared/dateUtils.js';
import {availableOrderCopy,relativePickupDay,routeMetrics,readSeenOffers,storeSeenOffers,addSeenOffer} from './availableOrderPresentation.js';
import './AvailableOrdersPage.css';
import {AvailableOrderConfirmation} from './AvailableOrderConfirmation.jsx';

function getLocation(value) {
  if (!value) return '-';
  if (typeof value === 'string') return value;
  return value.address || value.name || value.label || '-';
}

function getOfferOrderSummary(offer, t) {
  const order = offer?.order || {};
  const contractData = order.contractData || {};
  const customer = contractData.customer || order.customer || {};
  const trip = contractData.trip || order.trip || {};

  return {
    orderNumber: order.orderNumber || order.id || '-',
    customerName: customer.name || t('history.guest'),
    from: getLocation(trip.from),
    to: getLocation(trip.to),
    tripTime: formatDateTime(getOrderTripTime(order)),
    totalPrice: order.totalPrice || contractData.totalPrice || '-',
    sender: offer.fromUser?.name || offer.fromUser?.email || '-',
    createdBy: order.createdBy?.name || order.createdBy?.email || offer.createdByUser?.name || '-',
    flightNumber: contractData.flightNumber || order.flightNumber || trip.flightNumber || '',
    pickup: getOrderTripTime(order),
    trip,
    driverComment: contractData.comment || order.metadata?.primeTransfer?.note || '',
  };
}

function VehicleIcon({ van, fallback }) {
  if (fallback) return <SvgIcon name="calendar" />;
  return van ? (
    <svg viewBox="0 0 32 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 17V7a2 2 0 0 1 2-2h15l5 4 4 3v5h-3M12 17h8M3 17h3M3 12h26M12 5v7m8-7v7" />
      <circle cx="9" cy="17" r="3"/><circle cx="23" cy="17" r="3"/>
    </svg>
  ) : (
    <svg viewBox="0 0 32 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 17v-4l4-2 4-5h11l5 5 2 2v4h-3M12 17h8M3 17h3M7 11h20M16 6v5"/>
      <circle cx="9" cy="17" r="3"/><circle cx="23" cy="17" r="3"/>
    </svg>
  );
}

function ChildSeatIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10" cy="5" r="2"/><path d="M5 8v7a4 4 0 0 0 4 4h9m-8-10 2 5h4l3 5M3 19h2m12 0v2M8 19v2"/></svg>;
}

function SummaryStat({icon,label,value,seat=false}) {
  return <span className={`availableOrderStat${seat?' availableOrderStat--seat':''}`} title={label} aria-label={`${label}: ${value}`}>
    {seat?<ChildSeatIcon/>:<SvgIcon name={icon}/>}<span>{value}</span>
  </span>;
}

function OrderDetailLine({icon,label,value,wide=false,comment=false}) {
  if(!value||value==='-')return null;
  return <div className={`availableOrderDetailLine${wide?' availableOrderDetailLine--wide':''}${comment?' availableOrderMeta-comment':''}`}>
    <dt><span className="availableOrderDetailIcon"><SvgIcon name={icon}/></span><span>{label}</span></dt>
    <dd>{value}</dd>
  </div>;
}

export function AvailableOrderCard({
  actionState,
  isAccepting,
  isSkipping,
  offer,
  onAccept,
  onSkip,
  expanded,
  onToggle,
  isNew=false,
  language='uk',
  now=new Date(),
  t,
}) {
  const summary = getOfferOrderSummary(offer, t);
  const marketplace=offer.targetType==='prime-marketplace';
  const carNames={'standart':'Standard',standard:'Standard',comfort:'Comfort',minivan:'Minivan',premium:'Premium','premium-minivan':'Premium Minivan'};
  const cars=offer.order?.vehicleTypes||offer.order?.metadata?.primeTransfer?.cars||[];
  const vehicles=cars.map(car=>`${carNames[car.type]||car.type} ×${car.count}`).filter(Boolean).join(' · ');
  const van=cars.some(car=>String(car.type).includes('minivan'));
  const premium=cars.some(car=>String(car.type).includes('premium'));
  const childSeats=readOrderChildSeats(offer.order);
  const detailId=useId();
  const [day,clock]=summary.tripTime.split(',').map(part=>part.trim());
  const copy=availableOrderCopy(language);
  const relativeDay=relativePickupDay(summary.pickup,now,language);
  const metrics=routeMetrics(summary.trip,language);
  const source=marketplace?'Prime-Transfer':(vehicles?summary.customerName:'');
  const priceParts=String(summary.totalPrice).match(/^(.*?)\s+([A-Z]{3})$/);
  const amount=priceParts?priceParts[1]:summary.totalPrice, currency=priceParts?.[2];
  const passengers=Number(offer.order?.contractData?.passengers)||0;
  const luggage=Number(offer.order?.contractData?.trip?.luggageUnits||offer.order?.trip?.luggageUnits)||0;
  const isCurrentAccept = actionState.offerId === offer.id && actionState.action === 'accept';
  const isCurrentSkip = actionState.offerId === offer.id && actionState.action === 'skip';
  const isBusy = isAccepting || isSkipping;
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    if(!offer.isOriginator||!offer.priorityUntil)return;
    const update=()=>setSeconds(Math.max(0,Math.ceil((Date.parse(offer.priorityUntil)-Date.now())/1000)));
    update();const tick=setInterval(update,1000);return()=>clearInterval(tick);
  },[offer.isOriginator,offer.priorityUntil]);

  return (
    <article className={`orderItem availableOrderCard${expanded?' availableOrderCard--expanded':''}`}>
      <button className="availableOrderSummary" type="button" aria-expanded={expanded} aria-controls={detailId} onClick={onToggle}>
        <span className="availableOrderSummary-header">
          <span className={`availableOrderCard-icon${premium?' availableOrderCard-icon--premium':''}`}>
            <VehicleIcon van={van} fallback={!vehicles} />
          </span>
          <span className="availableOrderSummary-main">
            <span className="availableOrderSummary-class">{vehicles||summary.customerName}</span>
            {source||isNew?<span className="availableOrderSummary-sourceRow">{source?<span className="availableOrderSummary-source">{source}</span>:null}{isNew?<span className="availableOrderNew"><i/>{copy.newOrder}</span>:null}</span>:null}
          </span>
          {marketplace?<span className="availableOrderSummary-stats">
            <SummaryStat icon="user" label={t('contract.passengers')} value={passengers}/>
            <SummaryStat icon="luggage" label={t('contract.luggageUnits')} value={luggage}/>
            {!expanded&&childSeats.total>0?<SummaryStat label={t('contract.childSeatsSummary')} value={childSeats.total} seat/>:null}
          </span>:null}
        </span>
        <span className="availableOrderReference">
          <span className="availableOrderReference-number" title={`${t('contract.orderNumber')}: ${summary.orderNumber}`}><SvgIcon name="hash"/><span>{summary.orderNumber}</span></span>
          {summary.flightNumber?<span className="availableOrderReference-flight" title={`${t('contract.flightNumber')}: ${summary.flightNumber}`}><SvgIcon name="plane"/><span>{summary.flightNumber}</span></span>:null}
        </span>
        <span className="availableOrderSummary-route">
          <span className="availableOrderSummary-stop"><span className="availableOrderSummary-dot"><SvgIcon name="location"/></span><span>{summary.from}</span></span>
          <span className="availableOrderSummary-stop"><span className="availableOrderSummary-dot availableOrderSummary-dot--destination"><SvgIcon name="location"/></span><span>{summary.to}</span></span>
        </span>
        {metrics.distance||metrics.duration?<span className="availableOrderRouteMetrics">{metrics.estimate?<span title={copy.estimate}>≈</span>:null}{metrics.distance?<span title={copy.distance}><SvgIcon name="route"/><b>{metrics.distance}</b></span>:null}{metrics.distance&&metrics.duration?<i/>:null}{metrics.duration?<span title={copy.duration}><SvgIcon name="clock"/><b>{metrics.duration}</b></span>:null}</span>:null}
        {marketplace&&offer.isOriginator&&seconds>0?<span className="availableOrderPriority"><SvgIcon name="clock"/>{t('availableOrders.priority',{seconds})}</span>:null}
        <span className="availableOrderSummary-footer">
          <span className="availableOrderSummary-price">
            <SvgIcon name="wallet"/><span>{amount}{currency?<small> {currency}</small>:null}</span>
          </span>
          <span className="availableOrderSummary-time"><SvgIcon name="calendar"/><span><span className={relativeDay?'availableOrderRelativeDay':''}>{relativeDay?`${relativeDay} · ${day?.slice(0,5)}`:day||'-'}</span>{clock?<strong>{clock}</strong>:null}</span></span>
          <span className="availableOrderSummary-chevron"><SvgIcon name="chevron-right"/></span>
        </span>
      </button>
      <div id={detailId} className="availableOrderDetails" hidden={!expanded}>
        <dl className="availableOrderMeta">
          {vehicles&&summary.customerName!==source?<OrderDetailLine icon="user" label={t('contract.passenger')} value={summary.customerName}/>:null}
          {summary.sender!==source?<OrderDetailLine icon="send" label={t('availableOrders.sentBy')} value={summary.sender}/>:null}
          {summary.createdBy!==summary.sender?<OrderDetailLine icon="user" label={t('orderDispatch.createdBy')} value={summary.createdBy}/>:null}
          {summary.driverComment&&(!marketplace||offer.isOriginator)?<OrderDetailLine icon="message-circle" label={t('contract.driverComment')} value={summary.driverComment} wide comment/>:null}
        </dl>
        {marketplace?<OrderChildSeats order={offer.order}/>:null}
        {marketplace&&!offer.isOriginator?<p className="availableOrderPrivacy">{t('availableOrders.contactAfterAccept')}</p>:null}
      <div className="availableOrderActions">
        <button
          className="availableOrderButton availableOrderButton--accept"
          type="button"
          onClick={() => onAccept(offer)}
          disabled={isBusy}
        >
          {isCurrentAccept ? (
            <RequestLoader inline size="sm" label={t('availableOrders.accepting')} />
          ) : (
            <>
              <SvgIcon name="check-circle" />
              <span>{t('availableOrders.accept')}</span>
            </>
          )}
        </button>
        <button
          className="availableOrderButton availableOrderButton--skip"
          type="button"
          onClick={() => onSkip(offer)}
          disabled={isBusy}
        >
          {isCurrentSkip ? (
            <RequestLoader inline size="sm" label={t('availableOrders.skipping')} />
          ) : (
            <>
              <SvgIcon name="clear" />
              <span>{t('availableOrders.skip')}</span>
            </>
          )}
        </button>
      </div>
      </div>
    </article>
  );
}

export function AvailableOrdersPage() {
  const { t,language } = useI18n();
  const user=useSelector(selectUser),userId=user?.id||'';
  const [seen,setSeen]=useState(()=>({userId,ids:readSeenOffers(userId)}));
  useEffect(()=>{setSeen(current=>current.userId===userId?current:{userId,ids:readSeenOffers(userId)});},[userId]);
  useEffect(()=>{if(seen.userId===userId)storeSeenOffers(userId,seen.ids);},[userId,seen]);
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{const update=()=>setNow(previous=>getDateKey(previous)===getDateKey(new Date())?previous:new Date());const timer=setInterval(update,60000);document.addEventListener('visibilitychange',update);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update);};},[]);
  const { currentData: data, isError, isLoading, refetch } = useGetAvailableOrdersQuery(userId,{skip:!userId,refetchOnMountOrArgChange:true});
  useEffect(()=>{
    const refresh=()=>{if(userId&&document.visibilityState==='visible')void refetch();};
    const message=event=>{if(event.data?.type==='doctra:available-orders')refresh();};
    const timer=setInterval(refresh,10000);
    document.addEventListener('visibilitychange',refresh);
    navigator.serviceWorker?.addEventListener('message',message);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);navigator.serviceWorker?.removeEventListener('message',message);};
  },[refetch,userId]);
  const [acceptOffer, { isLoading: isAccepting }] = useAcceptOrderOfferMutation();
  const [skipOffer, { isLoading: isSkipping }] = useSkipOrderOfferMutation();
  const [actionState, setActionState] = useState({ offerId: '', action: '' });
  const [expandedOfferId, setExpandedOfferId] = useState('');
  const [confirmation,setConfirmation]=useState(null);
  const [confirming,setConfirming]=useState(false);
  const confirmLock=useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(()=>{setExpandedOfferId('');setConfirmation(null);setConfirming(false);confirmLock.current=false;setActionState({offerId:'',action:''});setMessage('');setError('');},[userId]);
  const offers = data?.offers || [];
  const currentOffer=confirmation?.userId===userId&&offers.find(o=>o.id===confirmation.offer.id&&o.orderId===confirmation.offer.orderId);
  const available=Boolean(currentOffer&&!isError);
  const selectedOrder=(currentOffer||(confirmation?.userId===userId?confirmation.offer:null))?.order;
  const assignmentRequired=selectedOrder?.confirmationMode==='on-acceptance'||selectedOrder?.metadata?.primeTransfer?.confirmationMode==='on-acceptance';
  const carNames={'standart':'Standard',standard:'Standard',comfort:'Comfort',minivan:'Minivan',premium:'Premium','premium-minivan':'Premium Minivan'};
  const assignedCars=selectedOrder?.vehicleTypes||selectedOrder?.metadata?.primeTransfer?.cars||[];
  const defaultVehicle=assignedCars.map(car=>(carNames[car.type]||car.type)+(car.count>1?' ×'+car.count:'')).join(', ');
  const assignmentDefaults={name:user?.profile?.driver?.name||user?.name||'',phone:user?.phone||'',vehicle:defaultVehicle,plate:user?.profile?.driver?.spz||''};
  function requestConfirmation(action,offer){
    if(confirmation||confirmLock.current||isAccepting||isSkipping)return;
    setConfirmation({action,offer,userId});
  }
  function closeConfirmation(){if(!confirmLock.current)setConfirmation(null);}
  async function confirmAction(assignment){
    if(!confirmation||!available||confirmLock.current)return;
    confirmLock.current=true;setConfirming(true);
    try{
      if(confirmation.action==='accept')await acceptAvailableOrder(currentOffer,assignment);
      else await skipAvailableOrder(currentOffer);
    }finally{setConfirmation(null);setConfirming(false);confirmLock.current=false;}
  }

  async function acceptAvailableOrder(offer,assignment) {
    setMessage('');
    setError('');
    setActionState({ offerId: offer.id, action: 'accept' });

    try {
      await acceptOffer({
        orderId: offer.orderId,
        offerId: offer.id,
        assignment,
      }).unwrap();
      setMessage(t('availableOrders.accepted'));
    } catch (acceptError) {
      setError(resolveErrorMessage(acceptError, t('availableOrders.failedAccept')));
    } finally {
      setActionState({ offerId: '', action: '' });
    }
  }

  async function skipAvailableOrder(offer) {
    setMessage('');
    setError('');
    setActionState({ offerId: offer.id, action: 'skip' });

    try {
      await skipOffer({
        orderId: offer.orderId,
        offerId: offer.id,
      }).unwrap();
      setMessage(t('availableOrders.skipped'));
    } catch (skipError) {
      setError(resolveErrorMessage(skipError, t('availableOrders.failedSkip')));
    } finally {
      setActionState({ offerId: '', action: '' });
    }
  }

  return (
    <section className="availableOrdersPage pageStack">
      <WorkspaceTabs />

      {message ? <p className="availableOrdersPage-message">{message}</p> : null}
      {error ? <p className="availableOrdersPage-error">{error}</p> : null}

      {isLoading ? (
        <RequestLoadingState className="availableOrdersPage-empty" label={t('common.loadingOrders')} />
      ) : null}
      {isError ? <p className="availableOrdersPage-error">{t('common.failedOrder')}</p> : null}

      {!isLoading && !isError && !offers.length ? (
        <div className="screenCard">
          <div className="availableOrdersPage-empty">
            <p>{t('availableOrders.empty')}</p>
          </div>
        </div>
      ) : null}

      {!isLoading && !isError && offers.length ? (
        <div className="availableOrdersList">
          {offers.map(offer => (
            <AvailableOrderCard
              key={offer.id}
              actionState={actionState}
              isAccepting={isAccepting}
              isSkipping={isSkipping}
              offer={offer}
              expanded={expandedOfferId===offer.id}
              isNew={Boolean(userId&&seen.userId===userId&&!seen.ids.includes(offer.id))}
              language={language}
              now={now}
              onToggle={()=>{setExpandedOfferId(current=>current===offer.id?'':offer.id);setSeen(current=>({userId,ids:addSeenOffer(current.userId===userId?current.ids:readSeenOffers(userId),offer.id)}));}}
              onAccept={offer=>requestConfirmation('accept',offer)}
              onSkip={offer=>requestConfirmation('skip',offer)}
              t={t}
            />
          ))}
        </div>
      ) : null}
      {confirmation?.userId===userId?<AvailableOrderConfirmation key={confirmation.offer.id+confirmation.action} action={confirmation.action} summary={getOfferOrderSummary(currentOffer||confirmation.offer,t)} available={available} busy={confirming||isAccepting||isSkipping} language={language} t={t} assignmentRequired={assignmentRequired} assignmentDefaults={assignmentDefaults} onCancel={closeConfirmation} onConfirm={confirmAction}/>:null}
    </section>
  );
}
