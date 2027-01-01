import {randomUUID} from 'node:crypto';

const LANGUAGES=new Set(['uk','en','cs','ru','de','fr','es','zh']);
export const normalizeConfirmationLanguage=value=>LANGUAGES.has(value)?value:'en';
export const isValidConfirmationEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export const requiresAssignmentConfirmation=order=>order?.source==='prime-transfer'&&order?.metadata?.primeTransfer?.confirmationMode==='on-acceptance';
const text=(value,max=160)=>typeof value==='string'?value.trim().replace(/[\r\n\t]+/g,' ').slice(0,max):'';
const phoneNumber=value=>typeof value==='string'?value.trim().replace(/[\s().-]/g,'').replace(/^00/,'+'):'';

export function driverConfirmationSnapshot(assignment,actor) {
  // The driver explicitly confirms the actual contact/car shown to this customer.
  // Never substitute the passenger phone or fabricate a plate.
  if(!assignment||typeof assignment!=='object'||Array.isArray(assignment))throw new Error('Driver confirmation details are required');
  const driverName=text(assignment.name||actor?.profile?.driver?.name||actor?.name,160);
  const driverPhone=phoneNumber(assignment.phone||actor?.phone);
  const vehicle=text(assignment.vehicle,160);
  const plate=text(assignment.plate,40);
  if(!/\S+\s+\S+/.test(driverName)||!/^\+[1-9]\d{6,14}$/.test(driverPhone)||!vehicle)throw new Error('Driver confirmation details are required');
  return {driverName,driverPhone,vehicle,plate};
}

