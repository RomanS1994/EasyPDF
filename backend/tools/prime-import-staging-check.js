import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';

const expected = process.env.DOCTRA_STAGING_DB_FINGERPRINT;
const actual = createHash('sha256').update(process.env.DATABASE_URL || '').digest('hex');
const direct = createHash('sha256').update(process.env.DIRECT_DATABASE_URL || '').digest('hex');
const ownerId = 'doctra-integration-test-owner';
assert.ok(process.env.DOCTRA_STAGING_TEST === 'true' && expected && actual === expected && direct === expected && process.env.PRIME_TRANSFER_IMPORT_OWNER_ID === ownerId, 'Refusing staging check outside explicitly configured isolated database');
if (process.argv.includes('--assert-only')) {
  console.log('DocTra staging database guard passed');
  process.exit(0);
}
const {prisma} = await import('../db/prisma.js');
const {isPrimeTransferImport,handlePrimeTransferImport} = await import('../routes/prime-transfer-import.js');
const {bindRequestContext,sendJson} = await import('../lib/http.js');
const email = 'doctra-integration-test@example.invalid';
const current = await prisma.user.findUnique({where:{id:ownerId},select:{email:true}});
assert.ok(!current || current.email === email,'Unexpected owner collision');
await prisma.user.upsert({where:{id:ownerId},update:{},create:{id:ownerId,name:'Synthetic integration test',email,passwordHash:randomUUID(),profile:{}}});
const server=http.createServer(async(req,res)=>{
  bindRequestContext(res,req);
  if (!isPrimeTransferImport(req)) return sendJson(res,404,{error:'Not found'});
  try { await handlePrimeTransferImport(req,res); } catch { sendJson(res,500,{error:'Test route failed'}); }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/api/integrations/prime-transfer/orders';
const booking={id:'000000000000000000000123',orderNumber:'TEST-DOCTRA-INTEGRATION',customer:{name:'Synthetic passenger',email:'passenger@example.invalid'},trip:{from:'TEST airport',to:'TEST hotel',time:'2027-01-02T10:00:00.000Z',localTime:'2027-01-02T10:00'},returnTrip:true,returnTripTime:'2027-01-04T10:00:00.000Z',returnLocalTime:'2027-01-04T10:00',currency:'EUR',totalOrderPrice:90,totalTripPrice:45,extras:{passengers:2,luggageUnits:3},cars:[{type:'minivan',count:1}],flightNumber:'TEST123'};
const send=(token,body=booking)=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
try {
  assert.equal((await send('invalid')).status,401,'Dedicated auth failed');
  assert.equal((await send(process.env.PRIME_TRANSFER_IMPORT_SECRET,{...booking,id:'bad'})).status,422,'Validation failed');
  const responses=await Promise.all([send(process.env.PRIME_TRANSFER_IMPORT_SECRET),send(process.env.PRIME_TRANSFER_IMPORT_SECRET)]);
  assert.ok(responses.every(r=>[200,201].includes(r.status)),'Import request failed');
  const [a,b]=await Promise.all(responses.map(r=>r.json()));
  assert.deepEqual(a.orderIds,b.orderIds,'Replay created additional records');
  assert.equal(a.orderIds.length,2,'Return booking must have two orders');
  const orders=await prisma.order.findMany({where:{id:{in:a.orderIds},userId:ownerId},select:{totalPrice:true,trip:true}});
  assert.equal(orders.length,2);
  assert.ok(orders.every(order=>order.totalPrice==='45.00 EUR'));
  assert.ok(orders.some(order=>order.trip.time==='2027-01-02T10:00'));
  assert.ok(orders.some(order=>order.trip.time==='2027-01-04T10:00'));
  assert.equal(await prisma.order.count({where:{userId:ownerId,orderNumber:{startsWith:booking.orderNumber}}}),2);
  console.log('DOCTRA_STAGING_CHECK_PASSED: real database, unauthorized request rejected, invalid payload rejected, two legs, exact amount, replay idempotency');
} finally {
  await new Promise(resolve=>server.close(resolve));
  await prisma.$disconnect();
}
