const url='https://prime-transfer-postgres.onrender.com/api/integrations/doctra/order-updates';
let running=false;
export async function drainPrimeManagerSync(db,{fetcher=globalThis.fetch,now=new Date(),limit=15,secret=process.env.PRIME_TRANSFER_IMPORT_SECRET}={}){
  if(process.env.PRIME_MANAGER_SYNC_ENABLED!=='true'||!secret||secret.length<32)return 0;
  // Source idempotency makes even ambiguous HTTP outcomes safe to retry.
  await db.primeManagerSyncDelivery.updateMany({where:{status:'sending',leaseUntil:{lte:now}},data:{status:'pending',leaseUntil:null}});
  const jobs=await db.primeManagerSyncDelivery.findMany({where:{status:'pending',nextAttempt:{lte:now}},orderBy:{createdAt:'asc'},take:limit});
  for(const job of jobs){
    const c=await db.primeManagerSyncDelivery.updateMany({where:{id:job.id,status:'pending'},data:{status:'sending',leaseUntil:new Date(Date.now()+90000),attempts:{increment:1}}});
    if(!c.count)continue;
    let code=0;
    try{
      const response=await fetcher(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(job.payload),signal:AbortSignal.timeout(15000)});
      code=response.status;
      if(response.ok){
        await db.primeManagerSyncDelivery.updateMany({where:{id:job.id,status:'sending'},data:{status:'sent',sentAt:new Date(),leaseUntil:null,lastError:null,payload:{}}});
        continue;
      }
    }catch{}
    const terminal=code>=400&&code<500&&code!==429&&code!==408;
    const fail=terminal||job.attempts>=12;
    await db.primeManagerSyncDelivery.updateMany({where:{id:job.id,status:'sending'},data:{status:fail?'failed':'pending',leaseUntil:null,lastError:code?'HTTP '+code:'transport',nextAttempt:new Date(Date.now()+Math.min(3600000,15000*2**Math.min(8,job.attempts)))}});
    if(fail)console.warn('Prime manager synchronization failed',code||'network');
  }
  return jobs.length;
}
export async function runPrimeManagerSync(db){
  if(running||process.env.PRIME_MANAGER_SYNC_ENABLED!=='true')return;
  running=true;
  try{for(let i=0;i<5;i++){if(await drainPrimeManagerSync(db)<15)break;}}
  catch{console.warn('Prime manager synchronization queue temporarily unavailable');}
  finally{running=false;}
}