const copy={
  uk:['Трансфер підтверджено','Ваш трансфер підтверджено','Водій прийняв ваше замовлення. Збережіть його контакти для зустрічі.','Номер замовлення','Дата і час поїздки (Прага)','Маршрут','Вартість поїздки','Водій','Телефон','Автомобіль','Номерний знак','Дякуємо, що обрали Prime-Transfer.'],
  en:['Transfer confirmed','Your transfer is confirmed','Your driver has accepted this journey. Save the driver’s contact details for pickup.','Order number','Pickup date and time (Prague)','Route','Journey price','Driver','Phone','Vehicle','Registration plate','Thank you for choosing Prime-Transfer.'],
  cs:['Transfer potvrzen','Váš transfer je potvrzen','Řidič přijal vaši jízdu. Uložte si jeho kontaktní údaje pro vyzvednutí.','Číslo objednávky','Datum a čas vyzvednutí (Praha)','Trasa','Cena jízdy','Řidič','Telefon','Vozidlo','Registrační značka','Děkujeme, že jste si vybrali Prime-Transfer.'],
  ru:['Трансфер подтверждён','Ваш трансфер подтверждён','Водитель принял вашу поездку. Сохраните его контакты для встречи.','Номер заказа','Дата и время поездки (Прага)','Маршрут','Стоимость поездки','Водитель','Телефон','Автомобиль','Госномер','Спасибо, что выбрали Prime-Transfer.'],
  de:['Transfer bestätigt','Ihr Transfer ist bestätigt','Ihr Fahrer hat die Fahrt angenommen. Speichern Sie seine Kontaktdaten für die Abholung.','Buchungsnummer','Abholzeit (Prag)','Strecke','Fahrpreis','Fahrer','Telefon','Fahrzeug','Kennzeichen','Vielen Dank, dass Sie Prime-Transfer gewählt haben.'],
  fr:['Transfert confirmé','Votre transfert est confirmé','Votre chauffeur a accepté ce trajet. Gardez ses coordonnées pour le rendez-vous.','Numéro de réservation','Date et heure de prise en charge (Prague)','Trajet','Prix du trajet','Chauffeur','Téléphone','Véhicule','Immatriculation','Merci d’avoir choisi Prime-Transfer.'],
  es:['Traslado confirmado','Tu traslado está confirmado','Tu conductor ha aceptado el trayecto. Guarda sus datos de contacto para la recogida.','Número de reserva','Fecha y hora de recogida (Praga)','Trayecto','Precio del trayecto','Conductor','Teléfono','Vehículo','Matrícula','Gracias por elegir Prime-Transfer.'],
  zh:['接送服务已确认','您的接送服务已确认','司机已接受本次行程，请保存司机的联系方式以便接车。','预订编号','接车日期与时间（布拉格）','路线','行程价格','司机','电话','车辆','车牌号','感谢您选择 Prime-Transfer。'],
};
const updateCopy={
  uk:['Зміни у трансфері','Оновлені дані вашого трансферу','Дані вашої поїздки оновлено. Перевірте актуальний маршрут, час, вартість та контакти водія.'],
  en:['Transfer updated','Your transfer details have been updated','Your journey has been updated. Please check the latest route, pickup time, price and driver details.'],
  cs:['Změna transferu','Údaje o transferu byly aktualizovány','Zkontrolujte aktuální trasu, datum, cenu a kontaktní údaje řidiče.'],
  ru:['Изменения трансфера','Данные трансфера обновлены','Проверьте актуальные маршрут, время, стоимость и контакты водителя.'],
  de:['Transfer aktualisiert','Ihre Transferdaten wurden aktualisiert','Bitte prüfen Sie Strecke, Abholzeit, Preis und Fahrerkontakt.'],
  fr:['Transfert mis à jour','Les détails de votre transfert ont été mis à jour','Vérifiez le trajet, l’heure, le prix et les coordonnées du chauffeur.'],
  es:['Traslado actualizado','Los datos de su traslado se han actualizado','Compruebe el trayecto, la hora, el precio y los datos del conductor.'],
  zh:['接送服务已更新','您的接送信息已更新','请确认最新路线、接车时间、价格及司机联系方式。'],
};
function address(value){return text(typeof value==='string'?value:value?.address,600);}
export function buildAssignmentEmail(order,snapshot,{kind='assignment'}={}) {
  const language=normalizeConfirmationLanguage(order?.metadata?.primeTransfer?.language);
  const labels=kind==='update'?[...updateCopy[language],...copy[language].slice(3)]:copy[language],trip=order?.contractData?.trip||order?.trip||{};
  const email=order?.contractData?.customer?.email||order?.customer?.email;
  if(!isValidConfirmationEmail(email))throw new Error('Confirmation email is invalid');
  const number=text(order.orderNumber,100);
  return {
    customer_email:email.trim(),email_subject:labels[0]+' — '+number,
    confirmation_heading:labels[1],confirmation_intro:labels[2],
    order_number_label:labels[3],order_number:number,
    trip_time_label:labels[4],trip_time:text(trip.time,48).replace('T',' '),
    route_label:labels[5],from:address(trip.from),to:address(trip.to),
    price_label:labels[6],price:text(order.metadata?.primeTransfer?.originalPrice||order.totalPrice,80),
    driver_label:labels[7],driver_name:snapshot.driverName,driver_block_style:'',
    phone_label:labels[8],driver_phone:snapshot.driverPhone,
    vehicle_label:labels[9],vehicle:snapshot.vehicle,
    plate_label:labels[10],plate:snapshot.plate,plate_row_style:snapshot.plate?'':'display:none;',
    closing:labels[11],
  };
}
export async function enqueueAssignmentConfirmation(tx,order,offerId,driverUserId,snapshot) {
  if(!requiresAssignmentConfirmation(order))return null;
  const payload=buildAssignmentEmail(order,snapshot);
  // One immutable confirmation per accepted Prime leg; atomic with acceptance.
  return tx.assignmentConfirmationDelivery.upsert({
    where:{offerId_kind_revision:{offerId,kind:'assignment',revision:0}},update:{},
    create:{id:randomUUID(),orderId:order.id,offerId,kind:'assignment',revision:0,driverUserId,payload},
  });
}

