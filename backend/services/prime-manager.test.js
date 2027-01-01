import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {allowedPrimeManager,dashboard,editManagerOrder,enqueueManagerSync,fetchManagerOrder,financeFor,managerAction,managerDriver,parsePrice,pragueInstant,summarizeOrders} from './prime-manager.js';
import {normalizePrimeBooking,importPrimeBooking} from './prime-transfer-import.js';
import {publishPrimeMarketplace,PRIME_PRIORITY_MS,marketplaceVisible} from './prime-marketplace.js';
import {acceptOrderOffer,listAvailableOrderOffers} from './order-dispatch.js';
import {drainAssignmentConfirmations} from './assignment-confirmation.js';
import {drainPrimeManagerSync} from './prime-manager-sync.js';

test('Prime manager owner-only access, Prague local time and cent accounting',()=>{
  assert.equal(allowedPrimeManager({id:'owner',role:'admin'},'owner'),true);
  assert.equal(allowedPrimeManager({id:'other',role:'admin'},'owner'),false);
  assert.equal(allowedPrimeManager({id:'owner',deletedAt:new Date()},'owner'),false);
  assert.equal(allowedPrimeManager({id:'owner'},''),false);
  assert.deepEqual(parsePrice('53,21 EUR'),{grossMinor:5321,currency:'EUR'});
  assert.equal(parsePrice('5 GBP'),null);
  assert.equal(pragueInstant('2027-01-03T11:00'),'2027-01-03T10:00:00.000Z');
  assert.equal(pragueInstant('2027-07-03T11:00'),'2027-07-03T09:00:00.000Z');
  assert.throws(()=>pragueInstant('2027-03-28T02:30'),/ambiguous|Invalid/);
  const a={userId:'driver',totalPrice:'53.21 EUR',source:'prime-transfer',metadata:{primeTransfer:{},primeManagement:{status:'completed',settlementStatus:'paid'}},contractData:{customer:{name:'Fixture Passenger'}}};
  assert.deepEqual(financeFor(a,'owner'),{currency:'EUR',grossMinor:5321,commissionMinor:532,driverNetMinor:4789,settlementStatus:'paid',test:false,selfOperated:false});
  const summary=summarizeOrders([{status:'completed',finance:financeFor(a,'owner')},{status:'completed',finance:financeFor({...a,userId:'owner'},'owner')}]);
  assert.deepEqual(summary,[{currency:'EUR',grossMinor:10642,commissionMinor:1064,driverNetMinor:9578,completedGrossMinor:10642,completedCommissionMinor:532,completedDriverNetMinor:10110}]);
});
test('Actual confirmation identity overrides account defaults, including optional blank plate',()=>{
  const user={id:'driver',name:'Account Name',phone:'+420111111111',email:'account@example.invalid',profile:{driver:{name:'Business Name',spz:'OLD-PLATE'}}};
  const snapshot={driverName:'Actual Driver',driverPhone:'+420222222222',vehicle:'Actual Van',plate:''};
  const driver=managerDriver(user,snapshot,{driver:{name:'Business Name',spz:'OLD-PLATE'}});
  assert.equal(driver.name,'Actual Driver');assert.equal(driver.phone,'+420222222222');assert.equal(driver.vehicle,'Actual Van');
  assert.equal(driver.plate,'','an explicitly absent actual plate must not be substituted by an old profile plate');
});

test('driver directory includes owner accepting Prime jobs independently of offer eligibility',async()=>{
  const ownerId='owner';
  const owner={id:ownerId,name:'Owner Account',role:'admin',email:'owner@example.invalid',profile:{driver:{ico:'12345678'}}};
  const other={id:'driver',name:'Eligible Driver',role:'user',profile:{}};
  const makeOrder=(id,user,createdAt,driverName,vehicle,plate,status='accepted')=>({
    id,source:'prime-transfer',createdByUserId:ownerId,userId:user.id,user,orderNumber:id,
    createdAt:new Date(createdAt),updatedAt:new Date(createdAt),totalPrice:'100 EUR',
    metadata:{primeTransfer:{bookingId:id},primeManagement:{assignedDriver:status==='accepted'?{driverName,vehicle,plate}:undefined,isTest:true}},
    contractData:{customer:{name:'Test'}},
    offers:[{status,acceptedByUserId:user.id,acceptedAt:new Date(createdAt)}]
  });
  const orders=[
    makeOrder('older',owner,'2027-01-01T10:00:00Z','Old owner','Old vehicle','OLD'),
    makeOrder('newer',owner,'2027-01-01T12:00:00Z','Actual Owner','Minivan','NEW'),
    makeOrder('available',other,'2027-01-01T13:00:00Z','Unassigned','Van','OTHER','open'),
    makeOrder('untrusted',other,'2027-01-01T14:00:00Z','Untrusted','Van','FORGED')
  ];
  const db={order:{findMany:async()=>orders},archivedOrder:{findMany:async()=>[]},user:{findMany:async()=>[other]},
    primeTransferImport:{findMany:async()=>[{orderIds:['older','newer','available']}]},
    auditLog:{findMany:async()=>[]},primeManagerSyncDelivery:{findMany:async()=>[]}};
  const result=await dashboard(db,ownerId);
  assert.deepEqual(result.drivers.map(d=>[d.id,d.name,d.vehicle,d.plate]),[[ownerId,'Actual Owner','Minivan','NEW']]);
  assert.deepEqual(result.eligibleDrivers.map(d=>d.id),[other.id]);
  assert.deepEqual(result.summary,[],'test trips must remain excluded from financial totals');
});

