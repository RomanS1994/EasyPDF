import { randomUUID, createHash, ECDH } from 'node:crypto';
import webpush from 'web-push';
import { PRIME_PRIORITY_MS, marketplaceAvailability } from './prime-marketplace.js';

const HASH = str => createHash('sha256').update(str).digest('hex');
const langs = new Set(['uk','en','cs']);
const pushHosts = new Set(['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com']);
export function normalizeSubscription(body) {
  const sub = body?.subscription;
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 2048) throw new Error('Invalid push endpoint');
  const url = new URL(sub.endpoint);
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
      !(pushHosts.has(host) || host.endsWith('.push.apple.com'))) throw new Error('Unsupported push provider');
  const p256dh = sub.keys?.p256dh, auth = sub.keys?.auth;
  if (typeof p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(p256dh) ||
      typeof auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(auth)) throw new Error('Invalid subscription keys');
  const point = Buffer.from(p256dh,'base64url');
  if (point.length !== 65 || point[0] !== 4 || Buffer.from(auth,'base64url').length !== 16) throw new Error('Invalid keys');
  ECDH.convertKey(point,'prime256v1');
  return {endpoint:url.href,p256dh,auth,language:langs.has(body.language)?body.language:'uk'};
}
export function pushConfig(env=process.env) {
  const publicKey=env.WEB_PUSH_PUBLIC_KEY,privateKey=env.WEB_PUSH_PRIVATE_KEY,subject=env.WEB_PUSH_SUBJECT;
  if (!publicKey || !privateKey || !subject) return null;
  return {publicKey,privateKey,subject};
}
export function publicDeviceId(endpoint) { return HASH(endpoint); }
export async function registerDevice(db, sessionId, data) {
  const id=publicDeviceId(data.endpoint);
  // A device can be rebound after a new login. Delete any jobs from its former account.
  await db.$transaction(async tx => {
    const existing=await tx.pushDevice.findUnique({where:{id}});
    if(existing && existing.sessionId!==sessionId) await tx.pushDevice.delete({where:{id}});
    const count=await tx.pushDevice.count({where:{sessionId}});
    if((!existing||existing.sessionId!==sessionId) && count>=10) throw new Error('Device limit reached');
    await tx.pushDevice.upsert({where:{id},create:{id,sessionId,...data},update:{...data,sessionId}});
  });
  return id;
}
export async function updatePushPreferences(db,sessionId,id,body) {
  if(typeof body.orderNotifications!=='boolean'||typeof body.silent!=='boolean') throw new TypeError('Invalid notification preferences');
  return db.$transaction(async tx=>{
    const updated=await tx.pushDevice.updateMany({where:{id,sessionId},data:{orderNotifications:body.orderNotifications,silent:body.silent}});
    if(!updated.count) return null;
    if(!body.orderNotifications) await tx.pushDelivery.updateMany({where:{deviceId:id,sentAt:null,failedAt:null},data:{failedAt:new Date(),leaseUntil:null}});
    return tx.pushDevice.findFirst({where:{id,sessionId},select:{id:true,orderNotifications:true,silent:true}});
  });
}
export async function enqueuePrimePush(tx, ownerId, bookingId, publishedAt=null) {
  const sessionScope=publishedAt?{OR:[{userId:ownerId},{user:{role:{in:['user','manager']}}}]}:{userId:ownerId};
  const devices=await tx.pushDevice.findMany({where:{orderNotifications:true,session:{...sessionScope,expiresAt:{gt:new Date()},user:{deletedAt:null}}},select:{id:true,session:{select:{userId:true}}}});
  if(devices.length) await tx.pushDelivery.createMany({data:devices.map(({id,session})=>({id:randomUUID(),bookingId,deviceId:id,...(publishedAt?{marketplaceOnly:true,nextAttempt:new Date(publishedAt.getTime()+(session.userId===ownerId?0:PRIME_PRIORITY_MS))}:{})})),skipDuplicates:true});
  return devices.length;
}
export async function enqueueManagerOfferPush(tx,ownerId,bookingId,offer,now=new Date()){
  const scope=offer.targetUserId?{userId:offer.targetUserId}:{OR:[{userId:ownerId},{user:{role:{in:['user','manager']}}}]};
  const devices=await tx.pushDevice.findMany({where:{orderNotifications:true,session:{...scope,expiresAt:{gt:now},user:{deletedAt:null}}},select:{id:true,session:{select:{userId:true}}}});
  if(devices.length)await tx.pushDelivery.createMany({data:devices.map(({id,session})=>({id:randomUUID(),bookingId:bookingId+':offer:'+offer.id,deviceId:id,marketplaceOnly:true,nextAttempt:new Date(now.getTime()+(offer.targetUserId||session.userId===ownerId?0:PRIME_PRIORITY_MS))})),skipDuplicates:true});
}
export function pushPayload(language,bookingId,test=false,silent=false) {
  const body=test?{uk:'Сповіщення працюють.',en:'Notifications are working.',cs:'Oznámení fungují.'}:{uk:'Нове замовлення Prime-Transfer у «Доступних».',en:'New Prime-Transfer booking is available.',cs:'Nová objednávka Prime-Transfer je dostupná.'};
  return JSON.stringify({title:'DocTra',body:body[language]||body.uk,tag:test?'doctra-test-'+randomUUID():'prime-'+bookingId,url:test?'/settings/notifications':'/available-orders',...(silent?{silent:true}:{})});
}
export async function deliverToDevice(device, payload, config=pushConfig(), send=webpush.sendNotification) {
  if(!config) throw new Error('Push not configured');
  // Validate again at delivery boundary; never send to an arbitrary host or expose passenger details.
  const sub=normalizeSubscription({subscription:{endpoint:device.endpoint,keys:{p256dh:device.p256dh,auth:device.auth}}});
  return send({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},payload,{vapidDetails:config,TTL:3600,timeout:10000,urgency:device.silent?'normal':'high',contentEncoding:'aes128gcm'});
}
export async function drainPushQueue(db, {send=deliverToDevice, now=new Date(),limit=20}={}) {
  if (!pushConfig() && send===deliverToDevice) return 0;
  const cutoff=new Date(now.getTime()-86400000);
  const eligible={sentAt:null,failedAt:null,nextAttempt:{lte:now},createdAt:{gte:cutoff},OR:[{leaseUntil:null},{leaseUntil:{lte:now}}]};
  await db.pushDelivery.updateMany({where:{sentAt:null,failedAt:null,createdAt:{lt:cutoff}},data:{failedAt:now}});
  const jobs=await db.pushDelivery.findMany({where:eligible,orderBy:{nextAttempt:'asc'},take:limit,select:{id:true}});
  for(let offset=0;offset<jobs.length;offset+=5) await Promise.all(jobs.slice(offset,offset+5).map(async ({id})=>{
    const claim=await db.pushDelivery.updateMany({where:{id,...eligible},data:{leaseUntil:new Date(Date.now()+60000),attempts:{increment:1}}});
    if(!claim.count) return;
    const job=await db.pushDelivery.findUnique({where:{id},include:{device:{include:{session:{include:{user:{select:{id:true,role:true,deletedAt:true}}}}}}}});
    if(!job) return;
    const device=job.device;
    if(device.session.expiresAt<=new Date()||device.session.user.deletedAt) {
      await db.pushDevice.deleteMany({where:{id:device.id,sessionId:device.sessionId}});
      return;
    }
    if(!device.orderNotifications){
      await db.pushDelivery.updateMany({where:{id},data:{failedAt:new Date(),leaseUntil:null}});
      return;
    }
    try {
      const state=job.marketplaceOnly?await marketplaceAvailability(db,job.bookingId,device.session.user,now):{available:true,retryAt:null};
      if(!state.available){await db.pushDelivery.updateMany({where:{id},data:state.retryAt?{nextAttempt:state.retryAt,leaseUntil:null}:{failedAt:new Date(),leaseUntil:null}});return;}
      await send(device,pushPayload(device.language,job.bookingId,false,device.silent));
      await db.pushDelivery.updateMany({where:{id},data:{sentAt:new Date(),leaseUntil:null}});
    } catch(err) {
      const status=Number(err?.statusCode);
      if(status===404||status===410) {
        await db.pushDevice.deleteMany({where:{id:device.id,sessionId:device.sessionId}});
      } else {
        const terminal=job.attempts>=10 || (status>=400&&status<500&&status!==429);
        const delay=Math.min(3600000,30000*2**Math.min(7,job.attempts-1));
        await db.pushDelivery.updateMany({where:{id},data:{leaseUntil:null,...(terminal?{failedAt:new Date()}:{nextAttempt:new Date(Date.now()+delay)})}});
        console.warn('DocTra push delivery failed',Number.isFinite(status)?status:'network',terminal?'terminal':'retry');
      }
    }
  }));
  return jobs.length;
}
let running=false;
export async function runPushQueue(db) {
  if (running||!pushConfig()) return;
  running=true;
  try { for(let batch=0;batch<10;batch++){const n=await drainPushQueue(db);if(n<20)break;} } catch { console.warn('DocTra push queue unavailable'); }
  finally { running=false; }
}
