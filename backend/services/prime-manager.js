import {randomUUID} from 'node:crypto';
import {normalizeUserProfile} from './profiles.js';
import {enqueueManagerCorrection} from './assignment-confirmation.js';
import {createAuditLog} from '../db/prisma-helpers.js';

export const PRIME_MANAGER_COMMISSION_BPS=1000;
const CURRENCIES=new Set(['EUR','CZK','USD']);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const str=(v,max=600)=>typeof v==='string'?v.trim().slice(0,max):'';
const iso=v=>v instanceof Date?v.toISOString():String(v||'');
const address=v=>str(typeof v==='string'?v:v?.address);
const pm=o=>plain(o?.metadata?.primeManagement)?o.metadata.primeManagement:{};
const prime=o=>o?.metadata?.primeTransfer||{};
export const allowedPrimeManager=(user,ownerId=process.env.PRIME_TRANSFER_IMPORT_OWNER_ID)=>!!ownerId&&user?.id===ownerId&&!user.deletedAt;
export const ownerPrimeOrder=(order,ownerId)=>order?.source==='prime-transfer'&&order.createdByUserId===ownerId&&!!prime(order).bookingId;
export const managerWhere=ownerId=>({source:'prime-transfer',createdByUserId:ownerId});
export const parsePrice=value=>{
  const m=String(value||'').trim().match(/^(\d+)(?:[.,](\d{1,2}))?\s*(EUR|CZK|USD)$/);
  if(!m)return null;
  const grossMinor=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
  return Number.isSafeInteger(grossMinor)&&grossMinor<=100_000_000?{grossMinor,currency:m[3]}:null;
};
const money=(minor,currency)=>(minor/100).toFixed(2)+' '+currency;
export const financeFor=(order,ownerId)=>{
  const quoted=parsePrice(prime(order).originalPrice||order.totalPrice);
  const grossMinor=quoted?.grossMinor??null,currency=quoted?.currency??null;
  const commissionMinor=grossMinor===null?null:Math.floor((grossMinor*PRIME_MANAGER_COMMISSION_BPS+5000)/10000);
  const selfOperated=order.userId===ownerId&&operationalStatus(order)!=='available';
  const test=pm(order).isTest===true||/(?:^|[^\p{L}\p{N}])(?:test|тест)(?:$|[^\p{L}\p{N}])/iu.test(str(order.contractData?.customer?.name||order.customer?.name))||/^(test|тест)$/iu.test(str(order.contractData?.comment));
  return {currency,grossMinor,commissionMinor,driverNetMinor:grossMinor===null?null:grossMinor-commissionMinor,
    settlementStatus:test?'test':selfOperated?'self-operated':pm(order).settlementStatus||'unbilled',test,selfOperated};
};
export function operationalStatus(order){
  const explicit=pm(order).status;
  if(['completed','canceled'].includes(explicit))return explicit;
  const offers=order.offers||[];
  if(offers.some(x=>x.status==='open'))return 'available';
  if(offers.some(x=>x.status==='accepted')||pm(order).assignedDriver)return 'assigned';
  return 'untracked'; // legacy import without a marketplace record
}
export function managerDriver(user,snapshot={},contract={}){
  if(!user)return null;
  const profile=normalizeUserProfile(user.profile,user.name);
  const actual=plain(snapshot)?snapshot:{};
  const party=plain(contract?.driver)?contract.driver:{};
  return {id:user.id,name:str(actual.driverName||party.name||profile.driver.name||user.name,160),email:str(user.email,254),
    phone:str(actual.driverPhone||user.phone,80),vehicle:str(actual.vehicle,160),plate:str(own(actual,'plate')?actual.plate:party.spz||profile.driver.spz,40),
    ico:str(party.ico||profile.driver.ico||user.businessIco,40),dic:str(party.dic||profile.driver.dic||user.businessDic,40),
    address:str(party.address||profile.driver.address,500),businessName:str(party.name||profile.driver.name||user.name,160)};
}
export function managerOrder(order,ownerId){
  const p=prime(order),m=pm(order),c=order.contractData||{},t=c.trip||order.trip||{},customer=c.customer||order.customer||{};
  const status=operationalStatus(order),accepted=(order.offers||[]).find(o=>o.status==='accepted'&&o.acceptedByUserId===order.userId);
  const driver=(status==='assigned'||status==='completed'||accepted||(status==='canceled'&&m.assignedDriver))?managerDriver(order.user,m.assignedDriver,c):null;
  const latestSync=order.managerSyncDeliveries?.[0],mail=order.assignmentConfirmations?.[0];
  return {id:order.id,orderNumber:order.orderNumber,bookingNumber:p.bookingNumber||order.orderNumber,leg:p.leg||'outbound',
    status,dispatchStatus:status,version:iso(order.updatedAt),createdAt:iso(order.createdAt),updatedAt:iso(order.updatedAt),
    pickupTime:str(t.time,40),from:address(t.from),to:address(t.to),flightNumber:str(c.flightNumber||order.flightNumber,40),
    customer:{name:str(customer.name,160),email:str(customer.email,254),phone:str(customer.phone,80)},comment:str(c.comment||p.note,2000),
    cars:Array.isArray(p.cars)?p.cars.map(x=>({type:str(x.type,80),count:Number(x.count)||1})):[],
    driver,finance:financeFor(order,ownerId),syncStatus:latestSync?.status||'not-sent',mailStatus:mail?.status||'not-sent',
    confirmedAt:accepted?.acceptedAt?iso(accepted.acceptedAt):null,completedAt:m.completedAt||null,
    canNotifyCustomer:status==='assigned'&&Boolean(m.assignedDriver?.driverName&&m.assignedDriver?.driverPhone&&m.assignedDriver?.vehicle),archived:order.archived===true,carrierVerification:m.carrierVerification||null,operator:m.operator||null};
}
export function summarizeOrders(orders){
  const all=new Map();
  for(const order of orders){
    const f=order.finance;
    if(f.test||['canceled','untracked'].includes(order.status)||!f.currency||f.grossMinor===null)continue;
    const r=all.get(f.currency)||{currency:f.currency,grossMinor:0,commissionMinor:0,driverNetMinor:0,completedGrossMinor:0,completedCommissionMinor:0,completedDriverNetMinor:0};
    r.grossMinor+=f.grossMinor;r.commissionMinor+=f.commissionMinor;r.driverNetMinor+=f.driverNetMinor;
    if(order.status==='completed'){
      r.completedGrossMinor+=f.grossMinor;
      // The owner's own transportation is not a payable commission to himself.
      r.completedCommissionMinor+=f.selfOperated?0:f.commissionMinor;
      r.completedDriverNetMinor+=f.selfOperated?f.grossMinor:f.driverNetMinor;
    }
    all.set(f.currency,r);
  }
  return [...all.values()].sort((a,b)=>a.currency.localeCompare(b.currency));
}
export const DRIVER_SELECT={id:true,name:true,email:true,phone:true,profile:true,businessIco:true,businessDic:true,deletedAt:true,role:true};
export const ORDER_MANAGER_INCLUDE={user:{select:DRIVER_SELECT},offers:{orderBy:{createdAt:'desc'},select:{id:true,status:true,targetType:true,targetUserId:true,acceptedByUserId:true,acceptedAt:true,createdAt:true}},assignmentConfirmations:{orderBy:{createdAt:'desc'},take:1,select:{status:true,sentAt:true}}};
export async function fetchManagerOrder(tx,id,ownerId){
  const o=await tx.order.findFirst({where:{id,...managerWhere(ownerId)},include:ORDER_MANAGER_INCLUDE});
  if(!ownerPrimeOrder(o,ownerId))return null;
  const receipt=await tx.primeTransferImport.findUnique({where:{id:'prime-transfer:'+prime(o).bookingId},select:{ownerUserId:true,orderIds:true}});
  return receipt?.ownerUserId===ownerId&&Array.isArray(receipt.orderIds)&&receipt.orderIds.includes(o.id)?o:null;
}
export async function dashboard(db,ownerId){
  const [records,archives,drivers,receipts]=await Promise.all([
    db.order.findMany({where:managerWhere(ownerId),include:ORDER_MANAGER_INCLUDE,orderBy:{createdAt:'desc'},take:1000}),
    db.archivedOrder.findMany({where:managerWhere(ownerId),include:{user:{select:DRIVER_SELECT}},orderBy:{createdAt:'desc'},take:1000}),
    db.user.findMany({where:{deletedAt:null,role:{in:['user','manager']}},select:DRIVER_SELECT,orderBy:{name:'asc'}}),
    db.primeTransferImport.findMany({where:{ownerUserId:ownerId},select:{orderIds:true}}),
  ]);
  const allowed=new Set(receipts.flatMap(r=>Array.isArray(r.orderIds)?r.orderIds:[]));
  const owned=[...records,...archives.map(o=>({...o,archived:true}))].filter(o=>allowed.has(o.id)&&ownerPrimeOrder(o,ownerId));
  const ids=owned.map(o=>o.id);
  const [logs,sync]=ids.length?await Promise.all([
    db.auditLog.findMany({where:{entityType:'order',entityId:{in:ids}},orderBy:{createdAt:'desc'},take:400,select:{id:true,entityId:true,action:true,createdAt:true,meta:true,before:true,after:true}}),
    db.primeManagerSyncDelivery.findMany({where:{orderId:{in:ids}},orderBy:{version:'desc'},select:{orderId:true,status:true,version:true}}),
  ]):[[],[]];
  const syncBy=new Map();for(const d of sync)if(!syncBy.has(d.orderId))syncBy.set(d.orderId,d);
  const orders=owned.map(o=>managerOrder({...o,managerSyncDeliveries:[syncBy.get(o.id)].filter(Boolean)},ownerId));
  const byId=new Map(orders.map(o=>[o.id,o]));
  const history=logs.map(l=>({id:l.id,orderId:l.entityId,orderNumber:byId.get(l.entityId)?.orderNumber||'',date:iso(l.createdAt),action:l.action,reason:str(l.meta?.reason,500),description:str(l.meta?.description,400),...(l.action.startsWith('prime.manager.')?{before:l.before,after:l.after}:{})}));
  // The directory is limited to drivers actually assigned to trusted Prime orders.
  // Eligibility for future offers is separate: an admin/owner can accept a Prime
  // order too, and the accepted assignment contains the actual vehicle details.
  const directoryById=new Map();
  const assigned=orders.filter(o=>o.driver?.id).sort((a,b)=>
    String(b.confirmedAt||b.createdAt||b.updatedAt).localeCompare(String(a.confirmedAt||a.createdAt||a.updatedAt)));
  for(const order of assigned)if(!directoryById.has(order.driver.id))directoryById.set(order.driver.id,order.driver);
  const directory=[...directoryById.values()].sort((a,b)=>a.name.localeCompare(b.name));
  return {orders,drivers:directory,eligibleDrivers:drivers.map(d=>({id:d.id,name:str(d.name,160),vehicle:'',plate:str(d.profile?.driver?.spz,40)})),summary:summarizeOrders(orders),history,hasMore:records.length===1000||archives.length===1000};
}
export function normalizeChanges(input,order){
  if(!plain(input))throw new Error('Invalid changes');
  const allowed=new Set(['from','to','pickupTime','flightNumber','comment','customerName','customerEmail','customerPhone','grossMinor','isTest','settlementStatus']);
  if(!Object.keys(input).length||Object.keys(input).some(k=>!allowed.has(k)))throw new Error('Unsupported changes');
  const output={};
  for(const key of ['from','to','customerName','customerEmail','customerPhone','flightNumber','comment','pickupTime']){
    if(!own(input,key))continue;
    const value=str(input[key],key==='comment'?2000:key==='customerEmail'?254:600);
    if(['from','to','customerName'].includes(key)&&!value)throw new Error('Required order details missing');
    if(key==='customerEmail'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw new Error('Invalid customer email');
    if(key==='customerPhone'&&!/^\+?[\d\s().-]{6,34}$/.test(value))throw new Error('Invalid customer phone');
    if(key==='pickupTime'){
      const normalized=value.replace(' ','T');
      const d=new Date(normalized+'Z');
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(normalized)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,16)!==normalized.slice(0,16))throw new Error('Invalid pickup time');
      pragueInstant(normalized);output[key]=normalized;continue;
    }
    output[key]=value;
  }
  if(own(input,'grossMinor')){
    if(!Number.isSafeInteger(input.grossMinor)||input.grossMinor<0||input.grossMinor>100_000_000||!parsePrice(prime(order).originalPrice||order.totalPrice))throw new Error('Invalid price');
    output.grossMinor=input.grossMinor;
  }
  if(own(input,'isTest')){
    if(typeof input.isTest!=='boolean')throw new Error('Invalid test flag');
    output.isTest=input.isTest;
  }
  if(own(input,'settlementStatus')){
    if(operationalStatus(order)!=='completed'||!['unbilled','invoiced','paid'].includes(input.settlementStatus))throw new Error('Only completed trips can be settled');
    output.settlementStatus=input.settlementStatus;
  }
  return output;
}
export function pragueInstant(local){
  const wanted=local.length===16?local+':00':local;
  const naive=new Date(wanted+'Z').getTime();
  const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',dateStyle:'short',timeStyle:'medium'});
  const matches=[-2,-1,0,1,2].map(h=>new Date(naive+h*3600000)).filter(d=>Number.isFinite(d.getTime())&&formatter.format(d).replace(' ','T')===wanted);
  if(matches.length!==1)throw new Error('Invalid or ambiguous Prague pickup time');
  return matches[0].toISOString();
}
async function stopPendingAssignmentMail(tx,id){
  await tx.assignmentConfirmationDelivery.updateMany({where:{orderId:id,status:'pending'},data:{status:'canceled',payload:{},leaseUntil:null,lastError:'superseded by current details'}});
  if(await tx.assignmentConfirmationDelivery.count({where:{orderId:id,status:'sending'}}))throw Object.assign(new Error('Confirmation is being sent; refresh and try again'),{statusCode:409});
}
export function buildManagerChange(order,changes){
  const c={...(order.contractData||{})},t={...(c.trip||{})},cu={...(c.customer||order.customer||{})},tr={...(order.trip||{})},meta={...(order.metadata||{})},p={...prime(order)},m={...pm(order)};
  for(const k of ['from','to'])if(own(changes,k)){t[k]={address:changes[k]};tr[k]=changes[k];delete t.distanceMeters;delete t.durationSeconds;delete t.routeMetricsEstimate;delete p.distanceMeters;delete p.durationSeconds;delete tr.distanceMeters;delete tr.durationSeconds;}
  if(own(changes,'pickupTime')){t.time=changes.pickupTime;tr.time=changes.pickupTime;p.pickupInstant=pragueInstant(changes.pickupTime);}
  for(const [key,field] of [['customerName','name'],['customerEmail','email'],['customerPhone','phone']])if(own(changes,key))cu[field]=changes[key];
  if(own(changes,'flightNumber'))c.flightNumber=changes.flightNumber;
  if(own(changes,'comment')){c.comment=changes.comment;p.note=changes.comment;}
  if(own(changes,'flightNumber')||own(changes,'pickupTime'))delete meta.flightStatus;
  let totalPrice=order.totalPrice;
  if(own(changes,'grossMinor')){
    const prior=parsePrice(p.originalPrice||totalPrice);
    p.originalPrice=money(changes.grossMinor,prior.currency);c.originalQuotedPrice=p.originalPrice;
    const billed=parsePrice(totalPrice);
    if(billed?.currency==='CZK'&&prior.currency==='USD'){
      const rate=Number(p.conversionRate);
      if(!Number.isFinite(rate)||rate<=0)throw new Error('Missing original conversion rate');
      totalPrice=money(Math.round(changes.grossMinor*rate),'CZK');
    }else totalPrice=p.originalPrice;
    c.totalPrice=totalPrice;
  }
  for(const k of ['isTest','settlementStatus'])if(own(changes,k))m[k]=changes[k];
  c.trip=t;c.customer=cu;meta.primeTransfer=p;meta.primeManagement=m;
  // Do not silently leave a previously generated contract inconsistent with edited details.
  const invalidates=Object.keys(changes).some(k=>!['isTest','settlementStatus'].includes(k));
  return {contractData:c,customer:{...(order.customer||{}),...cu},trip:tr,metadata:meta,totalPrice,
    ...(own(changes,'flightNumber')?{flightNumber:changes.flightNumber}:{}),...(invalidates?{pdf:{url:'',fileName:''}}:{})};
}
export async function lockPrimeOrder(tx,id){await tx.$queryRaw`SELECT id FROM "orders" WHERE id=${id} FOR UPDATE`;}
export async function enqueueManagerSync(tx,order,ownerId){
  const view=managerOrder(order,ownerId),p=prime(order),m={...pm(order)};
  if(!p.bookingId||!['outbound','return'].includes(p.leg)||view.finance.grossMinor===null)throw new Error('Unable to synchronize this booking');
  const version=(Number.isSafeInteger(m.syncRevision)?m.syncRevision:0)+1;
  const id=randomUUID(),updatedAt=iso(order.updatedAt);
  const payload={bookingId:p.bookingId,leg:p.leg,eventId:id,version,updatedAt,order:{
    status:view.status,from:view.from,to:view.to,pickupLocalTime:view.pickupTime.replace(' ','T'),flightNumber:view.flightNumber,
    customer:view.customer,comment:view.comment,priceMinor:view.finance.grossMinor,currency:view.finance.currency,
    driver:view.driver?{name:view.driver.name,phone:view.driver.phone,vehicle:view.driver.vehicle,plate:view.driver.plate}:null}};
  // Version and outbox are committed in the same transaction. No passenger data in logs.
  await tx.primeManagerSyncDelivery.create({data:{id,orderId:order.id,bookingId:p.bookingId,leg:p.leg,version,payload}});
  await tx.order.update({where:{id:order.id},data:{metadata:{...order.metadata,primeManagement:{...m,syncRevision:version}},updatedAt:order.updatedAt}});
  return version;
}
export async function editManagerOrder(tx,{id,ownerId,expectedVersion,changes,reason,customerContactConfirmed,notifyCustomer}){
  await lockPrimeOrder(tx,id);
  const order=await fetchManagerOrder(tx,id,ownerId);
  if(!order)throw Object.assign(new Error('Order not found'),{statusCode:404});
  if(expectedVersion!==iso(order.updatedAt))throw Object.assign(new Error('Order changed; refresh and try again'),{statusCode:409});
  const why=str(reason,500);
  if(!why)throw new Error('Reason is required');
  const normalized=normalizeChanges(changes,order);
  if(['completed','canceled'].includes(operationalStatus(order))&&Object.keys(normalized).some(k=>!['settlementStatus','isTest'].includes(k)))throw Object.assign(new Error('Completed or canceled order cannot be edited'),{statusCode:409});
  if(pm(order).settlementStatus==='paid'&&(own(normalized,'isTest')||own(normalized,'settlementStatus')))throw Object.assign(new Error('Paid settlement cannot be altered'),{statusCode:409});
  const operational=Object.keys(normalized).some(k=>!['isTest','settlementStatus'].includes(k));
  if(own(normalized,'settlementStatus')&&(financeFor(order,ownerId).selfOperated||financeFor(order,ownerId).test||normalized.isTest===true))throw Object.assign(new Error('No external commission to settle'),{statusCode:422});
  if(operational&&operationalStatus(order)==='untracked')throw Object.assign(new Error('Publish this legacy order before editing'),{statusCode:409});
  const contactRequired=operational&&operationalStatus(order)==='assigned';
  const accepted=(order.offers||[]).find(o=>o.status==='accepted'&&o.acceptedByUserId===order.userId);
  const assignment=pm(order).assignedDriver;
  if(contactRequired&&customerContactConfirmed!==true&&!(notifyCustomer===true&&accepted&&assignment?.driverName&&assignment?.driverPhone&&assignment?.vehicle))throw Object.assign(new Error('Confirm the customer was informed or choose to send updated confirmation'),{statusCode:422});
  if(contactRequired)await stopPendingAssignmentMail(tx,id);
  const data=buildManagerChange(order,normalized);
  const updated=await tx.order.update({where:{id},data:{...data,updatedAt:new Date()},include:ORDER_MANAGER_INCLUDE});
  const oldView=managerOrder(order,ownerId),newView=managerOrder(updated,ownerId);
  const values=(v)=>Object.fromEntries(Object.keys(normalized).map(k=>[k,k==='grossMinor'?v.finance.grossMinor:k==='isTest'?v.finance.test:k==='settlementStatus'?v.finance.settlementStatus:k==='customerName'?v.customer.name:k==='customerPhone'?v.customer.phone:k==='customerEmail'?v.customer.email:v[k]]));
  await createAuditLog(tx,{action:'prime.manager.edited',actorUserId:ownerId,targetUserId:updated.userId,entityType:'order',entityId:id,
    before:values(oldView),after:values(newView),meta:{reason:why,description:Object.keys(normalized).join(', ')}});
  if(operational){
    const revision=await enqueueManagerSync(tx,updated,ownerId);
    if(contactRequired&&notifyCustomer===true&&accepted&&assignment?.driverName&&assignment?.driverPhone&&assignment?.vehicle){
      // Never send an outdated original confirmation followed by the update.
      await tx.assignmentConfirmationDelivery.updateMany({where:{orderId:id,status:'pending'},data:{status:'canceled',payload:{},leaseUntil:null,lastError:'superseded by current details'}});
      await enqueueManagerCorrection(tx,updated,accepted.id,updated.userId,assignment,revision);
    }
  }
  return managerOrder({...updated,managerSyncDeliveries:operational?[{status:'pending'}]:[]},ownerId);
}

