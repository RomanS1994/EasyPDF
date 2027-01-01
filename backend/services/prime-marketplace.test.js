import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import {publishPrimeMarketplace,marketplaceVisible,publicMarketplaceOrder,PRIME_PRIORITY_MS,PRIME_MARKETPLACE,marketplaceManagerFilter} from './prime-marketplace.js';
import {acceptOrderOffer,countAvailableOrderOffers,listAvailableOrderOffers,skipOrderOffer} from './order-dispatch.js';
import {normalizePrimeBooking,importPrimeBooking} from './prime-transfer-import.js';
import {enqueuePrimePush,drainPushQueue,registerDevice,normalizeSubscription} from './push.js';

const sample={id:'111111111111111111111111',orderNumber:'TEST-MARKET',customer:{name:'PRIVATE CUSTOMER',email:'private@example.invalid',phone:'123456789'},currency:'EUR',totalOrderPrice:90,totalTripPrice:45,trip:{from:'Street 123, 123 45 City, Czechia',to:'Hotel 345, 234 56 City B, Czechia',time:'2027-01-03T10:00:00Z',distance:{value:20400,text:'20 km'},duration:{value:2100,text:'35 min'}},flightNumber:'LH1690',extras:{passengers:3,childSeats:{infant:1,booster:2}},note:'PRIVATE NOTE'};
test('60-second server gate: only originator immediately, all drivers at boundary',()=>{
  const createdAt=new Date('2027-01-01T10:00:00Z');
  const offer={targetType:PRIME_MARKETPLACE,status:'open',fromUserId:'owner',createdAt};
  const owner={id:'owner',role:'admin'},driver={id:'driver',role:'user'};
  assert.equal(marketplaceVisible(offer,owner,createdAt),true);
  assert.equal(marketplaceVisible(offer,driver,new Date(createdAt.getTime()+PRIME_PRIORITY_MS-1)),false);
  assert.equal(marketplaceVisible(offer,driver,new Date(createdAt.getTime()+PRIME_PRIORITY_MS)),true);
  assert.equal(marketplaceVisible(offer,{id:'admin',role:'admin'},new Date(createdAt.getTime()+PRIME_PRIORITY_MS)),false);
  assert.equal(marketplaceVisible({...offer,status:'accepted'},driver,new Date(createdAt.getTime()+PRIME_PRIORITY_MS)),false);
});
test('unclaimed marketplace preview excludes contact, driver notes, exact street address and PDF',()=>{
  const order={id:'1',orderNumber:'TEST',contractData:{customer:sample.customer,trip:{from:{address:sample.trip.from},to:{address:sample.trip.to},time:'2027-01-03T10:00',childSeats:{infant:1,booster:2,child:0}},comment:sample.note,passengers:3},pdf:{url:'private.pdf'},metadata:{primeTransfer:{cars:[{type:'minivan',count:1}]}}};
  const preview=publicMarketplaceOrder(order),json=JSON.stringify(preview);
  for(const s of ['PRIVATE CUSTOMER','private@example.invalid','123456789','PRIVATE NOTE','private.pdf','Street 123','Hotel 345']) assert.ok(!json.includes(s),s);
  assert.equal(preview.contractData.trip.childSeats.booster,2);
  assert.equal(preview.contractData.passengers,3);
  assert.equal(preview.vehicleTypes[0].type,'minivan');
  const operational=publicMarketplaceOrder({...order,contractData:{...order.contractData,flightNumber:'LH1690',trip:{...order.contractData.trip,distanceMeters:20400,durationSeconds:2100,routeMetricsEstimate:true}}});
  assert.equal(operational.contractData.flightNumber,'LH 1690');
  assert.equal(operational.contractData.trip.distanceMeters,20400);
  assert.equal(operational.contractData.trip.durationSeconds,2100);
  assert.equal(operational.contractData.trip.routeMetricsEstimate,true);
  const unsafe=publicMarketplaceOrder({...order,contractData:{...order.contractData,flightNumber:'Private: contact 123456789',trip:{...order.contractData.trip,distanceMeters:'private@example.invalid'}}});
  assert.equal(unsafe.contractData.flightNumber,undefined);
  assert.equal(unsafe.contractData.trip.distanceMeters,undefined);
  assert.ok(!JSON.stringify(unsafe).includes('private@example.invalid'));
});
const local=process.env.DOCTRA_PUSH_LOCAL_TEST_URL;
test('real PostgreSQL marketplace: delayed visibility/push, no premature claim, one winner, no stale broadcast, no return to own orders',{skip:!local},async()=>{
  assert.equal(local,'postgresql://postgres@127.0.0.1:55436/postgres');
  const {PrismaClient}=await import('@prisma/client');
  const db=new PrismaClient({datasourceUrl:local});
  const ec=createECDH('prime256v1');ec.generateKeys();
  const subscription=id=>normalizeSubscription({subscription:{endpoint:'https://web.push.apple.com/test/market-'+id,keys:{p256dh:ec.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}}});
  const users={};
  try{
    for(const [id,role] of [['market-owner','admin'],['market-a','user'],['market-b','manager'],['market-admin','admin'],['market-optout','user']]){
      users[id]=await db.user.create({data:{id,role,name:id,email:id+'@example.invalid',passwordHash:'not-real',profile:{}}});
      await db.session.create({data:{id:id+'-session',userId:id,tokenHash:id,expiresAt:new Date(Date.now()+3600000)}});
      const deviceId=await registerDevice(db,id+'-session',subscription(id));
      if(id==='market-optout')await db.pushDevice.update({where:{id:deviceId},data:{orderNotifications:false}});
    }
    const owner=users['market-owner'],a=users['market-a'],b=users['market-b'];
    async function publish(id){
      const booking=normalizePrimeBooking({...sample,id});
      const t0=new Date();
      return db.$transaction(async tx=>{
        const out=await importPrimeBooking(tx,booking,owner);
        if(!out.duplicate){await publishPrimeMarketplace(tx,owner.id,out.orderIds,t0);await enqueuePrimePush(tx,owner.id,booking.id,t0);}
        return {...out,bookingId:booking.id,t0};
      });
    }
    const first=await publish(sample.id);
    const replay=await publish(sample.id);assert.equal(replay.duplicate,true);
    const {t0}=first;
    const before=new Date(t0.getTime()+PRIME_PRIORITY_MS-1),after=new Date(t0.getTime()+PRIME_PRIORITY_MS);
    const initial=await listAvailableOrderOffers(db,owner,{now:t0});
    assert.equal(await countAvailableOrderOffers(db,owner,{now:t0}),1);
    assert.equal(await countAvailableOrderOffers(db,a,{now:before}),0);
    assert.equal(await countAvailableOrderOffers(db,a,{now:after}),1);
    assert.equal(await countAvailableOrderOffers(db,b,{now:after}),1);
    assert.equal(await countAvailableOrderOffers(db,users['market-admin'],{now:after}),0);
    assert.equal(initial.length,1);const offer=initial[0];assert.equal(offer.order.contractData.trip.distanceMeters,20400);assert.equal(offer.order.contractData.trip.durationSeconds,2100);
    assert.equal(await db.order.count({where:{userId:owner.id,offers:{none:{status:'open'}}}}),0);
    assert.equal((await listAvailableOrderOffers(db,a,{now:before})).length,0);
    assert.equal((await listAvailableOrderOffers(db,a,{now:after})).length,1);
    assert.equal((await listAvailableOrderOffers(db,b,{now:after})).length,1);
    assert.equal((await listAvailableOrderOffers(db,users['market-admin'],{now:after})).length,0);
    assert.equal((await db.order.findMany({where:marketplaceManagerFilter(b.id)})).some(o=>o.id===offer.orderId),false);
    await assert.rejects(db.$transaction(tx=>acceptOrderOffer(tx,{actor:a,orderId:offer.orderId,offerId:offer.id,now:before})),/not available/);
    const delivered=[];
    const send=async(device,payload)=>{delivered.push([device.session.userId,JSON.parse(payload).url]);};
    await drainPushQueue(db,{send,now:new Date(t0.getTime()+1000)});
    assert.deepEqual(delivered,[['market-owner','/available-orders']]);
    // Originator takes the first offer before the release. All later pushes are suppressed.
    await db.$transaction(tx=>acceptOrderOffer(tx,{actor:owner,orderId:offer.orderId,offerId:offer.id,now:new Date(t0.getTime()+20000)}));
    await drainPushQueue(db,{send,now:after});
    assert.equal(delivered.length,1);
    assert.equal((await listAvailableOrderOffers(db,a,{now:after})).length,0);
    assert.equal(await db.order.count({where:{id:offer.orderId,userId:owner.id,offers:{none:{status:'open'}}}}),1);
    // Second offer: it survives the priority period, all opted-in drivers receive it at release.
    const second=await publish('222222222222222222222222'),secondAfter=new Date(second.t0.getTime()+PRIME_PRIORITY_MS);
    await drainPushQueue(db,{send,now:new Date(second.t0.getTime()+1000)});
    // Jobs queued by an older 30-second release must be rescheduled, not dropped.
    await db.pushDelivery.updateMany({where:{bookingId:second.bookingId,sentAt:null,failedAt:null},data:{nextAttempt:new Date(second.t0.getTime()+30000)}});
    await drainPushQueue(db,{send,now:new Date(second.t0.getTime()+30000)});
    assert.equal(delivered.length,2);
    assert.equal(await db.pushDelivery.count({where:{bookingId:second.bookingId,sentAt:null,failedAt:null,nextAttempt:secondAfter}}),2);
    await drainPushQueue(db,{send,now:secondAfter});
    assert.deepEqual(delivered.slice(1).map(x=>x[0]).sort(),['market-a','market-b','market-owner']);
    const [available]=await listAvailableOrderOffers(db,a,{now:secondAfter});
    assert.equal(available.order.customer.name,'Prime-Transfer');
    assert.equal(available.order.contractData.trip.distanceMeters,20400);assert.equal(available.order.contractData.trip.durationSeconds,2100);assert.equal(available.order.contractData.flightNumber,'LH 1690');
    assert.ok(!JSON.stringify(available).includes('private@example.invalid'));
    const races=await Promise.allSettled([a,b].map(actor=>db.$transaction(tx=>acceptOrderOffer(tx,{actor,orderId:available.orderId,offerId:available.id,now:secondAfter}))));
    assert.equal(races.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(races.filter(x=>x.status==='rejected').length,1);
    const claimed=await db.order.findUnique({where:{id:available.orderId}});
    assert.ok([a.id,b.id].includes(claimed.userId));
    assert.equal((await listAvailableOrderOffers(db,a,{now:secondAfter})).length,0);
    assert.equal(await countAvailableOrderOffers(db,a,{now:secondAfter}),0);
    assert.equal(await countAvailableOrderOffers(db,b,{now:secondAfter}),0);
    assert.equal((await listAvailableOrderOffers(db,b,{now:secondAfter})).length,0);
    // Third: all currently visible drivers may skip; it remains open and does not become an owner order.
    const third=await publish('333333333333333333333333'),thirdAfter=new Date(third.t0.getTime()+PRIME_PRIORITY_MS);
    const [thirdOffer]=await listAvailableOrderOffers(db,owner,{now:third.t0});
    for(const actor of [owner,a,b,users['market-optout']]) await db.$transaction(tx=>skipOrderOffer(tx,{actor,orderId:thirdOffer.orderId,offerId:thirdOffer.id,now:thirdAfter}));
    assert.equal((await db.orderOffer.findUnique({where:{id:thirdOffer.id}})).status,'open');
    assert.equal(await db.order.count({where:{id:thirdOffer.orderId,userId:owner.id,offers:{none:{status:'open'}}}}),0);
    const newcomer=await db.user.create({data:{id:'market-new',role:'user',name:'New',email:'market-new@example.invalid',passwordHash:'not-real',profile:{}}});
    assert.equal((await listAvailableOrderOffers(db,newcomer,{now:thirdAfter})).length,1);
    assert.equal(await countAvailableOrderOffers(db,newcomer,{now:thirdAfter}),1);
    assert.equal(await countAvailableOrderOffers(db,a,{now:thirdAfter}),0);
    assert.equal(await countAvailableOrderOffers(db,owner,{now:thirdAfter}),0);
    // Deleting an offer/order before its public phase must never enqueue phantom pushes.
    const deleted=await publish('444444444444444444444444');
    await db.order.delete({where:{id:deleted.orderIds[0]}});
    let phantom=0;
    await drainPushQueue(db,{send:async()=>{phantom++},now:new Date(deleted.t0.getTime()+PRIME_PRIORITY_MS)});
    assert.equal(phantom,0);
    // Normal shared offers and their expiry must agree with the list, too.
    const now=new Date();
    const manual=await db.orderOffer.create({data:{id:'manual-count',orderId:claimed.id,fromUserId:owner.id,targetType:'driver',status:'open',expiresAt:new Date(now.getTime()+60000),targets:{create:{id:'manual-count-target',userId:a.id,status:'pending'}}}});
    assert.equal(await countAvailableOrderOffers(db,a,{now}),1);
    assert.equal(await countAvailableOrderOffers(db,b,{now}),0);
    assert.equal((await listAvailableOrderOffers(db,a,{now})).length,1);
    assert.equal(await countAvailableOrderOffers(db,a,{now:new Date(now.getTime()+60000)}),0);
    // Count must not mutate expired rows; the full order workflow handles expiry.
    assert.equal((await db.orderOffer.findUnique({where:{id:manual.id}})).status,'open');
    await db.orderOfferTarget.update({where:{id:'manual-count-target'},data:{status:'skipped'}});
    assert.equal(await countAvailableOrderOffers(db,a,{now}),0);
  }finally{await db.$disconnect();}
});
