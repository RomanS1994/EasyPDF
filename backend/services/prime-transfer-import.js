import { timingSafeEqual, createHash } from 'node:crypto';
import { buildOrderRecord } from './orders.js';
import {isValidConfirmationEmail,normalizeConfirmationLanguage} from './assignment-confirmation.js';

const hash = value => createHash('sha256').update(value).digest();
export function authorizedImport(header, secret) {
  return typeof secret === 'string' && secret.length >= 32 &&
    typeof header === 'string' && timingSafeEqual(hash(header), hash('Bearer ' + secret));
}

function requiredText(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('Invalid booking field');
  return value.trim();
}
function optionalText(value, max) {
  if (value == null || value === '') return '';
  return requiredText(value, max);
}
function money(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10000000) throw new Error('Invalid booking price');
  return Math.round(value * 100);
}
function count(value) {
  if (value == null) return 0;
  if (!Number.isInteger(value) || value < 0 || value > 1000) throw new Error('Invalid booking count');
  return value;
}
// Source Google directions use metres and seconds. Ignore missing or malformed
// optional metrics instead of rejecting an otherwise valid booking.
function routeMetric(value,max) {
  const number=value?.value;
  return typeof number==='number'&&Number.isFinite(number)&&number>0&&number<=max?Math.round(number):null;
}
function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error('Invalid booking time');
  return new Date(value).toISOString();
}
function pragueTime(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Prague', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(new Date(value));
  const map = Object.fromEntries(parts.map(({type,value})=>[type,value]));
  return map.year+'-'+map.month+'-'+map.day+'T'+map.hour+':'+map.minute;
}
function scheduledLocalTime(value, fallback) {
  if (value == null || value === '') return pragueTime(fallback);
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Invalid local time');
  const date = new Date(value+':00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,16)!==value) throw new Error('Invalid local time');
  return value;
}
export function normalizePrimeBooking(body, {usdToCzkRate} = {}) {
  const id = requiredText(body?.id, 24);
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new Error('Invalid booking id');
  const number = requiredText(body.orderNumber, 80);
  const c = body.customer || {};
  const customer = {name:requiredText(c.name,200), email:optionalText(c.email,320), phone:optionalText(c.phone,80)};
  if (!customer.email && !customer.phone) throw new Error('Missing customer contact');
  const confirmationMode=body.confirmationMode==='on-acceptance'?'on-acceptance':null;
  if(confirmationMode&&!isValidConfirmationEmail(customer.email))throw new Error('Invalid booking email');
  const language=normalizeConfirmationLanguage(body.language);
  const currency = requiredText(body.currency,3).toUpperCase();
  if (!['CZK','EUR','USD'].includes(currency)) throw new Error('Unsupported booking currency');
  if (currency === 'USD' && !(Number.isFinite(usdToCzkRate) && usdToCzkRate > 0)) throw new Error('USD conversion not configured');
  const total = money(body.totalOrderPrice);
  const from = requiredText(body.trip?.from, 600), to = requiredText(body.trip?.to, 600);
  const departure = instant(body.trip?.time);
  const distanceMeters=routeMetric(body.trip?.distance,20_000_000);
  const durationSeconds=routeMetric(body.trip?.duration,604_800);
  const returned = body.returnTrip === true;
  const returnTime = returned ? instant(body.returnTripTime) : null;
  const departureLocal = scheduledLocalTime(body.trip?.localTime,departure);
  const returnLocal = returned ? scheduledLocalTime(body.returnLocalTime,returnTime) : null;
  if (returned && returnLocal <= departureLocal) throw new Error('Return time must follow departure');
  const outboundPrice = returned ? money(body.totalTripPrice) : total;
  if (outboundPrice > total) throw new Error('Invalid return price allocation');
  const extras = body.extras || {};
  const childSeatCounts = {booster:count(extras.childSeats?.booster), child:count(extras.childSeats?.child), infant:count(extras.childSeats?.infant)};
  const childSeats = {enabled:Object.values(childSeatCounts).some(value=>value>0),...childSeatCounts};
  const passengers = count(extras.passengers);
  const luggageUnits = count(extras.luggageUnits);
  const cars = Array.isArray(body.cars) ? body.cars.slice(0,20).map(car=>({type:requiredText(car.type,80), count:count(car.count)})) : [];
  const note = optionalText(body.note, 2000);
  const flightNumber = optionalText(body.flightNumber, 80);
  const legs = [{key:'outbound',from,to,time:departure,localTime:departureLocal,amount:outboundPrice,flightNumber}];
  if (returned) legs.push({key:'return',from:to,to:from,time:returnTime,localTime:returnLocal,amount:total-outboundPrice,flightNumber:''});
  // When the source quotes USD, use the configured source tariff conversion, never label USD as EUR.
  // Round the combined converted amount once, then allocate the residual to the last leg.
  const rate = currency === 'USD' ? usdToCzkRate : 1;
  let billed = 0;
  return {id:id.toLowerCase(),number,legs:legs.map((leg,index)=>{
    const amount = index === legs.length-1 ? Math.round(total*rate)-billed : Math.round(leg.amount*rate);
    billed += amount;
    const billedCurrency = currency === 'USD' ? 'CZK' : currency;
    const totalPrice = (amount/100).toFixed(2)+' '+billedCurrency;
    const originalPrice = (leg.amount/100).toFixed(2)+' '+currency;
    const trip = {from:{address:leg.from},to:{address:leg.to},time:leg.localTime,paymentMethod:'',luggageUnits,childSeats, ...(distanceMeters?{distanceMeters}:{}), ...(durationSeconds?{durationSeconds}:{}), ...(leg.key==='return'&&(distanceMeters||durationSeconds)?{routeMetricsEstimate:true}:{})};
    const contractData = {customer,trip,passengers,luggageUnits,flightNumber:leg.flightNumber,totalPrice,comment:note,originalQuotedPrice:originalPrice};
    return {contractData, status:'created',source:'prime-transfer',flightNumber:leg.flightNumber,totalPrice,
      metadata:{primeTransfer:{bookingId:id.toLowerCase(),bookingNumber:number,leg:leg.key,pickupInstant:leg.time,timezone:'Europe/Prague',originalPrice,conversionRate:rate,cars,note,paymentNotCollected:true,...(confirmationMode?{confirmationMode,language}:{})}}};
  })};
}

// The receipt is inserted before orders, in the same transaction. A replay returns the original IDs even after archive/transfer.
export async function importPrimeBooking(tx, booking, owner) {
  const key = 'prime-transfer:'+booking.id;
  const inserted = await tx.$executeRaw`INSERT INTO "prime_transfer_imports" ("id","ownerUserId","orderIds","createdAt") VALUES (${key},${owner.id},'[]'::jsonb,NOW()) ON CONFLICT ("id") DO NOTHING`;
  if (!inserted) {
    const receipt = await tx.primeTransferImport.findUnique({where:{id:key}});
    if (!receipt || receipt.ownerUserId !== owner.id) throw new Error('Import owner mismatch');
    return {duplicate:true,orderIds:receipt.orderIds};
  }
  const createdAt = new Date();
  const orderIds = [];
  for (const [index,leg] of booking.legs.entries()) {
    const record = buildOrderRecord(leg,owner,{createdAt:createdAt.toISOString(),orderSequence:index+1});
    const {createdAt:created,updatedAt:updated,...data} = record;
    const row = await tx.order.create({data:{...data,orderNumber:booking.number+(booking.legs.length>1 ? '-'+(index+1) : ''),createdAt:new Date(created),updatedAt:new Date(updated)}});
    orderIds.push(row.id);
    // Only IDs, no passenger data, in audit record.
    await tx.auditLog.create({data:{id:'prime-import:'+row.id,action:'order.imported',actorUserId:null,targetUserId:owner.id,entityType:'order',entityId:row.id,meta:{source:'prime-transfer',bookingId:booking.id},createdAt}});
  }
  await tx.primeTransferImport.update({where:{id:key},data:{orderIds}});
  return {duplicate:false,orderIds};
}
