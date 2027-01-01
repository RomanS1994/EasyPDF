import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizedImport,normalizePrimeBooking,importPrimeBooking} from './prime-transfer-import.js';
const secret = 'x'.repeat(32);
const source = {id:'1234567890abcdef12345678',orderNumber:'TEST-1',currency:'EUR',totalOrderPrice:90,totalTripPrice:45,customer:{name:'Synthetic Passenger',email:'test@example.invalid'},trip:{from:'Airport',to:'Hotel',time:'2027-01-02T10:00:00.000Z',localTime:'2027-01-02T10:00'},returnTrip:true,returnTripTime:'2027-01-04T10:00:00.000Z',returnLocalTime:'2027-01-04T10:00',extras:{passengers:2,luggageUnits:3},cars:[{type:'minivan',count:1}],flightNumber:'TEST123'};
test('integration credential is separate and fails closed',()=>{
 assert.equal(authorizedImport('Bearer '+secret,secret),true);
 assert.equal(authorizedImport('Bearer '+secret,'short'),false);
 assert.equal(authorizedImport('wrong',secret),false);
});
test('return ride preserves original local pickup, two legs, exact sum and no invented payment',()=>{
 const b=normalizePrimeBooking(source);
 assert.equal(b.legs.length,2);
 assert.equal(b.legs[0].contractData.trip.time,'2027-01-02T10:00');
 assert.equal(b.legs[1].contractData.trip.from.address,'Hotel');
 assert.equal(b.legs[1].flightNumber,'');
 assert.equal(b.legs[0].flightNumber,'TEST123');
 assert.equal(b.legs[0].contractData.trip.paymentMethod,'');
 assert.equal(b.legs[0].totalPrice,'45.00 EUR');
 assert.equal(b.legs[1].totalPrice,'45.00 EUR');
});
test('optional source route metrics preserved for both legs without inventing fields',()=>{
 const b=normalizePrimeBooking({...source,trip:{...source.trip,distance:{value:20400,text:'20 km'},duration:{value:2100,text:'35 min'}}});
 assert.equal(b.legs[0].contractData.trip.distanceMeters,20400);
 assert.equal(b.legs[0].contractData.trip.durationSeconds,2100);
 assert.equal(b.legs[1].contractData.trip.distanceMeters,20400);
 assert.equal(b.legs[1].contractData.trip.routeMetricsEstimate,true);
 const invalid=normalizePrimeBooking({...source,trip:{...source.trip,distance:{value:'bogus'},duration:{value:-1}}});
 assert.equal(invalid.legs[0].contractData.trip.distanceMeters,undefined);
 assert.equal(invalid.legs[0].contractData.trip.durationSeconds,undefined);
});
test('one-way UTC instant converts to Prague time and price matches',()=>{
 const b=normalizePrimeBooking({...source,trip:{...source.trip,localTime:undefined},returnTrip:false,totalOrderPrice:45,currency:'CZK'});
 assert.equal(b.legs.length,1);
 assert.equal(b.legs[0].contractData.trip.time,'2027-01-02T11:00');
 assert.equal(b.legs[0].totalPrice,'45.00 CZK');
});
test('USD requires configured quote conversion; stores original and correct residual',()=>{
 const b={...source,currency:'USD',totalOrderPrice:90.01};
 assert.throws(()=>normalizePrimeBooking(b),/USD/);
 const n=normalizePrimeBooking(b,{usdToCzkRate:21});
 assert.equal(n.legs[0].totalPrice,'945.00 CZK');
 assert.equal(n.legs[1].totalPrice,'945.21 CZK');
 assert.equal(n.legs[1].metadata.primeTransfer.originalPrice,'45.01 USD');
});
test('invalid input and reversed return rejected',()=>{
 assert.throws(()=>normalizePrimeBooking({...source,id:'bad'}));
 assert.throws(()=>normalizePrimeBooking({...source,returnLocalTime:'2027-01-01T10:00'}));
 assert.throws(()=>normalizePrimeBooking({...source,totalTripPrice:100}));
});
test('durable receipt prevents retry from recreating transferred or archived orders',async()=>{
 let receipt=null,created=0;
 const tx={
  $executeRaw:async()=>{if(receipt)return 0;receipt={ownerUserId:'owner',orderIds:[]};return 1},
  primeTransferImport:{findUnique:async()=>receipt,update:async({data})=>{receipt={...receipt,...data}}},
  order:{create:async({data})=>{created++;return data}},
  auditLog:{create:async()=>({})}
 };
 const booking=normalizePrimeBooking(source);
 const owner={id:'owner',name:'Test Owner',email:'owner@example.invalid'};
 const first=await importPrimeBooking(tx,booking,owner);
 const replay=await importPrimeBooking(tx,booking,owner);
 assert.equal(created,2);assert.equal(first.duplicate,false);assert.equal(replay.duplicate,true);
 assert.deepEqual(first.orderIds,replay.orderIds);
 await assert.rejects(()=>importPrimeBooking(tx,booking,{...owner,id:'other'}),/owner mismatch/);
});
