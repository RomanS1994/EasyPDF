import {useEffect,useId,useRef} from 'react';
import {SvgIcon} from '@shared/app/components/SvgIcon/SvgIcon.jsx';
import {RequestLoader} from '@shared/app/components/RequestLoader/RequestLoader.jsx';
import './AvailableOrderConfirmation.css';

const messages={
  uk:{acceptTitle:'Прийняти замовлення?',acceptCopy:'Замовлення перейде в «Мої замовлення». Інші водії більше не зможуть його прийняти.',skipTitle:'Пропустити замовлення?',skipCopy:'Це замовлення більше не відображатиметься у твоїх «Доступних».',unavailable:'Це замовлення вже недоступне. Онови список.'},
  en:{acceptTitle:'Accept this order?',acceptCopy:'The order will move to My Orders. Other drivers will no longer be able to accept it.',skipTitle:'Skip this order?',skipCopy:'This order will no longer appear in your Available list.',unavailable:'This order is no longer available. Refresh the list.'},
  cs:{acceptTitle:'Přijmout objednávku?',acceptCopy:'Objednávka se přesune do Mých objednávek. Ostatní řidiči ji už nemohou přijmout.',skipTitle:'Přeskočit objednávku?',skipCopy:'Tato objednávka se už nebude zobrazovat mezi vašimi dostupnými objednávkami.',unavailable:'Tato objednávka již není dostupná. Obnovte seznam.'},
};

export function AvailableOrderConfirmation({action,summary,available,busy,language,t,onCancel,onConfirm}) {
  const dialog=useRef(null),cancelButton=useRef(null);
  const titleId=useId(),descriptionId=useId();
  const accept=action==='accept',copy=messages[language]||messages.uk;
  useEffect(()=>{
    const node=dialog.current;if(!node)return;
    if(!node.open)node.showModal();
    cancelButton.current?.focus();
    return()=>{if(node.open)node.close();};
  },[]);
  const label=accept?t('availableOrders.accept'):t('availableOrders.skip');
  return <dialog ref={dialog} className="availableOrderConfirm" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
      <div className={`availableOrderConfirm-icon ${accept?'is-accept':'is-skip'}`} aria-hidden="true"><SvgIcon name={accept?'check-circle':'clear'}/></div>
      <h2 id={titleId}>{accept?copy.acceptTitle:copy.skipTitle}</h2>
      <p id={descriptionId}>{!available&&!busy?copy.unavailable:accept?copy.acceptCopy:copy.skipCopy}</p>
      <div className="availableOrderConfirm-summary">
        <div className="availableOrderConfirm-reference"><SvgIcon name="hash"/><span>{summary.orderNumber}</span></div>
        <div className="availableOrderConfirm-route"><SvgIcon name="location"/><span>{summary.from}</span></div>
        <div className="availableOrderConfirm-route destination"><SvgIcon name="location"/><span>{summary.to}</span></div>
        <div className="availableOrderConfirm-meta"><span><SvgIcon name="wallet"/>{summary.totalPrice}</span><span><SvgIcon name="calendar"/>{summary.tripTime}</span></div>
      </div>
      <div className="availableOrderConfirm-actions">
        <button ref={cancelButton} className="availableOrderConfirm-button availableOrderConfirm-cancel" type="button" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
        <button className={`availableOrderConfirm-button ${accept?'availableOrderConfirm-accept':'availableOrderConfirm-skip'}`} type="button" disabled={busy||!available} onClick={onConfirm}>
          {busy?<RequestLoader inline size="sm" label={accept?t('availableOrders.accepting'):t('availableOrders.skipping')}/>:<><SvgIcon name={accept?'check-circle':'clear'}/>{label}</>}
        </button>
      </div>
    </dialog>;
}
