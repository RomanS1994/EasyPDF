import {normalizeChildSeats} from '../../../contract/components/TripAdditionalInfoModal/additionalInfoUtils.js';

export function readOrderChildSeats(order) {
  // Imported orders prior to this release contain the three counts but no "enabled" flag.
  // Native orders may explicitly turn the option off; respect that setting.
  const source=order?.contractData?.trip?.childSeats ??
    order?.contractData?.childSeats ??
    order?.trip?.childSeats ??
    order?.tripExtras?.childSeats;
  if(!source || typeof source!=='object' || Array.isArray(source)) return {known:false,items:[],total:0};
  const seats=normalizeChildSeats(source);
  const items=seats.enabled?[
    {type:'infant',label:'contract.infantCarrier',count:seats.infant},
    {type:'child',label:'contract.childSeat',count:seats.child},
    {type:'booster',label:'contract.boosterSeat',count:seats.booster},
  ].filter(item=>item.count>0):[];
  return {known:true,items,total:items.reduce((sum,item)=>sum+item.count,0)};
}
