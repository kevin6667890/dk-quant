// Set false and deploy this worker to remove only DK's HTML entry and bypass it.
const CACHE_HOME=true;
const HOME=new URL('./',self.registration.scope).href;
const STORE='dk-home:'+HOME;
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 if(!CACHE_HOME)await caches.delete(STORE);
 await self.clients.claim();
})()));

function version(text){
 const title=text.match(/<title>\s*V(\d+)\b[^<]*<\/title>/i);
 return title&&/^\s*<!doctype html>/i.test(text)&&/<body\b/i.test(text)&&
  /<\/script>\s*<\/body>\s*<\/html>\s*$/i.test(text)?Number(title[1]):0;
}
async function readHome(){
 try{return await (await caches.open(STORE)).match(HOME)}catch{return undefined}
}
// Serialize only writes, so a late background fetch cannot undo a newer refresh.
let writing=Promise.resolve();
function store(response,v){
 writing=writing.then(async()=>{
  const c=await caches.open(STORE),old=await c.match(HOME);
  if(old&&version(await old.text())>v)return;
  await c.put(HOME,response);
 }).catch(()=>{});
 return writing;
}
async function network(url,old){
 let r;
 try{
  r=await fetch(url,{cache:'no-store',credentials:'same-origin'});
  if(r.status===200&&!r.redirected&&/^text\/html\b/i.test(r.headers.get('content-type')||'')){
   const v=version(await r.clone().text());
   if(v){await store(r.clone(),v);return r}
  }
 }catch{}
 return old||r||Response.error();
}
self.addEventListener('message',e=>{
 if(e.data?.type!=='dk-home')return;
 e.ports[0]?.postMessage(CACHE_HOME);
 if(CACHE_HOME&&e.data.seed)e.waitUntil(readHome().then(old=>old||network(HOME)));
});
if(CACHE_HOME)self.addEventListener('fetch',e=>{
 const r=e.request;
 if(r.method!=='GET'||r.headers.has('range'))return;
 const u=new URL(r.url);
 if(u.origin+u.pathname!==HOME&&u.origin+u.pathname!==HOME+'index.html')return;
 if(u.searchParams.has('check'))return;
 const renew=r.headers.get('X-DK-Renew')==='1'&&!u.search;
 if(!renew&&r.mode!=='navigate')return;
 const force=renew||u.searchParams.has('v');
 if(!force&&u.search&&!/^\?\d+$/.test(u.search))return;
 const old=readHome(),fresh=old.then(hit=>network(u.href,hit));
 e.waitUntil(fresh.then(()=>{}));
 e.respondWith(force?fresh:old.then(hit=>hit||fresh));
});
self.addEventListener('push',e=>{let d={};try{d=e.data.json();}catch{}
 e.waitUntil(self.registration.showNotification(d.title||'DK Quant',{body:d.body||'',tag:d.tag||'dk',renotify:true,icon:'icon-192.png',data:{c:d.c||''}}));});
self.addEventListener('notificationclick',e=>{e.notification.close();const c=e.notification.data?.c||'';
 e.waitUntil((async()=>{const w=(await self.clients.matchAll({type:'window',includeUncontrolled:true}))[0];
  if(w){try{await w.focus();}catch{}w.postMessage({open:c});return;}
  await self.clients.openWindow('./'+(c?'#c='+c:''));})());});
