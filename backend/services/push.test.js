import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import webpush from 'web-push';
import {normalizeSubscription,deliverToDevice,pushPayload,enqueuePrimePush,registerDevice,drainPushQueue,updatePushPreferences} from './push.js';
import {importPrimeBooking,normalizePrimeBooking} from './prime-transfer-import.js';

const key=createECDH('prime256v1');key.generateKeys();
const subscription=(id,host='web.push.apple.com')=>({endpoint:'https://'+host+'/test/'+id,keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}});
test('subscription rejects arbitrary, credentialed, non-HTTPS and off-provider endpoints',()=>{
  const valid=subscription('one');
  assert.equal(normalizeSubscription({subscription:valid,language:'cs'}).language,'cs');
  for(const endpoint of ['http://web.push.apple.com/test','https://127.0.0.1/test','https://web.push.apple.com.evil.example/test','https://admin@web.push.apple.com/test','https://web.push.apple.com:444/test']){
    assert.throws(()=>normalizeSubscription({subscription:{...valid,endpoint}}));
  }
  assert.throws(()=>normalizeSubscription({subscription:{...valid,keys:{...valid.keys,p256dh:'abc'}}}));
});
test('actual web-push encryption generates a request without passenger data; test transport stays offline',async()=>{
  const device=normalizeSubscription({subscription:subscription('encrypt')});
  const vapid=webpush.generateVAPIDKeys();
  const config={...vapid,subject:'mailto:test@example.invalid'};
  const payload=pushPayload('uk','test-booking');
  let calls=0;
  await deliverToDevice(device,payload,config,async(sub,body,options)=>{
    calls++;
    const req=webpush.generateRequestDetails(sub,body,options);
    assert.equal(req.endpoint,device.endpoint);
    assert.equal(req.headers['Content-Encoding'],'aes128gcm');
    assert.ok(req.body.length>0);
    assert.equal(options.urgency,'high');
  });
  assert.equal(calls,1);
  assert.deepEqual(Object.keys(JSON.parse(payload)).sort(),['body','tag','title','url']);
  assert.equal(JSON.parse(pushPayload('cs','test-booking',false,true)).silent,true);
  assert.equal(JSON.parse(pushPayload('en','test',true,true)).url,'/settings/notifications');
});
const local=process.env.DOCTRA_PUSH_LOCAL_TEST_URL;
test('real PostgreSQL: owner-only round-trip notification, duplicate idempotency, retry, logout cascade',{skip:!local},async()=>{
  assert.match(local,/^postgresql:\/\/postgres@127\.0\.0\.1:55436\/postgres$/);
  const {PrismaClient}=await import('@prisma/client');
  const db=new PrismaClient({datasourceUrl:local});
  try {
    const owner=await db.user.create({data:{id:'push-owner',name:'Owner',email:'push-owner@example.invalid',passwordHash:'not-real',profile:{}}});
    const other=await db.user.create({data:{id:'push-other',name:'Other',email:'push-other@example.invalid',passwordHash:'not-real',profile:{}}});
    for(const [id,user,expiresAt] of [['push-owner-session',owner,new Date(Date.now()+3600000)],['push-other-session',other,new Date(Date.now()+3600000)],['push-expired-session',owner,new Date(Date.now()-1000)]]) await db.session.create({data:{id,userId:user.id,tokenHash:id,expiresAt}});
    const oid=await registerDevice(db,'push-owner-session',normalizeSubscription({subscription:subscription('owner')}));
    await registerDevice(db,'push-other-session',normalizeSubscription({subscription:subscription('other')}));
    await registerDevice(db,'push-expired-session',normalizeSubscription({subscription:subscription('expired')}));
    const b=normalizePrimeBooking({id:'1234567890abcdef12345678',orderNumber:'TEST-PUSH',customer:{name:'Synthetic',email:'test@example.invalid'},currency:'EUR',totalOrderPrice:90,totalTripPrice:45,trip:{from:'A',to:'B',time:'2027-01-03T10:00:00Z'},returnTrip:true,returnTripTime:'2027-01-04T10:00:00Z'});
    const submit=()=>db.$transaction(async tx=>{const out=await importPrimeBooking(tx,b,owner);if(!out.duplicate)await enqueuePrimePush(tx,owner.id,b.id);return out;});
    const first=await submit(),replay=await submit();
    assert.equal(first.orderIds.length,2);
    assert.equal(replay.duplicate,true);
    const jobs=await db.pushDelivery.findMany({where:{bookingId:b.id}});
    assert.equal(jobs.length,1);assert.equal(jobs[0].deviceId,oid);
    await drainPushQueue(db,{send:async()=>{throw Object.assign(new Error('retry'),{statusCode:503});}});
    const pending=await db.pushDelivery.findUnique({where:{id:jobs[0].id}});
    assert.equal(pending.attempts,1);assert.equal(pending.sentAt,null);
    await db.pushDelivery.update({where:{id:pending.id},data:{nextAttempt:new Date(0)}});
    let sends=0;
    await Promise.all([drainPushQueue(db,{send:async()=>{sends++}}),drainPushQueue(db,{send:async()=>{sends++}})]);
    assert.equal(sends,1);assert.ok((await db.pushDelivery.findUnique({where:{id:pending.id}})).sentAt);
    const denied=await updatePushPreferences(db,'push-other-session',oid,{orderNotifications:false,silent:true});
    assert.equal(denied,null);
    const quiet=await updatePushPreferences(db,'push-owner-session',oid,{orderNotifications:true,silent:true});
    assert.equal(quiet.silent,true);
    await db.$transaction(tx=>enqueuePrimePush(tx,owner.id,'quiet-1'));
    let silentPayload=false;
    await drainPushQueue(db,{send:async(device,payload)=>{silentPayload=JSON.parse(payload).silent===true&&device.silent;}});
    assert.equal(silentPayload,true);
    await db.$transaction(tx=>enqueuePrimePush(tx,owner.id,'skip-pending'));
    await updatePushPreferences(db,'push-owner-session',oid,{orderNotifications:false,silent:true});
    assert.equal(await db.$transaction(tx=>enqueuePrimePush(tx,owner.id,'skip-future')),0);
    let mutedCall=0;
    await drainPushQueue(db,{send:async()=>{mutedCall++}});
    assert.equal(mutedCall,0);
    const skipped=await db.pushDelivery.findFirst({where:{bookingId:'skip-pending'}});
    assert.ok(skipped.failedAt);
    await db.session.delete({where:{id:'push-owner-session'}});
    assert.equal(await db.pushDevice.count({where:{id:oid}}),0);
    assert.equal(await db.pushDelivery.count({where:{id:pending.id}}),0);
  } finally {await db.$disconnect();}
});
