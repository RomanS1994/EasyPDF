import { getAuthContext } from '../auth/context.js';
import { readJsonBody,sendJson,sendError } from '../lib/http.js';
import { prisma } from '../db/prisma.js';
import { normalizeSubscription,registerDevice,pushConfig,publicDeviceId,deliverToDevice,pushPayload,updatePushPreferences } from '../services/push.js';

const testRate=new Map();
export async function handlePushRoutes(request,response,{pathName}) {
  if(!['/api/me/push/config','/api/me/push/subscribe','/api/me/push/unsubscribe','/api/me/push/test','/api/me/push/preferences'].includes(pathName)) return false;
  const context=await getAuthContext(request,response);
  if(!context) return true;
  const config=pushConfig();
  const sessionId=context.session.id;
  if(request.method==='GET'&&pathName.endsWith('/config')) {
    const devices=await prisma.pushDevice.findMany({where:{sessionId},select:{id:true,orderNotifications:true,silent:true}});
    sendJson(response,200,{enabled:!!config,publicKey:config?.publicKey||null,deviceIds:devices.map(x=>x.id),devices});
    return true;
  }
  const preferences=pathName.endsWith('/preferences');
  if(request.method!==(preferences?'PATCH':'POST')) {sendError(response,405,'Method not allowed');return true;}
  let body;
  try {body=await readJsonBody(request);} catch {sendError(response,400,'Invalid request');return true;}
  if(pathName.endsWith('/subscribe')) {
    if(!config){sendError(response,503,'Push not configured');return true;}
    let sub;
    try{sub=normalizeSubscription(body);}catch{sendError(response,400,'Invalid push subscription');return true;}
    const id=await registerDevice(prisma,sessionId,sub);
    sendJson(response,200,{id});return true;
  }
  if(typeof body.endpoint!=='string'||body.endpoint.length>2048){sendError(response,400,'Invalid endpoint');return true;}
  const id=publicDeviceId(body.endpoint);
  if(preferences){
    if(typeof body.orderNotifications!=='boolean'||typeof body.silent!=='boolean'){sendError(response,400,'Invalid notification preferences');return true;}
    const updated=await updatePushPreferences(prisma,sessionId,id,body);
    if(!updated){sendError(response,404,'Device not registered');return true;}
    sendJson(response,200,updated);return true;
  }
  if(pathName.endsWith('/unsubscribe')) {
    await prisma.pushDevice.deleteMany({where:{id,sessionId}});
    sendJson(response,200,{ok:true});return true;
  }
  const device=await prisma.pushDevice.findFirst({where:{id,sessionId}});
  if(!device){sendError(response,404,'Device not registered');return true;}
  if(!config){sendError(response,503,'Push not configured');return true;}
  for(const [key,until] of testRate) if(until<Date.now()) testRate.delete(key);
  if(testRate.has(id)){sendError(response,429,'Wait before another test');return true;}
  testRate.set(id,Date.now()+30000);
  try {
    await deliverToDevice(device,pushPayload(device.language,'test',true,device.silent),config);
    sendJson(response,200,{ok:true});
  } catch(err) {
    if([404,410].includes(Number(err?.statusCode))) await prisma.pushDevice.deleteMany({where:{id,sessionId}});
    sendError(response,503,'Push delivery unavailable');
  }
  return true;
}
