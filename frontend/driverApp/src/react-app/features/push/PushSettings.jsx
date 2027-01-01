import {useEffect,useState} from 'react';
import {useI18n} from '@shared/app/i18n/useI18n.js';
import {usePushConfigQuery,useSubscribePushMutation,useUnsubscribePushMutation,useTestPushMutation} from './pushApi.js';
import './PushSettings.css';

const strings={
 uk:{title:'Push-сповіщення',desc:'Нові бронювання Prime-Transfer, навіть коли DocTra закрита.',install:'На iPhone відкрий DocTra у Safari → Поділитися → На початковий екран → Відкрити як вебпрограму. Потім відкрий DocTra з іконки.',unsupported:'Цей браузер не підтримує push-сповіщення.',unavailable:'Сервер сповіщень тимчасово недоступний.',checking:'Перевірка підключення…',enable:'Увімкнути сповіщення',disable:'Вимкнути',test:'Тестове сповіщення',enabled:'Сповіщення увімкнено на цьому пристрої.',denied:'Дозволь сповіщення в налаштуваннях iPhone або браузера.',failed:'Не вдалося виконати дію. Спробуй ще раз.',testSent:'Тест відправлено. Перевір центр сповіщень.',disabled:'Сповіщення вимкнено.'},
 en:{title:'Push notifications',desc:'New Prime-Transfer bookings even when DocTra is closed.',install:'On iPhone, open DocTra in Safari → Share → Add to Home Screen → Open as Web App. Then open DocTra from its icon.',unsupported:'This browser does not support push notifications.',unavailable:'Notification server is temporarily unavailable.',checking:'Checking connection…',enable:'Enable notifications',disable:'Disable',test:'Test notification',enabled:'Notifications enabled on this device.',denied:'Allow notifications in iPhone or browser settings.',failed:'Unable to complete the action. Try again.',testSent:'Test sent. Check Notification Centre.',disabled:'Notifications disabled.'},
 cs:{title:'Push oznámení',desc:'Nové objednávky Prime-Transfer i při zavřené aplikaci DocTra.',install:'Na iPhonu otevřete DocTra v Safari → Sdílet → Přidat na plochu → Otevřít jako webovou aplikaci. Pak otevřete DocTra z ikony.',unsupported:'Tento prohlížeč nepodporuje push oznámení.',unavailable:'Server oznámení je dočasně nedostupný.',checking:'Kontrola připojení…',enable:'Zapnout oznámení',disable:'Vypnout',test:'Testovací oznámení',enabled:'Oznámení na tomto zařízení zapnuta.',denied:'Povolte oznámení v nastavení iPhonu nebo prohlížeče.',failed:'Akci se nepodařilo dokončit. Zkuste to znovu.',testSent:'Test odeslán. Zkontrolujte centrum oznámení.',disabled:'Oznámení vypnuta.'}
};
const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const installed=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const supported='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const keyBytes=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),char=>char.charCodeAt(0));
async function getRegistration() {
  await navigator.serviceWorker.register('/doctra-push-sw.js',{scope:'/'});
  return Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Service worker timeout')),15000))]);
}
async function endpointId(endpoint) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint));
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function PushSettings(){
  const {language}=useI18n();
  const t=strings[language]||strings.uk;
  const {data:config,isLoading,isError,refetch}=usePushConfigQuery(undefined,{refetchOnMountOrArgChange:true});
  const [subscribe]=useSubscribePushMutation(),[unsubscribe]=useUnsubscribePushMutation(),[test]=useTestPushMutation();
  const [device,setDevice]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [permission,setPermission]=useState(supported?Notification.permission:'default');
  const [registration,setRegistration]=useState(null);
  const [registrationFailed,setRegistrationFailed]=useState(false);
  useEffect(()=>{
    if(!supported||(ios&&!installed))return;
    let active=true;
    getRegistration().then(async reg=>{
      const sub=await reg.pushManager.getSubscription();
      const id=sub?await endpointId(sub.endpoint):null;
      if(active){setRegistration(reg);setDevice(sub?{sub,id}:null);}
    }).catch(()=>{if(active)setRegistrationFailed(true);});
    return()=>{active=false;};
  },[]);
  const enabled=permission==='granted'&&!!device&&!!config?.deviceIds?.includes(device.id);
  async function enable(){
    setBusy(true);setMessage('');
    try{
      // Direct gesture: ask immediately, before any asynchronous network operation.
      const granted=permission==='granted'?'granted':await Notification.requestPermission();
      setPermission(granted);
      if(granted!=='granted'){setMessage(t.denied);return;}
      const reg=registration||await getRegistration();
      let sub=await reg.pushManager.getSubscription();
      const key=keyBytes(config.publicKey);
      if(sub&&sub.options?.applicationServerKey){
        const prev=new Uint8Array(sub.options.applicationServerKey);
        if(prev.length!==key.length||!prev.every((x,i)=>x===key[i])){await sub.unsubscribe();sub=null;}
      }
      sub=sub||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      const result=await subscribe({subscription:sub.toJSON(),language}).unwrap();
      setDevice({sub,id:result.id});await refetch();setMessage(t.enabled);
    }catch{setMessage(t.failed);}finally{setBusy(false);}
  }
  async function disable(){
    setBusy(true);setMessage('');
    try{
      await unsubscribe({endpoint:device.sub.endpoint}).unwrap();
      await device.sub.unsubscribe();setDevice(null);await refetch();setMessage(t.disabled);
    }catch{setMessage(t.failed);}finally{setBusy(false);}
  }
  async function sendTest(){
    setBusy(true);setMessage('');
    try{await test({endpoint:device.sub.endpoint}).unwrap();setMessage(t.testSent);}
    catch{await refetch();setMessage(t.failed);}finally{setBusy(false);}
  }
  return <section className="screenCard settingsPage-card pushSettings">
    <div className="compactHeader"><h2>{t.title}</h2><p>{t.desc}</p></div>
    {ios&&!installed?<p>{t.install}</p>:!supported?<p>{t.unsupported}</p>:isLoading?<p>{t.checking}</p>:isError||registrationFailed||!config?.enabled?<p>{t.unavailable}</p>:permission==='denied'?<p>{t.denied}</p>:
      <div className="pushSettings-actions">
        {enabled?<><p>{t.enabled}</p><button type="button" className="pushSettings-primary" disabled={busy} onClick={sendTest}>{t.test}</button><button type="button" className="pushSettings-secondary" disabled={busy} onClick={disable}>{t.disable}</button></>:
          <button type="button" className="pushSettings-primary" disabled={busy||!registration} onClick={enable}>{registration?t.enable:t.checking}</button>}
      </div>}
    {message?<p role="status">{message}</p>:null}
  </section>;
}
