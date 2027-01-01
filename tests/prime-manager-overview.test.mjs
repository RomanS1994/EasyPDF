import test from 'node:test';
import assert from 'node:assert/strict';
import { financialSummaries,filterPeriod,overviewMetrics,monthOptions } from '../frontend/driverApp/src/react-app/pages/PrimeManagerPage/overview.js';
const order=(id,status,price,currency,overrides={})=>({id,status,pickupTime:'2027-01-02T10:00',finance:{currency,grossMinor:price,commissionMinor:price/10,driverNetMinor:price-price/10,settlementStatus:'unbilled',test:false,selfOperated:false,...overrides}});
test('overview keeps operational test trips visible without counting money; separate currencies',()=>{
 const rows=[order('a','assigned',10000,'EUR'),order('b','available',5000,'EUR',{test:true}),order('c','completed',10000,'EUR',{settlementStatus:'paid'}),order('d','completed',2000,'EUR'),order('e','completed',5000,'EUR',{selfOperated:true}),order('f','canceled',10000,'EUR'),order('g','untracked',10000,'EUR'),order('h','completed',10000,'CZK'),{...order('i','completed',10000,'EUR'),pickupTime:'2027-02-01T10:00'}];
 const period=filterPeriod(rows,'2027-01');
 const m=overviewMetrics(period);assert.equal(m.active,2);assert.equal(m.available,1);assert.equal(m.completed,4);assert.equal(m.testCount,1);
 const [czk,eur]=financialSummaries(period);
 assert.equal(czk.currency,'CZK');assert.equal(czk.completedCommissionMinor,1000);
 assert.equal(eur.currency,'EUR');assert.equal(eur.grossMinor,27000);assert.equal(eur.completedGrossMinor,17000);assert.equal(eur.completedCommissionMinor,1200);assert.equal(eur.paidCommissionMinor,1000);assert.equal(eur.dueCommissionMinor,200);assert.equal(eur.completedDriverNetMinor,15800);
 assert.ok(monthOptions(rows).includes('2027-02'));
 assert.deepEqual(financialSummaries([order('test','assigned',1000,'EUR',{test:true})]),[]);
});
