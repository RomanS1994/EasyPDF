import {getDateKey} from '../shared/dateUtils.js';

const copy={
  uk:{newOrder:'Нове',today:'Сьогодні',tomorrow:'Завтра',distance:'Відстань',duration:'Час у дорозі',km:'км',hour:'год',minute:'хв',estimate:'Орієнтовно'},
  en:{newOrder:'New',today:'Today',tomorrow:'Tomorrow',distance:'Distance',duration:'Journey time',km:'km',hour:'h',minute:'min',estimate:'Estimated'},
  cs:{newOrder:'Nová',today:'Dnes',tomorrow:'Zítra',distance:'Vzdálenost',duration:'Doba jízdy',km:'km',hour:'h',minute:'min',estimate:'Přibližně'},
};
export const availableOrderCopy=language=>copy[language]||copy.uk;
export function relativePickupDay(value,now,language) {
  const t=availableOrderCopy(language),key=getDateKey(value);
  if(!key)return '';
  if(key===getDateKey(now))return t.today;
  const tomorrow=new Date(now);tomorrow.setDate(tomorrow.getDate()+1);
  return key===getDateKey(tomorrow)?t.tomorrow:'';
}
export function routeMetrics(trip,language) {
  const t=availableOrderCopy(language);
  const distance=trip?.distanceMeters,duration=trip?.durationSeconds;
  const goodDistance=typeof distance==='number'&&Number.isFinite(distance)&&distance>0&&distance<=20_000_000;
  const goodDuration=typeof duration==='number'&&Number.isFinite(duration)&&duration>0&&duration<=604_800;
  const km=distance/1000;
  const fmt=new Intl.NumberFormat(language||'uk',{maximumFractionDigits:km<10?1:0});
  const minutes=goodDuration?Math.max(1,Math.round(duration/60)):0;
  const hours=Math.floor(minutes/60),remaining=minutes%60;
  return {distance:goodDistance?`${fmt.format(km)} ${t.km}`:'',duration:goodDuration?[hours?`${hours} ${t.hour}`:'',remaining?`${remaining} ${t.minute}`:''].filter(Boolean).join(' '):'',estimate:trip?.routeMetricsEstimate===true};
}
const seenKey=userId=>`doctra:seen-available:v1:${userId}`;
const limit=1500;
export function readSeenOffers(userId,storage) {
  if(!userId)return [];
  try {const value=JSON.parse((storage??globalThis.localStorage)?.getItem(seenKey(userId))||'[]');return Array.isArray(value)?value.filter(id=>typeof id==='string').slice(-limit):[];} catch{return [];}
}
export function storeSeenOffers(userId,ids,storage) {
  if(!userId)return;
  try {(storage??globalThis.localStorage)?.setItem(seenKey(userId),JSON.stringify(ids.slice(-limit)));} catch{/* private browsing */}
}
export function addSeenOffer(ids,id) {
  return ids.includes(id)?ids:[...ids,id].slice(-limit);
}
