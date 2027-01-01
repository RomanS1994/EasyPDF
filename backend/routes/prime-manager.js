import {getAuthContext} from '../auth/context.js';
import {prisma} from '../db/prisma.js';
import {readJsonBody,sendJson} from '../lib/http.js';
import {allowedPrimeManager,dashboard,editManagerOrder,managerAction} from '../services/prime-manager.js';
import {enqueueManagerOfferPush,runPushQueue} from '../services/push.js';
import {runAssignmentEmailQueue} from '../services/assignment-confirmation.js';
import {runPrimeManagerSync} from '../services/prime-manager-sync.js';
import {PRIME_PRIORITY_MS} from '../services/prime-marketplace.js';
export async function handlePrimeManagerRoutes(request,response,{pathName}){
  if(!pathName.startsWith('/api/prime-manager/'))return false;
  response.setHeader('Cache-Control','private, no-store');
  const context=await getAuthContext(request,response);
  if(!context)return true;
  const ownerId=process.env.PRIME_TRANSFER_IMPORT_OWNER_ID;
  const allowed=allowedPrimeManager(context.user,ownerId);
  if(request.method==='GET'&&pathName==='/api/prime-manager/access'){
    sendJson(response,200,{allowed});return true;
  }
  if(!allowed){sendJson(response,403,{error:'Access denied'});return true;}
  if(request.method==='GET'&&pathName==='/api/prime-manager/dashboard'){
    sendJson(response,200,await dashboard(prisma,ownerId));return true;
  }
  const match=pathName.match(/^\/api\/prime-manager\/orders\/([a-zA-Z0-9-]+)$/);
  if(match&&request.method==='PATCH'){
    try{
      const b=await readJsonBody(request);
      const order=await prisma.$transaction(tx=>editManagerOrder(tx,{id:match[1],ownerId,expectedVersion:b?.expectedVersion,changes:b?.changes,reason:b?.reason,customerContactConfirmed:b?.customerContactConfirmed,notifyCustomer:b?.notifyCustomer}));
      sendJson(response,200,{order});void runPrimeManagerSync(prisma);void runAssignmentEmailQueue(prisma);
    }catch(e){
      const known=['Invalid changes','Unsupported changes','Required order details missing','Invalid customer email','Invalid customer phone','Invalid pickup time','Invalid or ambiguous Prague pickup time','Invalid price','Invalid test flag','Only completed trips can be settled','Reason is required','Missing original conversion rate','Unable to synchronize this booking'];
      sendJson(response,e.statusCode|| (known.includes(e.message)?422:500),{error:e.statusCode||known.includes(e.message)?e.message:'Order update unavailable'});
    }
    return true;
  }
  const actionMatch=pathName.match(/^\/api\/prime-manager\/orders\/([a-zA-Z0-9-]+)\/action$/);
  if(actionMatch&&request.method==='POST'){
    try{
      const b=await readJsonBody(request);
      const result=await prisma.$transaction(async tx=>{
        const out=await managerAction(tx,{id:actionMatch[1],ownerId,expectedVersion:b?.expectedVersion,action:b?.action,reason:b?.reason,driverId:b?.driverId,customerContactConfirmed:b?.customerContactConfirmed});
        if(out.newOffer)await enqueueManagerOfferPush(tx,ownerId,out.bookingId,out.newOffer,out.newOffer.createdAt);
        return out;
      });
      sendJson(response,200,{order:result.order});void runPrimeManagerSync(prisma);void runPushQueue(prisma);
      // Match initial intake's release timer for a reopened all-driver offer.
      if(result.newOffer&&!result.newOffer.targetUserId)setTimeout(()=>void runPushQueue(prisma),PRIME_PRIORITY_MS).unref();
    }catch(e){sendJson(response,e.statusCode||500,{error:e.statusCode?e.message:'Order action unavailable'});}
    return true;
  }
  sendJson(response,404,{error:'Not found'});return true;
}
