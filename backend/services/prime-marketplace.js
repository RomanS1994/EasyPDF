import {randomUUID} from 'node:crypto';

export const PRIME_MARKETPLACE = 'prime-marketplace';
export const PRIME_PRIORITY_MS = 60_000;

export function eligibleMarketplaceDriver(user) {
  return !!user?.id && !user.deletedAt && ['user','manager'].includes(user.role);
}
export function marketplaceVisible(offer,user,now=new Date()) {
  if(!offer||offer.targetType!==PRIME_MARKETPLACE||offer.status!=='open'||!user?.id||user.deletedAt) return false;
  if(offer.expiresAt&&new Date(offer.expiresAt)<=now)return false;
  if(offer.targetUserId)return offer.targetUserId===user.id&&(eligibleMarketplaceDriver(user)||offer.fromUserId===user.id);
  if(offer.fromUserId===user.id)return true;
  return eligibleMarketplaceDriver(user)&&now.getTime()>=new Date(offer.createdAt).getTime()+PRIME_PRIORITY_MS;
}
export function marketplaceQuery(user,now=new Date()) {
  return {
    targetType:PRIME_MARKETPLACE,
    OR:[{targetUserId:null,OR:[{fromUserId:user.id},...(eligibleMarketplaceDriver(user)?[{createdAt:{lte:new Date(now.getTime()-PRIME_PRIORITY_MS)}}]:[])]},{targetUserId:user.id,...(eligibleMarketplaceDriver(user)?{}:{fromUserId:user.id})}],
    NOT:{targets:{some:{userId:user.id,status:{not:'pending'}}}},
  };
}
export async function publishPrimeMarketplace(tx,ownerId,orderIds,createdAt=new Date()) {
  // One independently claimable offer per transfer leg. Keep unclaimed orders
  // open in Available even if every current driver skips; never return into My Orders.
  if(!orderIds.length)return;
  await tx.orderOffer.createMany({data:orderIds.map(orderId=>({
    id:randomUUID(),orderId,fromUserId:ownerId,createdByUserId:ownerId,
    targetType:PRIME_MARKETPLACE,status:'open',expiresAt:null,createdAt,updatedAt:createdAt,
  }))});
}
export async function marketplaceAvailability(db,bookingId,user,now=new Date()) {
  const [baseBookingId,offerId]=String(bookingId).split(':offer:');
  const receipt=await db.primeTransferImport.findUnique({where:{id:'prime-transfer:'+baseBookingId},select:{orderIds:true}});
  if(!receipt||!Array.isArray(receipt.orderIds))return {available:false,retryAt:null};
  const offers=await db.orderOffer.findMany({where:{orderId:{in:receipt.orderIds},targetType:PRIME_MARKETPLACE,...(offerId?{id:offerId}:{})},include:{targets:{where:{userId:user.id},select:{status:true}}}});
  let retryAt=null;
  for(const offer of offers){
    if(offer.status!=='open'||(offer.expiresAt&&offer.expiresAt<=now)||offer.targets.some(target=>target.status!=='pending'))continue;
    if(marketplaceVisible(offer,user,now))return {available:true,retryAt:null};
    if(!offer.targetUserId&&eligibleMarketplaceDriver(user)){
      const release=new Date(new Date(offer.createdAt).getTime()+PRIME_PRIORITY_MS);
      if(release>now&&(!retryAt||release<retryAt))retryAt=release;
    }
  }
  return {available:false,retryAt};
}
export async function marketplaceIsOpenForUser(db,bookingId,user,now=new Date()) {
  return (await marketplaceAvailability(db,bookingId,user,now)).available;
}
export async function hasOpenMarketplaceOrder(db,orderId) {
  return !!(await db.orderOffer.findFirst({where:{orderId,targetType:PRIME_MARKETPLACE,status:'open'},select:{id:true}}));
}
export function marketplaceManagerFilter(userId) {
  // A pre-claim marketplace booking is operationally visible only in Available.
  // Its originating owner may review it as manager; other managers do not receive full records.
  return {OR:[{userId},{createdByUserId:userId,source:'prime-transfer'},{source:{not:'prime-transfer'},offers:{none:{targetType:PRIME_MARKETPLACE,status:'open'}}}]};
}
function locationArea(value) {
  const full=typeof value==='string'?value:value?.address||value?.name||'';
  const parts=String(full).split(',').map(p=>p.trim()).filter(Boolean);
  // Avoid exposing a private pickup house number before assignment.
  if(parts.length>=2) return parts.slice(1).join(', ');
  return String(full).replace(/\b\d+[\w/.-]*\b/g,'').replace(/\s+/g,' ').trim()||'-';
}
// A flight number is a public operational identifier, not arbitrary notes.
// Only expose recognized airline-flight code shapes before acceptance.
function publicFlightNumber(value) {
  if(typeof value!=='string')return '';
  const code=value.trim().toUpperCase().replace(/\s+/g,' ');
  const match=code.match(/^(?:([A-Z]{3}|[A-Z0-9]{2}))[ -]?(\d{1,5}[A-Z]?)$/);
  return match&&/[A-Z]/.test(match[1])?`${match[1]} ${match[2]}`:'';
}
function publicMetric(value,max) {
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=max?value:null;
}
export function publicMarketplaceOrder(order) {
  const contract=order.contractData||{},trip=contract.trip||order.trip||{};
  const seats=trip.childSeats;
  const quantity=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):0;
  const childSeats=seats&&typeof seats==='object'?{...(typeof seats.enabled==='boolean'?{enabled:seats.enabled}:{}),infant:quantity(seats.infant),child:quantity(seats.child),booster:quantity(seats.booster)}:null;
  // Whitelist only operational preview fields. The accepting driver receives
  // the complete authorized order afterwards; no customer contacts, notes or PDF here.
  const distanceMeters=publicMetric(trip.distanceMeters,20_000_000),durationSeconds=publicMetric(trip.durationSeconds,604_800);
  const flightNumber=publicFlightNumber(contract.flightNumber||order.flightNumber||trip.flightNumber);
  const safeTrip={from:locationArea(trip.from),to:locationArea(trip.to),time:trip.time||order.trip?.time||'',...(childSeats?{childSeats}:{}),luggageUnits:quantity(trip.luggageUnits||contract.luggageUnits),...(distanceMeters?{distanceMeters}:{}),...(durationSeconds?{durationSeconds}:{}),...(trip.routeMetricsEstimate===true&&(distanceMeters||durationSeconds)?{routeMetricsEstimate:true}:{})};
  return {id:order.id,orderNumber:order.orderNumber,status:order.status,source:'prime-transfer',...(order.metadata?.primeTransfer?.confirmationMode==='on-acceptance'?{confirmationMode:'on-acceptance'}:{}),
    customer:{name:'Prime-Transfer'},trip:safeTrip,totalPrice:order.totalPrice||contract.totalPrice||'',
    contractData:{trip:safeTrip,passengers:quantity(contract.passengers),totalPrice:order.totalPrice||contract.totalPrice||'',...(flightNumber?{flightNumber}:{})},
    vehicleTypes:Array.isArray(order.metadata?.primeTransfer?.cars)?order.metadata.primeTransfer.cars.map(car=>({type:String(car.type||'').slice(0,80),count:quantity(car.count)})):[]};
}
