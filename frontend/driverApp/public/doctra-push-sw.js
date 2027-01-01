self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  let data={};
  try{data=event.data?.json()||{};}catch{}
  const url=['/settings','/settings/notifications'].includes(data.url)?'/settings/notifications':data.url==='/available-orders'?'/available-orders':'/orders';
  event.waitUntil(Promise.all([self.registration.showNotification('DocTra',{
    body:typeof data.body==='string'?data.body:'Нове замовлення. Відкрий DocTra.',
    icon:'/shared/assets/doctra-icon.png',
    tag:typeof data.tag==='string'?data.tag:'doctra',
    renotify:false,
    ...(data.silent===true?{silent:true}:{}),
    data:{url}
  }),self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{if(url==='/available-orders')for(const client of clients)client.postMessage({type:'doctra:available-orders'});})]));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const dataPath=event.notification.data?.url;
  const path=['/settings','/settings/notifications'].includes(dataPath)?'/settings/notifications':dataPath==='/available-orders'?'/available-orders':'/orders';
  const url=new URL(path,self.location.origin).href;
  event.waitUntil((async()=>{
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const client=tabs.find(c=>new URL(c.url).origin===self.location.origin&&!new URL(c.url).pathname.startsWith('/admin')&&!new URL(c.url).pathname.startsWith('/dispatcher'));
    if(client){await client.navigate(url);await client.focus();}
    else await self.clients.openWindow(url);
  })());
});
