import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePrimeBooking,importPrimeBooking} from './prime-transfer-import.js';
import {publishPrimeMarketplace,PRIME_PRIORITY_MS,publicMarketplaceOrder} from './prime-marketplace.js';
import {acceptOrderOffer,listAvailableOrderOffers} from './order-dispatch.js';
import {buildAssignmentEmail,driverConfirmationSnapshot,requiresAssignmentConfirmation,drainAssignmentConfirmations,sendAssignmentEmail,assignmentEmailConfig} from './assignment-confirmation.js';
const source={id:'a11111111111111111111111',orderNumber:'TEST-ASSIGNMENT',currency:'EUR',totalOrderPrice:110,totalTripPrice:55,customer:{name:'Synthetic customer',email:'customer@example.invalid',phone:'+420000000000'},trip:{from:'A Street 1, Prague',to:'B Hotel 2, Prague',time:'2027-01-03T10:00:00Z'},returnTrip:true,returnTripTime:'2027-01-04T10:00:00Z',extras:{passengers:3,childSeats:{child:1}},cars:[{type:'minivan',count:1}],confirmationMode:'on-acceptance',language:'uk'};
const driverA={name:'Driver First',phone:'+420111222333',vehicle:'Mercedes Vito',plate:'TEST 100'};
const driverB={name:'Driver Second',phone:'+420444555666',vehicle:'Mercedes V-Class',plate:''};
test('old bookings do not opt into a second customer confirmation; new mode validates email and locale',()=>{
  const marked=normalizePrimeBooking(source);
  assert.equal(marked.legs[0].metadata.primeTransfer.confirmationMode,'on-acceptance');
  assert.equal(marked.legs[0].metadata.primeTransfer.language,'uk');
  const old=normalizePrimeBooking({...source,confirmationMode:undefined});
  assert.equal(requiresAssignmentConfirmation(old.legs[0]),false);
  assert.equal(requiresAssignmentConfirmation(marked.legs[0]),true);
  assert.throws(()=>normalizePrimeBooking({...source,customer:{...source.customer,email:'not-an-email'}}),/Invalid booking email/);
  const preview=publicMarketplaceOrder({...marked.legs[0],id:'synthetic',orderNumber:'TEST'});
  assert.equal(preview.confirmationMode,'on-acceptance');
  assert.ok(!JSON.stringify(preview).includes('customer@example.invalid'));
});
test('driver name, phone and actual vehicle required; plate optional; all locale templates are populated',()=>{
  assert.throws(()=>driverConfirmationSnapshot(undefined,{}),/details are required/);
  assert.throws(()=>driverConfirmationSnapshot({...driverA,phone:'123'},{}),/details are required/);
  assert.throws(()=>driverConfirmationSnapshot({...driverA,vehicle:''},{}),/details are required/);
  assert.throws(()=>driverConfirmationSnapshot({...driverA,name:'Driver'},{}),/details are required/);
  for(const language of ['uk','en','cs','ru','de','fr','es','zh']){
    const leg=normalizePrimeBooking({...source,language}).legs[1];
    const payload=buildAssignmentEmail({...leg,orderNumber:'TEST-2'},driverConfirmationSnapshot(driverB,{}));
    assert.equal(payload.customer_email,'customer@example.invalid');assert.equal(payload.driver_name,'Driver Second');assert.equal(payload.driver_phone,'+420444555666');assert.equal(payload.vehicle,'Mercedes V-Class');assert.equal(payload.plate,'');assert.equal(payload.plate_row_style,'display:none;');assert.equal(payload.from,'B Hotel 2, Prague');assert.equal(payload.to,'A Street 1, Prague');assert.equal(payload.price,'55.00 EUR');assert.ok(payload.email_subject.includes('TEST-2'));
  }
  assert.equal(buildAssignmentEmail({...normalizePrimeBooking(source).legs[0],orderNumber:'TEST-1'},driverConfirmationSnapshot(driverA,{})).plate,'TEST 100');
});
test('server-only EmailJS send uses private token and explicit mode flag',async()=>{
  assert.equal(assignmentEmailConfig({}),null);
  const config=assignmentEmailConfig({ASSIGNMENT_EMAIL_ENABLED:'true',ASSIGNMENT_EMAILJS_SERVICE_ID:'service_test',ASSIGNMENT_EMAILJS_TEMPLATE_ID:'template_test',ASSIGNMENT_EMAILJS_PUBLIC_KEY:'public_test',ASSIGNMENT_EMAILJS_PRIVATE_KEY:'private_test'});
  await sendAssignmentEmail({customer_email:'customer@example.invalid'},config,async(url,options)=>{
    assert.equal(url,'https://api.emailjs.com/api/v1.0/email/send');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
    const data=JSON.parse(options.body);assert.equal(data.accessToken,'private_test');assert.equal(data.template_params.customer_email,'customer@example.invalid');return {ok:true};
  });
  await assert.rejects(sendAssignmentEmail({},config,async()=>({ok:false,status:429})),e=>e.statusCode===429);
});
const local=process.env.DOCTRA_ASSIGNMENT_LOCAL_TEST_URL;
test('real PostgreSQL: only accepted leg queues email, exact driver snapshot, independent return, retry/uncertainty, no duplicate',{skip:!local},async()=>{
  assert.equal(local,'postgresql://postgres@127.0.0.1:55436/postgres');
  const {PrismaClient}=await import('@prisma/client');const db=new PrismaClient({datasourceUrl:local});
  try{
    const users={};for(const [id,role] of [['assign-owner','admin'],['assign-a','user'],['assign-b','user']]){
      users[id]=await db.user.create({data:{id,role,name:id,email:id+'@example.invalid',passwordHash:'not-real',profile:{}}});
    }
    const owner=users['assign-owner'],a=users['assign-a'],b=users['assign-b'];
    async function publish(id,extra={}){const t0=new Date(),booking=normalizePrimeBooking({...source,id,...extra});const result=await db.$transaction(async tx=>{const out=await importPrimeBooking(tx,booking,owner);if(!out.duplicate)await publishPrimeMarketplace(tx,owner.id,out.orderIds,t0);return out;});return {...result,t0};}
    const first=await publish(source.id);assert.equal(await db.assignmentConfirmationDelivery.count(),0);
    const when=new Date(first.t0.getTime()+PRIME_PRIORITY_MS);
    const offers=await listAvailableOrderOffers(db,a,{now:when});const outgoing=offers.find(o=>o.orderId===first.orderIds[0]),returning=offers.find(o=>o.orderId===first.orderIds[1]);
    await assert.rejects(db.$transaction(tx=>acceptOrderOffer(tx,{actor:a,orderId:outgoing.orderId,offerId:outgoing.id,now:when})),/details are required/);
    assert.equal(await db.assignmentConfirmationDelivery.count(),0);
    assert.equal((await db.orderOffer.findUnique({where:{id:outgoing.id}})).status,'open');
    const raced=await Promise.allSettled([a,b].map(actor=>db.$transaction(tx=>acceptOrderOffer(tx,{actor,orderId:outgoing.orderId,offerId:outgoing.id,now:when,assignment:actor===a?driverA:driverB}))));
    assert.equal(raced.filter(x=>x.status==='fulfilled').length,1);const winner=raced[0].status==='fulfilled'?a:b;
    assert.equal(await db.assignmentConfirmationDelivery.count(),1);
    const queued=await db.assignmentConfirmationDelivery.findUnique({where:{orderId:outgoing.orderId}});assert.equal(queued.driverUserId,winner.id);
    assert.equal(queued.payload.driver_name,winner===a?driverA.name:driverB.name);assert.equal(queued.payload.price,'55.00 EUR');assert.equal(queued.payload.from,'A Street 1, Prague');
    const sent=[];const deliver=async p=>{sent.push(p);};
    await drainAssignmentConfirmations(db,{send:deliver,now:new Date(Date.now()+1000)});await drainAssignmentConfirmations(db,{send:deliver,now:new Date(Date.now()+1000)});
    assert.equal(sent.length,1);assert.equal(sent[0].customer_email,'customer@example.invalid');
    assert.equal((await db.assignmentConfirmationDelivery.findUnique({where:{orderId:outgoing.orderId}})).status,'sent');
    await db.$transaction(tx=>acceptOrderOffer(tx,{actor:b,orderId:returning.orderId,offerId:returning.id,now:when,assignment:driverB}));
    assert.equal(await db.assignmentConfirmationDelivery.count(),2);
    await drainAssignmentConfirmations(db,{send:async()=>{throw Object.assign(new Error('rate limit'),{statusCode:429});},now:new Date(Date.now()+1000)});
    const returnJob=await db.assignmentConfirmationDelivery.findUnique({where:{orderId:returning.orderId}});assert.equal(returnJob.status,'pending');
    await db.assignmentConfirmationDelivery.update({where:{id:returnJob.id},data:{nextAttempt:new Date(0)}});
    await drainAssignmentConfirmations(db,{send:deliver,now:new Date(Date.now()+1000)});
    assert.equal(sent.length,2);assert.equal(sent[1].driver_name,driverB.name);assert.equal(sent[1].from,'B Hotel 2, Prague');assert.equal(sent[1].plate,'');
    // A provider timeout could mean the email was accepted remotely. Do not retry blindly.
    const extra=await publish('a22222222222222222222222',{returnTrip:false,totalOrderPrice:55});
    const [offer]=await listAvailableOrderOffers(db,a,{now:new Date(extra.t0.getTime()+PRIME_PRIORITY_MS)});
    await db.$transaction(tx=>acceptOrderOffer(tx,{actor:a,orderId:offer.orderId,offerId:offer.id,now:new Date(extra.t0.getTime()+PRIME_PRIORITY_MS),assignment:driverA}));
    let ambiguous=0;await drainAssignmentConfirmations(db,{send:async()=>{ambiguous++;throw new Error('timeout');},now:new Date(Date.now()+1000)});
    await drainAssignmentConfirmations(db,{send:deliver,now:new Date(Date.now()+100000)});assert.equal(ambiguous,1);assert.equal(sent.length,2);
    assert.equal((await db.assignmentConfirmationDelivery.findUnique({where:{orderId:offer.orderId}})).status,'uncertain');
  }finally{await db.$disconnect();}
});
