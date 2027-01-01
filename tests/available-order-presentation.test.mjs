import test from 'node:test';
import assert from 'node:assert/strict';
import {relativePickupDay,routeMetrics,addSeenOffer,readSeenOffers,storeSeenOffers} from '../frontend/driverApp/src/react-app/pages/AvailableOrdersPage/availableOrderPresentation.js';
test('today and tomorrow cross year/day boundaries in all three languages',()=>{
 const now=new Date(2026,11,31,23,55);assert.equal(relativePickupDay('2026-12-31T23:59',now,'uk'),'Сьогодні');assert.equal(relativePickupDay('2027-01-01T10:00',now,'uk'),'Завтра');assert.equal(relativePickupDay('2027-01-01T10:00',now,'cs'),'Zítra');assert.equal(relativePickupDay('2027-01-02T10:00',now,'en'),'');
});
test('distance and duration use numbers only; unknown fields do not invent values',()=>{
 assert.deepEqual(routeMetrics({distanceMeters:20400,durationSeconds:6300,routeMetricsEstimate:true},'uk'),{distance:'20 км',duration:'1 год 45 хв',estimate:true});assert.equal(routeMetrics({},'en').distance,'');assert.equal(routeMetrics({distanceMeters:'20',durationSeconds:-1},'cs').duration,'');
});
test('unread order marker is local, account scoped and idempotent',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};const ids=addSeenOffer([], 'offer');assert.deepEqual(addSeenOffer(ids,'offer'),['offer']);storeSeenOffers('driver-a',ids,storage);assert.deepEqual(readSeenOffers('driver-a',storage),ids);assert.deepEqual(readSeenOffers('driver-b',storage),[]);
});
