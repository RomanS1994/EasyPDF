import { useEffect, useId, useState } from 'react';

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
import './AvailableOrdersPage.css';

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
    flightNumber: contractData.flightNumber || trip.flightNumber || '',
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

export function AvailableOrderCard({
  actionState,
  isAccepting,
  isSkipping,
  offer,
  onAccept,
  onSkip,
  expanded,
  onToggle,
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
    <article className={`availableOrderCard${expanded?' availableOrderCard--expanded':''}`}>
      <button className="availableOrderSummary" type="button" aria-expanded={expanded} aria-controls={detailId} onClick={onToggle}>
        <span className={`availableOrderCard-icon${premium?' availableOrderCard-icon--premium':''}`}>
          <VehicleIcon van={van} fallback={!vehicles} />
        </span>
        <span className="availableOrderSummary-main">
          <span className="availableOrderSummary-class">{vehicles||summary.customerName}</span>
          <span className="availableOrderSummary-time"><SvgIcon name="clock"/>{summary.tripTime}</span>
        </span>
        <span className="availableOrderSummary-price">{summary.totalPrice}</span>
        <span className="availableOrderSummary-chevron"><SvgIcon name="chevron-right"/></span>
        <span className="availableOrderSummary-route">
          <span className="availableOrderSummary-stop"><span className="availableOrderSummary-dot"/><span>{summary.from}</span></span>
          <span className="availableOrderSummary-stop"><span className="availableOrderSummary-dot availableOrderSummary-dot--destination"/><span>{summary.to}</span></span>
        </span>
        {marketplace&&childSeats.total>0?<span className="availableOrderSummary-seats">{t('contract.childSeatsSummary')} · {childSeats.total}</span>:null}
        {marketplace&&offer.isOriginator&&seconds>0?<span className="availableOrderPriority">{t('availableOrders.priority',{seconds})}</span>:null}
      </button>
      <div id={detailId} className="availableOrderDetails" hidden={!expanded}>
        <header className="availableOrderCard-titleBlock">
          <span>{summary.orderNumber}</span>
          <strong>{summary.customerName}</strong>
        </header>
        <div className="availableOrderRoute">
          <div><span>{t('contract.from')}</span><strong>{summary.from}</strong></div>
          <SvgIcon name="route" />
          <div><span>{t('contract.to')}</span><strong>{summary.to}</strong></div>
        </div>
      <dl className="availableOrderMeta">
        <div>
          <dt>{t('contract.tripTime')}</dt>
          <dd>{summary.tripTime}</dd>
        </div>
        <div>
          <dt>{t('contract.amountDue')}</dt>
          <dd>{summary.totalPrice}</dd>
        </div>
        {marketplace&&vehicles?<div><dt>{t('availableOrders.vehicle')}</dt><dd>{vehicles}</dd></div>:null}
        {marketplace?<div><dt>{t('contract.passengers')} / {t('contract.luggageUnits')}</dt><dd>{passengers} / {luggage}</dd></div>:null}
        <div>
          <dt>{t('availableOrders.sentBy')}</dt>
          <dd>{summary.sender}</dd>
        </div>
        {summary.createdBy!==summary.sender?<div>
          <dt>{t('orderDispatch.createdBy')}</dt>
          <dd>{summary.createdBy}</dd>
        </div>:null}
        {summary.flightNumber?<div><dt>{t('contract.flightNumber')}</dt><dd>{summary.flightNumber}</dd></div>:null}
        {summary.driverComment&&(!marketplace||offer.isOriginator)?<div className="availableOrderMeta-comment"><dt>{t('contract.driverComment')}</dt><dd>{summary.driverComment}</dd></div>:null}
      </dl>

      {offer.targetType==='prime-marketplace'?<OrderChildSeats order={offer.order}/>:null}
      {offer.targetType==='prime-marketplace'&&!offer.isOriginator?<p className="availableOrderPrivacy">{t('availableOrders.contactAfterAccept')}</p>:null}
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
  const { t } = useI18n();
  const { data, isError, isLoading, refetch } = useGetAvailableOrdersQuery(undefined,{refetchOnMountOrArgChange:true});
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==='visible')void refetch();};
    const message=event=>{if(event.data?.type==='doctra:available-orders')refresh();};
    const timer=setInterval(refresh,10000);
    document.addEventListener('visibilitychange',refresh);
    navigator.serviceWorker?.addEventListener('message',message);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);navigator.serviceWorker?.removeEventListener('message',message);};
  },[refetch]);
  const [acceptOffer, { isLoading: isAccepting }] = useAcceptOrderOfferMutation();
  const [skipOffer, { isLoading: isSkipping }] = useSkipOrderOfferMutation();
  const [actionState, setActionState] = useState({ offerId: '', action: '' });
  const [expandedOfferId, setExpandedOfferId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const offers = data?.offers || [];

  async function acceptAvailableOrder(offer) {
    setMessage('');
    setError('');
    setActionState({ offerId: offer.id, action: 'accept' });

    try {
      await acceptOffer({
        orderId: offer.orderId,
        offerId: offer.id,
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
              onToggle={()=>setExpandedOfferId(current=>current===offer.id?'':offer.id)}
              onAccept={acceptAvailableOrder}
              onSkip={skipAvailableOrder}
              t={t}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