const local=process.env.DOCTRA_MANAGER_LOCAL_TEST_URL;
test('real PostgreSQL Prime manager workflow: scope, acceptance, targeted reoffer, revision, correction, sync, completion and paid settlement',{skip:!local},async()=>{
  // The opt-in guard explicitly rejects arbitrary and production databases.
  assert.equal(local,'postgresql://postgres@127.0.0.1:55438/postgres');
  const {PrismaClient}=await import('@prisma/client');
  const db=new PrismaClient({datasourceUrl:local});
  const oldSync=process.env.PRIME_MANAGER_SYNC_ENABLED;
  process.env.PRIME_MANAGER_SYNC_ENABLED='true';
  const suffix=randomBytes(4).toString('hex');
  const makeUser=(key,role,plate='')=>db.user.create({data:{id:'manager-fixture-'+key+'-'+suffix,role,name:'Fixture '+key,email:key+'-'+suffix+'@example.invalid',passwordHash:'never-real',profile:{driver:{name:'Business '+key,spz:plate}}}});
  const makeBooking=()=>normalizePrimeBooking({id:randomBytes(12).toString('hex'),orderNumber:'FIXTURE-'+randomBytes(4).toString('hex'),confirmationMode:'on-acceptance',language:'uk',customer:{name:'Fixture Passenger',email:'passenger@example.invalid',phone:'+420000000000'},currency:'EUR',totalOrderPrice:45,totalTripPrice:45,trip:{from:'Airport Fixture',to:'Hotel Fixture',time:'2026-12-30T10:00:00.000Z',localTime:'2026-12-30T11:00',distance:{value:25000,text:'25 km'},duration:{value:1800,text:'30 min'}},flightNumber:'LH1690',extras:{passengers:3,childSeats:{child:1}},cars:[{type:'minivan',count:1}],note:'Fixture operational note'});
  const sleep=()=>new Promise(resolve=>setTimeout(resolve,5));
  try{
    const owner=await makeUser('owner','admin'),other=await makeUser('other','admin'),a=await makeUser('alpha','user','ALPHA-OLD'),b=await makeUser('bravo','manager','BRAVO-OLD'),c=await makeUser('charlie','user','CHARLIE-OLD');
    const publish=async (booking,origin)=>db.$transaction(async tx=>{
      const imported=await importPrimeBooking(tx,booking,origin);
      const createdAt=new Date(Date.now()-PRIME_PRIORITY_MS-1000);
      await publishPrimeMarketplace(tx,origin.id,imported.orderIds,createdAt);
      for(const id of imported.orderIds){const order=await fetchManagerOrder(tx,id,origin.id);await enqueueManagerSync(tx,order,origin.id);}
      return imported.orderIds[0];
    });
    const booking=makeBooking(),id=await publish(booking,owner),otherId=await publish(makeBooking(),other);
    // A forged look-alike order without receipt is not a trusted manager record.
    const real=await db.order.findUnique({where:{id}});
    const fakeId='fixture-forged-'+suffix;
    await db.order.create({data:{...real,id:fakeId,orderNumber:'FORGED-'+suffix,metadata:{...real.metadata,primeTransfer:{...real.metadata.primeTransfer,bookingId:randomBytes(12).toString('hex')}}}});
    const get=async()=>{const d=await dashboard(db,owner.id);return d.orders.find(o=>o.id===id);};
    let ownerDash=await dashboard(db,owner.id),otherDash=await dashboard(db,other.id);
    assert.deepEqual(ownerDash.orders.map(o=>o.id),[id]);
    assert.deepEqual(otherDash.orders.map(o=>o.id),[otherId]);
    assert.equal(await fetchManagerOrder(db,otherId,owner.id),null);
    assert.equal(await fetchManagerOrder(db,fakeId,owner.id),null);
    assert.equal(ownerDash.drivers.length,0);
    assert.ok(ownerDash.eligibleDrivers.some(d=>d.id===a.id));
    let before=ownerDash.orders[0];assert.equal(before.status,'available');assert.equal(before.driver,null);assert.equal(before.finance.grossMinor,4500);
    const firstOffer=await db.orderOffer.findFirst({where:{orderId:id,status:'open'}});
    await sleep();
    await db.$transaction(tx=>acceptOrderOffer(tx,{actor:a,orderId:id,offerId:firstOffer.id,assignment:{name:'Actual Alpha',phone:'+420111222333',vehicle:'Alpha Actual Van',plate:'ALPHA-ACTUAL'}}));
    let assigned=await get();
    assert.equal(assigned.status,'assigned');assert.equal(assigned.driver.id,a.id);assert.equal(assigned.driver.name,'Actual Alpha');assert.equal(assigned.driver.phone,'+420111222333');assert.equal(assigned.driver.vehicle,'Alpha Actual Van');assert.equal(assigned.driver.plate,'ALPHA-ACTUAL');
    assert.equal(assigned.canNotifyCustomer,true);
    const firstMail=await db.assignmentConfirmationDelivery.findFirst({where:{orderId:id,offerId:firstOffer.id}});
    assert.equal(firstMail.status,'pending');assert.equal(firstMail.payload.vehicle,'Alpha Actual Van');
    const action=(args)=>db.$transaction(tx=>managerAction(tx,{id,ownerId:owner.id,reason:'Fixture dispatch revision',...args}));
    const edit=(args)=>db.$transaction(tx=>editManagerOrder(tx,{id,ownerId:owner.id,reason:'Fixture operational correction',...args}));
    await assert.rejects(action({action:'offer',driverId:b.id,expectedVersion:before.version,customerContactConfirmed:true}),e=>e.statusCode===409);
    await assert.rejects(action({action:'offer',driverId:b.id,expectedVersion:assigned.version}),e=>e.statusCode===422);
    await assert.rejects(edit({expectedVersion:assigned.version,changes:{settlementStatus:'paid'}}),/completed trips/);
    await sleep();
    const reoffered=await action({action:'offer',driverId:b.id,expectedVersion:assigned.version,customerContactConfirmed:true});
    assert.equal(reoffered.order.status,'available');assert.equal(reoffered.order.driver,null);
    assert.equal(reoffered.newOffer.targetUserId,b.id);
    assert.equal((await db.orderOffer.findUnique({where:{id:firstOffer.id}})).status,'canceled');
    assert.equal((await db.assignmentConfirmationDelivery.findUnique({where:{id:firstMail.id}})).status,'canceled');
    assert.equal(marketplaceVisible(reoffered.newOffer,b,new Date()),true);
    assert.equal(marketplaceVisible(reoffered.newOffer,a,new Date()),false);
    assert.equal(marketplaceVisible(reoffered.newOffer,owner,new Date()),false);
    const bOffers=await listAvailableOrderOffers(db,b,{now:new Date()});
    const cOffers=await listAvailableOrderOffers(db,c,{now:new Date()});
    assert.ok(bOffers.some(o=>o.orderId===id));
    assert.ok(!cOffers.some(o=>o.orderId===id));
    await assert.rejects(db.$transaction(tx=>acceptOrderOffer(tx,{actor:c,orderId:id,offerId:reoffered.newOffer.id,assignment:{name:'Actual Charlie',phone:'+420333444555',vehicle:'Van C',plate:'C'}})),/not available/);
    await sleep();
    await db.$transaction(tx=>acceptOrderOffer(tx,{actor:b,orderId:id,offerId:reoffered.newOffer.id,assignment:{name:'Actual Bravo',phone:'+420444555666',vehicle:'Bravo Actual Van',plate:'BRAVO-ACTUAL'}}));
    assigned=await get();
    assert.equal(assigned.driver.id,b.id);assert.equal(assigned.driver.vehicle,'Bravo Actual Van');
    assert.equal(await db.assignmentConfirmationDelivery.count({where:{orderId:id,status:'pending'}}),1);
    const changes={from:'Corrected Airport',to:'Corrected Hotel',pickupTime:'2026-12-30T12:30',flightNumber:'OK123',comment:'Corrected note',customerName:'Fixture Updated Passenger',customerEmail:'updated@example.invalid',customerPhone:'+420000111222',grossMinor:5321};
    await assert.rejects(edit({expectedVersion:assigned.version,changes}),e=>e.statusCode===422);
    await sleep();
    let corrected=await edit({expectedVersion:assigned.version,changes,notifyCustomer:true});
    assert.equal(corrected.from,changes.from);assert.equal(corrected.to,changes.to);assert.equal(corrected.pickupTime,changes.pickupTime);
    assert.equal(corrected.customer.email,changes.customerEmail);assert.equal(corrected.finance.grossMinor,5321);
    assert.equal(corrected.finance.commissionMinor,532);assert.equal(corrected.finance.driverNetMinor,4789);
    assert.equal(corrected.driver.name,'Actual Bravo');
    await assert.rejects(edit({expectedVersion:assigned.version,changes:{comment:'stale'},notifyCustomer:true}),e=>e.statusCode===409);
    const allMail=await db.assignmentConfirmationDelivery.findMany({where:{orderId:id},orderBy:{createdAt:'asc'}});
    assert.equal(allMail.filter(x=>x.status==='pending').length,1);const correction=allMail.find(x=>x.status==='pending');
    assert.equal(correction.kind,'update');assert.equal(correction.payload.customer_email,changes.customerEmail);assert.equal(correction.payload.from,changes.from);
    assert.equal(correction.payload.driver_name,'Actual Bravo');assert.equal(correction.payload.plate,'BRAVO-ACTUAL');
    assert.ok(allMail.filter(x=>x.kind==='assignment').every(x=>x.status==='canceled'&&Object.keys(x.payload).length===0));
    const sent=[];await drainAssignmentConfirmations(db,{send:async payload=>sent.push(payload),now:new Date(Date.now()+1000)});
    assert.equal(sent.length,1);assert.equal(sent[0].driver_name,'Actual Bravo');
    assert.equal((await db.assignmentConfirmationDelivery.findUnique({where:{id:correction.id}})).status,'sent');
    await sleep();
    corrected=await get();
    const complete=await action({action:'complete',expectedVersion:corrected.version});
    assert.equal(complete.order.status,'completed');assert.equal(complete.order.finance.settlementStatus,'unbilled');
    await sleep();
    const paid=await edit({expectedVersion:complete.order.version,changes:{settlementStatus:'paid'}});
    assert.equal(paid.finance.settlementStatus,'paid');
    await assert.rejects(edit({expectedVersion:paid.version,changes:{settlementStatus:'unbilled'}}),e=>e.statusCode===409);
    await assert.rejects(edit({expectedVersion:paid.version,changes:{grossMinor:0},customerContactConfirmed:true}),e=>e.statusCode===409);
    const dbRevisions=await db.primeManagerSyncDelivery.findMany({where:{orderId:id},orderBy:{version:'asc'}});
    assert.deepEqual(dbRevisions.map(d=>d.version),[1,2,3,4,5,6]);
    assert.deepEqual(dbRevisions.map(d=>d.payload.order.status),['available','assigned','available','assigned','assigned','completed']);
    assert.equal(dbRevisions[4].payload.order.priceMinor,5321);
    assert.equal(dbRevisions[4].payload.order.driver.name,'Actual Bravo');
    assert.equal(dbRevisions[4].payload.order.customer.email,changes.customerEmail);
    assert.deepEqual(Object.keys(dbRevisions[4].payload.order.driver).sort(),['name','phone','plate','vehicle']);
    const events=[];
    await drainPrimeManagerSync(db,{secret:'s'.repeat(32),fetcher:async(url,request)=>{
      assert.equal(url,'https://prime-transfer-postgres.onrender.com/api/integrations/doctra/order-updates');
      assert.equal(request.headers.Authorization,'Bearer '+'s'.repeat(32));
      events.push(JSON.parse(request.body));return {ok:true,status:200};
    },now:new Date(Date.now()+1000)});
    const priorEvents=events.filter(e=>e.bookingId===booking.id);
    assert.deepEqual(priorEvents.map(e=>e.version),[1,2,3,4,5,6]);
    assert.ok(priorEvents.every((e,i)=>e.eventId===dbRevisions[i].id&&e.leg==='outbound'));
    assert.equal(await db.primeManagerSyncDelivery.count({where:{orderId:id,status:'sent'}}),6);
    assert.equal(await db.primeManagerSyncDelivery.count({where:{orderId:id,status:'pending'}}),0);
    const final=await dashboard(db,owner.id);
    assert.equal(final.orders[0].id,id);assert.equal(final.orders[0].syncStatus,'sent');
    assert.equal(final.drivers.length,1);assert.equal(final.drivers[0].id,b.id);
    assert.equal(final.summary[0].completedGrossMinor,5321);
    assert.equal(final.summary[0].completedCommissionMinor,532);
    assert.equal(final.summary[0].completedDriverNetMinor,4789);
    const audit=final.history.find(h=>h.action==='prime.manager.edited'&&h.after?.customerEmail===changes.customerEmail);
    assert.ok(audit);assert.equal(audit.before.customerEmail,'passenger@example.invalid');assert.equal(audit.after.customerEmail,changes.customerEmail);
    const otherFinal=await dashboard(db,other.id);assert.ok(otherFinal.history.every(h=>h.orderId!==id&&!JSON.stringify(h).includes(changes.customerEmail)));
  }finally{
    if(oldSync===undefined)delete process.env.PRIME_MANAGER_SYNC_ENABLED;else process.env.PRIME_MANAGER_SYNC_ENABLED=oldSync;
    await db.$disconnect();
  }
});