export async function managerAction(tx,{id,ownerId,expectedVersion,action,reason,driverId,customerContactConfirmed}){
  await lockPrimeOrder(tx,id);
  const order=await fetchManagerOrder(tx,id,ownerId);
  if(!order)throw Object.assign(new Error('Order not found'),{statusCode:404});
  if(expectedVersion!==iso(order.updatedAt))throw Object.assign(new Error('Order changed; refresh and try again'),{statusCode:409});
  const why=str(reason,500),status=operationalStatus(order);
  if(!why)throw Object.assign(new Error('Reason is required'),{statusCode:422});
  if(!['complete','cancel','reopen','offer'].includes(action))throw Object.assign(new Error('Unsupported action'),{statusCode:422});
  if(status==='untracked'&&!['reopen','offer'].includes(action))throw Object.assign(new Error('Legacy order must be published first'),{statusCode:409});
  if(status==='completed'||pm(order).settlementStatus==='paid')throw Object.assign(new Error('Completed or paid order is locked'),{statusCode:409});
  if(action==='complete'&&status!=='assigned')throw Object.assign(new Error('Only assigned trips may be completed'),{statusCode:409});
  if(action==='cancel'&&status==='canceled')throw Object.assign(new Error('Order is already canceled'),{statusCode:409});
  if(['cancel','reopen','offer'].includes(action)&&status==='assigned'&&customerContactConfirmed!==true)throw Object.assign(new Error('Confirm the previously assigned driver and customer were informed'),{statusCode:422});
  let target=null;
  if(action==='offer'){
    target=await tx.user.findUnique({where:{id:str(driverId,100)},select:DRIVER_SELECT});
    if(!target||target.deletedAt||(!['user','manager'].includes(target.role)&&target.id!==ownerId))throw Object.assign(new Error('Driver unavailable'),{statusCode:422});
  }
  const now=new Date(),manager={...pm(order)},metadata={...order.metadata};
  let data={},newOffer=null;
  if(action==='complete'){
    const pickup=new Date((managerOrder(order,ownerId).pickupTime||'').replace(' ','T')+'Z');
    // Do not allow marking a future Prague-local trip as completed.
    const prague=new Date(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',dateStyle:'short',timeStyle:'medium'}).format(now).replace(' ','T')+'Z');
    if(!Number.isFinite(pickup.getTime())||!Number.isFinite(prague.getTime())||pickup>prague)throw Object.assign(new Error('A future trip cannot be completed'),{statusCode:422});
    manager.status='completed';manager.completedAt=now.toISOString();
  } else {
    await stopPendingAssignmentMail(tx,id);
    await tx.orderOfferTarget.updateMany({where:{offer:{orderId:id,status:{in:['open','accepted']}},status:{in:['pending','accepted']}},data:{status:'canceled',respondedAt:now}});
    await tx.orderOffer.updateMany({where:{orderId:id,status:{in:['open','accepted']}},data:{status:'canceled',updatedAt:now}});
    await tx.assignmentConfirmationDelivery.updateMany({where:{orderId:id,status:'pending'},data:{status:'canceled',payload:{},leaseUntil:null,lastError:'assignment no longer current'}});
    if(action==='cancel'){manager.status='canceled';data={status:'canceled',pdf:{url:'',fileName:''}};}
    else {
      manager.status='available';delete manager.assignedDriver;delete manager.completedAt;delete manager.settlementStatus;
      const c={...order.contractData};delete c.driver;
      data={userId:ownerId,status:'created',contractData:c,pdf:{url:'',fileName:''}};
      newOffer=await tx.orderOffer.create({data:{id:randomUUID(),orderId:id,fromUserId:ownerId,createdByUserId:ownerId,targetType:'prime-marketplace',targetUserId:target?.id||null,status:'open',createdAt:now,updatedAt:now}});
    }
  }
  const next=await tx.order.update({where:{id},data:{...data,metadata:{...metadata,primeManagement:manager},updatedAt:now},include:ORDER_MANAGER_INCLUDE});
  await createAuditLog(tx,{action:'prime.manager.'+action,actorUserId:ownerId,targetUserId:target?.id||next.userId,entityType:'order',entityId:id,before:{status,driverId:order.userId},after:{status:operationalStatus(next),driverId:next.userId,targetUserId:target?.id||null},meta:{reason:why,description:action}});
  await enqueueManagerSync(tx,next,ownerId);
  return {order:managerOrder({...next,managerSyncDeliveries:[{status:'pending'}]},ownerId),newOffer,bookingId:prime(next).bookingId};
}
