import os,subprocess,time,json,tempfile
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/s.cjs','w').write(r"""
const http=require('http'),fs=require('fs'),c=require('crypto');const e=c.createECDH('prime256v1');e.setPrivateKey(Buffer.alloc(32,7));const au=Buffer.alloc(16,9),h=(k,d)=>c.createHmac('sha256',k).update(d).digest();global.L=[];
http.createServer((q,r)=>{const u=q.url.split('?')[0];if(q.method==='POST'){const b=[];q.on('data',x=>b.push(x));q.on('end',()=>{const B=Buffer.concat(b),as=B.subarray(21,86),ikm=h(h(au,e.computeSecret(as)),Buffer.concat([Buffer.from('WebPush: info\0'),e.getPublicKey(),as,Buffer.from([1])])),p=h(B.subarray(0,16),ikm),d=c.createDecipheriv('aes-128-gcm',h(p,'Content-Encoding: aes128gcm\0\x01').subarray(0,16),h(p,'Content-Encoding: nonce\0\x01').subarray(0,12));d.setAuthTag(B.subarray(-16));L.push(Buffer.concat([d.update(B.subarray(86,-16)),d.final()]).toString().slice(0,-1));r.writeHead(201).end()});return}
if(u==='/got')return r.end(JSON.stringify(L));if(u==='/keys')return r.end(JSON.stringify([e.getPublicKey().toString('base64url'),au.toString('base64url')]));
const f=u==='/'?'index.html':u.slice(1);try{let t=fs.readFileSync('%s/'+f);if(f==='index.html')t=String(t).replace('wss://52-196-236-117.sslip.io/liq','ws://127.0.0.1:8793/liq');r.setHeader('Content-Type',{html:'text/html',js:'text/javascript',json:'application/json',png:'image/png'}[f.split('.').pop()]);r.end(t)}catch{r.writeHead(404).end()}}).listen(9472);
"""%R)
A=subprocess.Popen(['node',D+'/s.cjs']);X=subprocess.Popen(['python3','/home/claude/tools/soaksrv2.py','1','9132',R+'/index.html'],stderr=subprocess.DEVNULL)
S=subprocess.Popen(['node',R+'/server/liq.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules',PORT='8793',STATE_DIRECTORY=D,ORIGINS='http://127.0.0.1:9472',PUSH_TEST_HOST='127.0.0.1:9472',BINANCE_REST='http://127.0.0.1:9132/x/fapi.binance.com'),stdout=subprocess.DEVNULL);time.sleep(4)
from playwright.sync_api import sync_playwright
STUB="""()=>{}"""
INIT="""(()=>{let k=null,s=null;const enc=b=>Uint8Array.from(atob(b.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
PushManager.prototype.getSubscription=async()=>localStorage.fake?mk(enc(localStorage.fake)):null;const mk=key=>({endpoint:'http://127.0.0.1:9472/sub1',options:{applicationServerKey:key.buffer},toJSON:()=>({keys:{p256dh:K[0],auth:K[1]}}),unsubscribe:async()=>{localStorage.removeItem('fake')}});
let K=JSON.parse(sessionStorage.K||'null');fetch('/keys').then(r=>r.json()).then(x=>{K=x;sessionStorage.K=JSON.stringify(x)});
PushManager.prototype.subscribe=async o=>{localStorage.fake=btoa(String.fromCharCode(...o.applicationServerKey));return mk(o.applicationServerKey)};})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(channel='chromium');cx=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True,permissions=['notifications']);cx.add_init_script(INIT);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
    pg.goto('http://127.0.0.1:9472/');pg.wait_for_timeout(5000);pg.screenshot(path=W+'/ph-home.png')
    pg.evaluate("$('settings-open').click()");pg.wait_for_timeout(500);print(pg.inner_text('#push-box'));pg.locator('[data-on]').click();pg.wait_for_timeout(4500)
    pg.locator('[data-lv-p]').fill('50000');pg.locator('[data-add]').click();pg.wait_for_timeout(300);pg.locator('[data-lv-p]').fill('40000');pg.locator('[data-add]').click();pg.wait_for_timeout(300)
    m=pg.locator('[data-p=main]');m.fill('1.5');m.dispatch_event('change');pg.wait_for_timeout(1500)
    pg.evaluate("$('push-box').previousElementSibling.scrollIntoView()");pg.wait_for_timeout(200);pg.screenshot(path=W+'/ph-set.png')
    print(json.load(open(D+'/push.json'))['subs'][0]['set']);print('received',pg.evaluate("fetch('/got').then(r=>r.json())"))
    cd=cx.new_cdp_session(pg);regs=[];cd.on('ServiceWorker.workerRegistrationUpdated',lambda e:regs.extend(e['registrations']));cd.send('ServiceWorker.enable');pg.wait_for_timeout(500)
    cd.send('ServiceWorker.deliverPushMessage',{'origin':'http://127.0.0.1:9472','registrationId':regs[0]['registrationId'],'data':json.dumps({'title':'BTC 5分钟 −2.21%','body':'现价 45,960','tag':'m','c':'BTCUSDT'})});pg.wait_for_timeout(700)
    print('shown',pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.getNotifications()).then(n=>n.map(x=>[x.title,x.body,x.data]))"))
    sw=cx.service_workers[0];sw.evaluate("async()=>{for(const c of await clients.matchAll({type:'window'}))c.postMessage({open:'BTCUSDT'})}");pg.wait_for_timeout(1500);print('tap -> chart',pg.evaluate("livePanels.map(c=>c.sym)"));pg.screenshot(path=W+'/ph-chart.png')
    pg.goto('about:blank');pg.goto('http://127.0.0.1:9472/#c=ETHUSDT');pg.wait_for_timeout(7000);print('opened from closed',pg.evaluate("[livePanels.map(c=>c.sym),location.hash]"))
    pg.evaluate("$('settings-open').click()");pg.wait_for_timeout(1000);print('kept',pg.locator('[data-p=main]').input_value(),pg.locator('[data-del]').count());pg.evaluate("document.querySelector('[data-off]').click()");pg.wait_for_timeout(800);print('off',len(json.load(open(D+'/push.json'))['subs']),pg.inner_text('#push-box')[:60],er)
    b.close()
finally:
  for q in(A,X,S):q.terminate()
