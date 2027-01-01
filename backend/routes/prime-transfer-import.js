import {sendJson,readJsonBody} from '../lib/http.js';
import {authorizedImport,normalizePrimeBooking,importPrimeBooking} from '../services/prime-transfer-import.js';
import {prisma} from '../db/prisma.js';
import {enqueuePrimePush,runPushQueue} from '../services/push.js';
import {fetchManagerOrder,enqueueManagerSync} from '../services/prime-manager.js';
import {runPrimeManagerSync} from '../services/prime-manager-sync.js';
import {publishPrimeMarketplace,PRIME_PRIORITY_MS} from '../services/prime-marketplace.js';

export function isPrimeTransferImport(request) {
  return request.method === 'POST' && request.url === '/api/integrations/prime-transfer/orders';
}
export async function handlePrimeTransferImport(request,response) {
  const secret = process.env.PRIME_TRANSFER_IMPORT_SECRET;
  const ownerId = process.env.PRIME_TRANSFER_IMPORT_OWNER_ID;
  if (!ownerId || !secret || secret.length < 32) return sendJson(response,503,{error:'Integration disabled'});
  if (!authorizedImport(request.headers.authorization,secret)) return sendJson(response,401,{error:'Unauthorized'});
  let booking;
  try {
    booking = normalizePrimeBooking(await readJsonBody(request),{usdToCzkRate:Number(process.env.PRIME_TRANSFER_USD_TO_CZK_RATE)});
  } catch {
    return sendJson(response,422,{error:'Invalid or unsupported booking'});
  }
  try {
    const result = await prisma.$transaction(async tx => {
      const owner = await tx.user.findUnique({where:{id:ownerId}});
      if (!owner || owner.deletedAt) throw new Error('Owner unavailable');
      const imported=await importPrimeBooking(tx,booking,owner);
      if(!imported.duplicate) {
        const publishedAt=new Date();
        await publishPrimeMarketplace(tx,owner.id,imported.orderIds,publishedAt);
        await enqueuePrimePush(tx,owner.id,booking.id,publishedAt);
        for(const id of imported.orderIds){const order=await fetchManagerOrder(tx,id,owner.id);if(order)await enqueueManagerSync(tx,order,owner.id);}
      }
      return imported;
    });
    sendJson(response,result.duplicate?200:201,result);
    void runPushQueue(prisma);
    void runPrimeManagerSync(prisma);
    if(!result.duplicate) setTimeout(()=>void runPushQueue(prisma),PRIME_PRIORITY_MS).unref();
    return;
  } catch {
    return sendJson(response,503,{error:'Import unavailable'});
  }
}
