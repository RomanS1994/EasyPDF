import {useEffect,useId,useRef,useState} from 'react';
import {SvgIcon} from '@shared/app/components/SvgIcon/SvgIcon.jsx';
import {RequestLoader} from '@shared/app/components/RequestLoader/RequestLoader.jsx';
import './AvailableOrderConfirmation.css';

const messages={
  uk:{acceptTitle:'Прийняти замовлення?',acceptCopy:'Замовлення перейде в «Мої замовлення». Інші водії більше не зможуть його прийняти.',skipTitle:'Пропустити замовлення?',skipCopy:'Це замовлення більше не відображатиметься у твоїх «Доступних».',unavailable:'Це замовлення вже недоступне. Онови список.',driverShare:'Підтвердьте дані водія та авто, які отримає клієнт.',name:'Ім’я та прізвище водія',phone:'Телефон водія (+420…)',vehicle:'Тип / модель автомобіля',plate:'Номерний знак (необов’язково)'},
  en:{acceptTitle:'Accept this order?',acceptCopy:'The order will move to My Orders. Other drivers will no longer be able to accept it.',skipTitle:'Skip this order?',skipCopy:'This order will no longer appear in your Available list.',unavailable:'This order is no longer available. Refresh the list.',driverShare:'Confirm the driver and vehicle details that will be sent to the customer.',name:'Driver first and last name',phone:'Driver phone (+ country code)',vehicle:'Vehicle class / model',plate:'Registration plate (optional)'},
  cs:{acceptTitle:'Přijmout objednávku?',acceptCopy:'Objednávka se přesune do Mých objednávek. Ostatní řidiči ji už nemohou přijmout.',skipTitle:'Přeskočit objednávku?',skipCopy:'Tato objednávka se už nebude zobrazovat mezi vašimi dostupnými objednávkami.',unavailable:'Tato objednávka již není dostupná. Obnovte seznam.',driverShare:'Potvrďte údaje o řidiči a vozidle, které obdrží zákazník.',name:'Jméno a příjmení řidiče',phone:'Telefon řidiče (+420…)',vehicle:'Typ / model vozidla',plate:'Registrační značka (nepovinné)'},
};

export function AvailableOrderConfirmation({action,summary,available,busy,language,t,onCancel,onConfirm,assignmentRequired=false,assignmentDefaults={}}) {
  const dialog=useRef(null),cancelButton=useRef(null);
  const titleId=useId(),descriptionId=useId();
  const accept=action==='accept',copy=messages[language]||messages.uk;
  const needsAssignment=accept&&assignmentRequired;
  const [assignment,setAssignment]=useState(()=>({name:assignmentDefaults.name||'',phone:assignmentDefaults.phone||'',vehicle:assignmentDefaults.vehicle||'',plate:assignmentDefaults.plate||''}));
  const phone=assignment.phone.trim().replace(/[\s().-]/g,'').replace(/^00/,'+');
  const validAssignment=!needsAssignment||(/\S+\s+\S+/.test(assignment.name.trim())&&/^\+[1-9]\d{6,14}$/.test(phone)&&Boolean(assignment.vehicle.trim()));
  const field=(key,label,type='text',maxLength=160)=><label className="availableOrderConfirm-field"><span>{label}</span><input type={type} maxLength={maxLength} value={assignment[key]} disabled={busy} onChange={event=>setAssignment(current=>({...current,[key]:event.target.value}))}/></label>;
  useEffect(()=>{
    const node=dialog.current;if(!node)return;
    if(!node.open)node.showModal();
    cancelButton.current?.focus();
    return()=>{if(node.open)node.close();};
  },[]);
  const label=accept?t('availableOrders.accept'):t('availableOrders.skip');
  return <dialog ref={dialog} className={'availableOrderConfirm'+(needsAssignment?' availableOrderConfirm--assignment':'')} aria-labelledby={titleId} aria-describedby={descriptionId}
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
      {needsAssignment?<div className="availableOrderConfirm-driver">
        <p>{copy.driverShare}</p>
        <div className="availableOrderConfirm-fields">
          {field('name',copy.name)}
          {field('phone',copy.phone,'tel',40)}
          {field('vehicle',copy.vehicle)}
          {field('plate',copy.plate,'text',40)}
        </div>
      </div>:null}
      <div className="availableOrderConfirm-actions">
        <button ref={cancelButton} className="availableOrderConfirm-button availableOrderConfirm-cancel" type="button" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
        <button className={`availableOrderConfirm-button ${accept?'availableOrderConfirm-accept':'availableOrderConfirm-skip'}`} type="button" disabled={busy||!available||!validAssignment} onClick={()=>onConfirm(needsAssignment?{...assignment,phone}:undefined)}>
          {busy?<RequestLoader inline size="sm" label={accept?t('availableOrders.accepting'):t('availableOrders.skipping')}/>:<><SvgIcon name={accept?'check-circle':'clear'}/>{label}</>}
        </button>
      </div>
    </dialog>;
}
