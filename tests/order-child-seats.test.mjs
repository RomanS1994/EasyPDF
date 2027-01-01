import test from 'node:test';
import assert from 'node:assert/strict';
import {readOrderChildSeats} from '../frontend/driverApp/src/react-app/features/orders/components/OrderChildSeats/orderChildSeats.js';
import {normalizePrimeBooking} from '../backend/services/prime-transfer-import.js';
import {buildOrderRecord} from '../backend/services/orders.js';
import {sanitizeOrderListRecord,sanitizeOrderRecord} from '../backend/db/prisma-helpers.js';

test('legacy imported order without enabled flag displays each non-zero quantity',()=>{
  const order={contractData:{trip:{childSeats:{infant:1,child:2,booster:0}}}};
  const result=readOrderChildSeats(order);
  assert.equal(result.known,true);
  assert.equal(result.total,3);
  assert.deepEqual(result.items.map(x=>[x.type,x.count]),[['infant',1],['child',2]]);
});
test('explicitly disabled and zero counts are distinct from unavailable details',()=>{
  assert.equal(readOrderChildSeats({contractData:{trip:{childSeats:{enabled:false,infant:1}}}}).total,0);
  assert.deepEqual(readOrderChildSeats({trip:{childSeats:{infant:0,child:0,booster:0}}}),{known:true,total:0,items:[]});
  assert.deepEqual(readOrderChildSeats({}),{known:false,total:0,items:[]});
});
test('round trip preserves all requested seats through source import and persisted order record',()=>{
  const source={id:'1234567890abcdef12345678',orderNumber:'TEST-SEATS',customer:{name:'Synthetic',email:'test@example.invalid'},currency:'EUR',totalOrderPrice:90,totalTripPrice:45,trip:{from:'A',to:'B',time:'2027-01-03T10:00:00Z'},returnTrip:true,returnTripTime:'2027-01-04T10:00:00Z',extras:{childSeats:{infant:1,child:2,booster:3}}};
  const booking=normalizePrimeBooking(source);
  for(const leg of booking.legs){
    const row=buildOrderRecord(leg,{id:'synthetic',name:'Synthetic',email:'owner@example.invalid'});
    assert.equal(row.contractData.trip.childSeats.enabled,true);
    const listRow=sanitizeOrderListRecord(row);
    const detail=sanitizeOrderRecord(row);
    assert.deepEqual(listRow.trip.childSeats,{enabled:true,infant:1,child:2,booster:3});
    assert.deepEqual(readOrderChildSeats(listRow),readOrderChildSeats(detail));
    const result=readOrderChildSeats(listRow);
    assert.deepEqual(result.items.map(x=>[x.type,x.count]),[['infant',1],['child',2],['booster',3]]);
    assert.equal(result.total,6);
  }
  const empty=normalizePrimeBooking({...source,extras:{childSeats:{}}});
  assert.equal(empty.legs[0].contractData.trip.childSeats.enabled,false);
});

test('list projection includes only known seat count fields and omits unavailable data',()=>{
 const result=sanitizeOrderListRecord({contractData:{trip:{childSeats:{infant:1,child:2,booster:0,other:'do not expose'}}}});
 assert.deepEqual(result.trip.childSeats,{infant:1,child:2,booster:0});
 assert.equal(sanitizeOrderListRecord({}).trip.childSeats,undefined);
});
