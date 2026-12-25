# V99: the whole server with invented Hyperliquid files, and the leaderboard on iPad, phone and computer. Needs lz4 and ws (NODE_PATH).
# python3 tools/v99.py <node 18> <old index.html, to compare the layouts>
import gzip,os,sys,subprocess,time,tempfile,json,urllib.request
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));N=sys.argv[1];D=tempfile.mkdtemp(prefix='v99-');os.makedirs(D+'/st/liq')
def page(src,out):open(D+'/'+out,'w',encoding='utf-8').write(open(src,encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
page(R+'/index.html','new.html');page(sys.argv[2],'old.html')
S3=r'''const http=require('http'),{execFileSync}=require('child_process'),c={};http.createServer((q,r)=>{const m=/hourly\/(\d{4})(\d\d)(\d\d)\/(\d+)\.lz4/.exec(q.url),t=Date.UTC(m[1],m[2]-1,m[3],m[4]);if(Date.now()<t+2*36e5){r.writeHead(403);return r.end();}
const f=(n,u,coin,side,sz,px,l)=>[u,{coin,px:''+px,sz:''+sz,side,time:t+n,startPosition:'9',...(l?{liquidation:{liquidatedUser:u,markPx:''+px,method:'market'}}:{})}];
const b=c[t]||=execFileSync('lz4',['-c'],{input:JSON.stringify({events:[f(1e5,'0xaa','BTC','A',21,49000,1),f(1.01e5,'0xab','BTC','B',900,49000),f(2e5,'0xac','xyz:GOLD','B',100,4000,1),f(3e5,'0xad','xyz:NVDA','A',900,190,1)]})+'\n'});
r.writeHead(200,{'content-length':b.length,etag:'"'+t+'"','last-modified':new Date(t+2*36e5).toUTCString()});r.end(q.method==='HEAD'?undefined:b);}).listen(8795,'127.0.0.1')'''
now=time.time()*1000;day=lambda t:time.strftime('%Y-%m-%d',time.gmtime(t/1000));t0=now-20*36e5
for k in range(400):
  t=t0+k*18e4*.99;open(D+'/st/liq/'+day(t)+'.jsonl','a').write((json.dumps({'t':t0,'start':30})+'\n' if k==0 else '')+json.dumps([int(t),['Binance','OKX','Bybit','Gate'][k%4],'BTCUSDT','BTC',['SELL','BUY'][k%2],49000,1,49000.0*(1+k%5),0])+'\n')
env=dict(os.environ,PORT='8791',STATE_DIRECTORY=D+'/st',ORIGINS='http://127.0.0.1:9189',DK_AWS=D+'/aws.json',DK_S3='http://127.0.0.1:8795');log=open(D+'/log','w')
# V100: a confirmed liquidation of a watched account, every 5 s from a stand-in for whales.cjs's answer
open(D+'/pre.cjs','w').write("const f=require.resolve('"+R+"/server/whales.cjs'),m=require(f),w=api=>{let n=0;setInterval(()=>api.liq({venue:'Hyperliquid',symbol:'xyz:NVDA',base:'NVDA',side:'SELL',t:Date.now()-900,price:190,qty:1000,amount:190000,id:'w'+n++,part:true}),5000).unref();return m(api);};require.cache[f].exports=Object.assign(w,m);")
P=[subprocess.Popen(['node','-e',S3]),subprocess.Popen([N,'-r',D+'/pre.cjs','--max-old-space-size=400',R+'/server/liq.cjs'],env=env,stdout=log,stderr=log),subprocess.Popen(['python3','-m','http.server','9189','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL)]
st=lambda:json.load(urllib.request.urlopen('http://127.0.0.1:8791/status'));bad=0
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
try:
  time.sleep(20);s=st();ok('without a key the server runs and reads nothing',s['ok'] and s['version']>=31 and not s['hl']['key'] and s['hl']['hours']==0 and not s['hl']['issue'],s['hl'])
  with sync_playwright() as p:
    b=p.webkit.launch();V=(('ipad13',1366,1024,1),('ipad11',820,1180,1),('phone',440,956,1),('pc',1920,1000,0))
    def go(n,w,h,t,f='new.html'):
      cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=1,has_touch=bool(t),is_mobile=bool(t),timezone_id='America/Toronto');pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto('http://127.0.0.1:9189/'+f);pg.wait_for_timeout(3000);return cx,pg,er
    # The small trend lines need Binance; without it they come and go, also between two runs of the same page.
    cx,pg,er=go('ipad13',1366,1024,1);pg.wait_for_timeout(9000);n=pg.evaluate("[...document.querySelectorAll('.liq-row')].filter(e=>/NVDA/.test(e.textContent)&&/Hyperliquid 多/.test(e.textContent)).map(e=>e.textContent.trim())");kept=''.join((gzip.open if f.endswith('.gz') else open)(D+'/st/liq/'+f,'rt').read() for f in os.listdir(D+'/st/liq'));ok('confirmed ones are in the live list, not in the kept history',len(n)>0 and 'Hyperliquid' not in kept and st()['hl']['live']>0,n[:2]);cx.close()
    BOX="[...document.querySelectorAll('body *')].filter(e=>!e.closest('#liq-board,svg,canvas')&&e.offsetParent&&e.id&&!/^(trend|point|hint|chart-from|chart-to|toppct)-/.test(e.id)).map(e=>{const r=e.getBoundingClientRect();return e.id+[r.x,r.y,r.width].map(Math.round)}).join('|')"
    for v in V:
      l=[]
      for f in('old.html','new.html'):cx,pg,er=go(*v,f=f);l.append(pg.evaluate(BOX));cx.close()
      d=[(x,y) for x,y in zip(l[0].split('|'),l[1].split('|')) if x!=y];ok(v[0]+' layout as before',l[0]==l[1],d[:6])
    def board(pg,n,d='0'):
      if n=='phone':pg.click('.phone-nav [data-tab=liq]');pg.wait_for_timeout(500)
      pg.click('#board-open');pg.wait_for_timeout(800);pg.click(f'.lb-tabs [data-d="{d}"]');pg.wait_for_timeout(1500);return pg.evaluate("[document.querySelector('.lb-head small').textContent,document.querySelector('.lb-body').textContent,document.querySelector('#liq-board').scrollWidth-document.querySelector('#liq-board').clientWidth]")
    cx,pg,er=go(*V[0]);x=board(pg,'ipad13');ok('no key: only what was recognised at once, and it says so','只有当场查到的' in x[0] and '总爆仓' in x[1],x[0]);cx.close()
    open(D+'/aws.json','w').write('{"id":"AKIATEST","secret":"x"}')
    for _ in range(30):
      time.sleep(6);s=st()
      if s['hl']['hours']>=6:break
    ok('the key is noticed while running, six hours read',s['hl']['hours']>=6 and s['hl']['key'] and not s['hl']['issue'],s['hl'])
    for v in V:
      cx,pg,er=go(*v)
      for d in('0','7'):
        x=board(pg,v[0],d) if d=='0' else (pg.click('.lb-tabs [data-d="7"]'),pg.wait_for_timeout(1500),pg.evaluate("[document.querySelector('.lb-head small').textContent,document.querySelector('.lb-body').textContent,document.querySelector('#liq-board').scrollWidth-document.querySelector('#liq-board').clientWidth]"))[2]
        ok(v[0]+' '+d,('Hyperliquid 算到' in x[0] and 'XAU' in x[1] or d=='0' and '先放当场查到的' in x[0]) and 'Hyperliquid 是全部' in x[1] and x[2]<=0 and not [e for e in er if 'WebSocket' not in e],(x[0],x[2],'XAU' in x[1],'是全部' in x[1],er[:3]))
      n=pg.evaluate("[...document.querySelectorAll('.lb-row b.ln')].map(e=>[e.textContent,e.scrollWidth,e.clientWidth])");ok(v[0]+' long names fit',len(n)>0 and all(x[1]<=x[2] for x in n),n)
      pg.screenshot(path=D+'/'+v[0]+'.png');cx.close()
    b.close()
  print(open(D+'/log').read()[-600:]);print('shots',D,'bad',bad)
finally:
  for q in P:q.terminate()
sys.exit(1 if bad else 0)