export async function enqueueManagerCorrection(tx,order,offerId,driverUserId,snapshot,revision){
  return tx.assignmentConfirmationDelivery.upsert({
    where:{offerId_kind_revision:{offerId,kind:'update',revision}},update:{},
    create:{id:randomUUID(),orderId:order.id,offerId,kind:'update',revision,driverUserId,payload:buildAssignmentEmail(order,snapshot,{kind:'update'})}
  });
}
export function assignmentEmailConfig(env=process.env) {
  if(env.ASSIGNMENT_EMAIL_ENABLED!=='true')return null;
  const serviceId=env.ASSIGNMENT_EMAILJS_SERVICE_ID,templateId=env.ASSIGNMENT_EMAILJS_TEMPLATE_ID,
    publicKey=env.ASSIGNMENT_EMAILJS_PUBLIC_KEY,privateKey=env.ASSIGNMENT_EMAILJS_PRIVATE_KEY;
  if(!serviceId||!templateId||!publicKey||!privateKey)return null;
  return {serviceId,templateId,publicKey,privateKey};
}
export async function sendAssignmentEmail(payload,config=assignmentEmailConfig(),fetcher=globalThis.fetch) {
  if(!config)throw Object.assign(new Error('Provider not configured'),{statusCode:0});
  const response=await fetcher('https://api.emailjs.com/api/v1.0/email/send',{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({service_id:config.serviceId,template_id:config.templateId,user_id:config.publicKey,accessToken:config.privateKey,template_params:payload}),
    signal:AbortSignal.timeout(15000),
  });
  if(!response.ok)throw Object.assign(new Error('Provider rejected confirmation'),{statusCode:response.status});
}
// EmailJS has no idempotency key. Acknowledge successful sends once, retry
// explicit rate limits, and hold ambiguous failures for review rather than
// sending a possibly duplicate customer confirmation.
export async function drainAssignmentConfirmations(db,{send=sendAssignmentEmail,now=new Date(),limit=10}={}) {
  if(send===sendAssignmentEmail&&!assignmentEmailConfig())return 0;
  const expired=await db.assignmentConfirmationDelivery.updateMany({where:{status:'sending',leaseUntil:{lte:now}},data:{status:'uncertain',leaseUntil:null,lastError:'unfinished send'}});
  if(expired.count)console.warn('Assignment email delivery uncertain:',expired.count);
  const jobs=await db.assignmentConfirmationDelivery.findMany({where:{status:'pending',nextAttempt:{lte:now}},orderBy:{nextAttempt:'asc'},take:limit,select:{id:true}});
  for(const {id} of jobs) {
    const claimed=await db.assignmentConfirmationDelivery.updateMany({where:{id,status:'pending',nextAttempt:{lte:now}},data:{status:'sending',leaseUntil:new Date(Date.now()+90000),attempts:{increment:1}}});
    if(!claimed.count)continue;
    const job=await db.assignmentConfirmationDelivery.findUnique({where:{id},include:{order:{select:{userId:true,source:true,metadata:true}}}});
    if(!job)continue;
    try {
      const offer=await db.orderOffer.findUnique({where:{id:job.offerId},select:{status:true,acceptedByUserId:true,orderId:true}});
      if((job.kind==='update'&&job.order.metadata?.primeManagement?.syncRevision!==job.revision)||job.order.userId!==job.driverUserId||job.order.source!=='prime-transfer'||offer?.orderId!==job.orderId||offer.status!=='accepted'||offer.acceptedByUserId!==job.driverUserId) {
        await db.assignmentConfirmationDelivery.updateMany({where:{id,status:'sending'},data:{status:'canceled',payload:{},leaseUntil:null,lastError:'assignment no longer current'}});
        continue;
      }
      await send(job.payload);
      await db.assignmentConfirmationDelivery.updateMany({where:{id,status:'sending'},data:{status:'sent',sentAt:new Date(),payload:{},leaseUntil:null,lastError:null}});
    } catch(error) {
      const code=Number(error?.statusCode);
      if(code===429&&job.attempts<10) {
        const delay=Math.min(3600000,60000*2**Math.min(6,job.attempts-1));
        await db.assignmentConfirmationDelivery.updateMany({where:{id,status:'sending'},data:{status:'pending',leaseUntil:null,nextAttempt:new Date(Date.now()+delay),lastError:'HTTP 429'}});
      } else {
        const state=(code>=400&&code<500)?'failed':'uncertain';
        await db.assignmentConfirmationDelivery.updateMany({where:{id,status:'sending'},data:{status:state,leaseUntil:null,lastError:Number.isInteger(code)&&code>0?'HTTP '+code:'provider or connection uncertain'}});
        console.warn('Assignment email delivery '+state,Number.isInteger(code)&&code>0?code:'network');
      }
    }
  }
  return jobs.length;
}
let running=false;
export async function runAssignmentEmailQueue(db) {
  if(running||!assignmentEmailConfig())return;
  running=true;
  try {for(let batch=0;batch<5;batch++){const n=await drainAssignmentConfirmations(db);if(n<10)break;}}
  catch{console.warn('Assignment email queue temporarily unavailable');}
  finally{running=false;}
}
