// Notifications only. No fetch handler: pages and data are never cached or intercepted here.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let d={};try{d=e.data.json();}catch{}
 e.waitUntil(self.registration.showNotification(d.title||'DK Quant',{body:d.body||'',tag:d.tag||'dk',renotify:true,icon:'icon-192.png',data:{c:d.c||''}}));});
self.addEventListener('notificationclick',e=>{e.notification.close();const c=e.notification.data?.c||'';
 e.waitUntil((async()=>{const w=(await self.clients.matchAll({type:'window',includeUncontrolled:true}))[0];
  if(w){try{await w.focus();}catch{}w.postMessage({open:c});return;}
  await self.clients.openWindow('./'+(c?'#c='+c:''));})());});
