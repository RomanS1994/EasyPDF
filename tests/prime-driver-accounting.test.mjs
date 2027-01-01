import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTaxMonthData } from '../frontend/driverApp/src/react-app/pages/TaxInfoPage/taxInfoData.js';
import { buildTaxMonthReport, createTaxExcelReport } from '../backend/services/tax-reports.js';
import { fetchAllDriverOrders } from '../frontend/driverApp/src/react-app/features/orders/fetchAllDriverOrders.js';
import { isolateSessionReducer, sessionIsolationMiddleware } from '../frontend/driverApp/src/react-app/sessionIsolation.js';
import { configureStore, combineReducers, createSlice } from '@reduxjs/toolkit';

function prime(id, currency='EUR', status='completed', extra={}) {
  const {management={}, ...rest}=extra;
  return {id,userId:'driver',createdByUserId:'owner',source:'prime-transfer',customer:{name:'Synthetic customer'},trip:{time:'2027-01-02T10:00',distance:'15'},totalPrice:'100 EUR',metadata:{primeTransfer:{originalPrice:'100.00 '+currency},primeManagement:{status,assignedDriver:{driverName:'Synthetic Driver',driverPhone:'999999999',vehicle:'Minivan'},...(status==='completed'?{completedAt:'2027-01-02T11:00:00Z'}:{}),...management}},...rest};
}
const legacy={id:'legacy',userId:'driver',source:'manual',customer:{name:'Synthetic customer'},trip:{time:'2027-01-02T10:00',distance:'5'},totalPrice:'120 EUR',metadata:{commission:'20 EUR'}};
const rows=[legacy,prime('eur'),prime('czk','CZK'),prime('usd','USD','assigned'),prime('owner','EUR','completed',{createdByUserId:'driver'}),prime('canceled','EUR','canceled'),prime('test','EUR','completed',{customer:{name:'TEST fixture'}}),prime('missing','EUR','completed',{management:{completedAt:''}}),prime('invalid','EUR','completed',{management:{completedAt:'nonsense'}}),prime('unverified','EUR','assigned',{management:{assignedDriver:null}})];
test('UI and downloaded report agree; separate operational currencies/status, no legacy tax contamination',async()=>{
 const ui=buildTaxMonthData(rows,new Date(2027,0,1));
 const base=buildTaxMonthData([legacy],new Date(2027,0,1));
 const server=await buildTaxMonthReport({$queryRaw:async()=>rows},{user:{id:'driver',name:'Synthetic Driver'},month:'2027-01',language:'en'});
 const original=await buildTaxMonthReport({$queryRaw:async()=>[legacy]},{user:{id:'driver',name:'Synthetic Driver'},month:'2027-01',language:'en'});
 assert.deepEqual(server.summary,original.summary);
 assert.equal(ui.totalIncome,base.totalIncome);
 assert.equal(ui.mileageKm,base.mileageKm);
 assert.equal(ui.totalOrders,1);
 assert.deepEqual(ui.primeOperations,server.primeOperations);
 assert.equal(ui.primeOperations.unverifiedCount,1);
 const by=(state,currency)=>ui.primeOperations.rows.find(x=>x.state===state&&x.currency===currency);
 assert.deepEqual(by('completed','EUR'),{state:'completed',currency:'EUR',count:2,grossMinor:20000,commissionMinor:1000,balanceMinor:19000});
 assert.equal(by('completed','CZK').commissionMinor,1000);
 assert.equal(by('planned','USD').balanceMinor,9000);
 assert.equal(by('planned','EUR').count,2);
 const xml=createTaxExcelReport(server).buffer.toString();
 assert.match(xml,/Prime-Transfer/);
 assert.match(xml,/Arithmetic balance/);
 assert.match(xml,/>190.00</);
 assert.match(xml,/not proof of payment/);
});
test('51+ driver records returned in single large page; multi-page and late errors',async()=>{
 const sample=Array.from({length:1051},(_,i)=>({id:String(i)})); let requests=0;
 const result=await fetchAllDriverOrders(async(page,limit)=>{requests++;return {data:{orders:sample.slice((page-1)*limit,page*limit)}}});
 assert.equal(requests,2);assert.equal(result.data.orders.length,1051);
 const simple=await fetchAllDriverOrders(async()=>({data:{orders:sample.slice(0,51)}}));
 assert.equal(simple.data.orders.length,51);
 const failed=await fetchAllDriverOrders(async(page)=>page===1?{data:{orders:sample.slice(0,1000)}}:{error:{status:500}});
 assert.equal(failed.error.status,500);
});
test('atomic cache reset on identity change and logout; same-user token refresh preserved',()=>{
 const auth=(state={user:null},action)=>action.type==='auth/setSession'?{user:action.payload.user}:action.type==='auth/clearSession'?{user:null}:state;
 const privateData=(state='',action)=>action.type==='private/value'?action.payload:state;
 const reducer=isolateSessionReducer(combineReducers({auth,cache:privateData,contract:privateData}),['cache','contract']);
 let cleared=0; const store=configureStore({reducer,middleware:getDefault=>getDefault().prepend(sessionIsolationMiddleware(()=>({type:'api/reset'}),()=>cleared++))});
 const login=id=>store.dispatch({type:'auth/setSession',payload:{user:{id}}});
 login('A'); store.dispatch({type:'private/value',payload:'secret A'}); const before=cleared;
 login('A'); assert.equal(store.getState().cache,'secret A');assert.equal(cleared,before);
 login('B');assert.equal(store.getState().cache,'');assert.equal(store.getState().contract,'');
 store.dispatch({type:'private/value',payload:'secret B'});store.dispatch({type:'auth/clearSession'});assert.equal(store.getState().cache,'');
});

test('Prime history counts only explicit completion; past assigned remains planned and canceled excluded', async()=>{
 const { getHistoryBucket, isOrderCompletedByTime, buildTabCounts }=await import('../frontend/driverApp/src/react-app/pages/HistoryPage/historyUtils.js');
 const past=new Date(Date.now()-86400e3*3).toISOString();
 const today=new Date().toISOString();
 const assigned=prime('past','EUR','assigned',{trip:{time:past}});
 const canceled=prime('c','EUR','canceled',{trip:{time:today}});
 const completed=prime('done','EUR','completed',{trip:{time:today}});
 assert.equal(getHistoryBucket(assigned).bucket,'planned');
 assert.equal(getHistoryBucket(assigned).awaitingCompletion,true);
 assert.equal(isOrderCompletedByTime(assigned),false);
 assert.equal(getHistoryBucket(canceled).bucket,'excluded');
 assert.equal(getHistoryBucket(completed).bucket,'completed');
 assert.deepEqual(buildTabCounts([assigned,canceled,completed]),{today:0,planned:1,completed:1});
});
