# V102: VPVR. Invented candles whose volume sits at known prices; nothing from outside gets in.
# python3 tools/v102.py [folder for pictures]
import os,sys,json,math,time,threading,http.server,functools,random,urllib.parse as u
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));OUT=sys.argv[1] if len(sys.argv)>1 else None;bad=0;asked=[];MS={'1m':6e4,'5m':3e5,'15m':9e5,'1h':36e5,'4h':144e5,'1d':864e5,'1w':6048e5};down=[0]
class F(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(F,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def price(t):return 49000+500*math.sin(t/864e5*6)+90*math.sin(t/36e5*3)
def candle(t,ms): # heavy trading between 49,200 and 49,220, thin elsewhere
  n=max(1,int(min(ms,36e5)/6e4));p=[price(t+k*ms/n) for k in range(n+1)];h,l=max(p)+6,min(p)-6;v=sum(400 if 49195<x<49225 else 8 for x in p[:-1])*ms/6e4/n
  return [int(t),str(p[0]),str(h),str(l),str(p[-1]),str(v),int(t+ms-1),str(v*49000),10,str(v/2),'0','0']
def answer(r):
  q=u.urlparse(r.request.url);a={k:v[0] for k,v in u.parse_qs(q.query).items()}
  if not q.path.endswith('/klines'):return r.abort()
  asked.append(a)
  if down[0] and 'startTime' in a:return r.fulfill(status=503,body='x')
  ms=MS[a['interval']];now=time.time()*1000;n=int(a.get('limit',500));t0=math.ceil(int(a['startTime'])/ms)*ms if 'startTime' in a else math.floor(now/ms)*ms-(n-1)*ms;end=min(now,int(a.get('endTime',now)))
  r.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps([candle(t0+k*ms,ms) for k in range(n) if t0+k*ms<=end]))
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
fine=lambda:[a for a in asked if 'startTime' in a and a['symbol']=='BTCUSDT' and a.get('limit')=='1000']
LOOK="(()=>{const v=livePanels[0].vp;return v&&v.b?[v.step,v.n,Math.round(v.poc),Math.round(v.low),Math.round(v.high),v.b.length,v.b.slice(v.i,v.j+1).reduce((a,b)=>a+b,0)/v.b.reduce((a,b)=>a+b,0)]:null})()"
with sync_playwright() as p:
  b=p.webkit.launch()
  def go(w,h,t):
    cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=1,has_touch=bool(t),is_mobile=bool(t),timezone_id='America/Toronto');cx.add_init_script("window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}}");cx.route(lambda x:'127.0.0.1' not in x,lambda r:answer(r) if 'binance' in r.request.url else r.abort())
    pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);return cx,pg,er
  for n,w,h,t in(('ipad13',1366,1024,1),('ipad11',820,1180,1),('pc',1920,1000,0)):
    asked.clear();cx,pg,er=go(w,h,t);E=pg.evaluate;E("coinIv.btc='15m';openTileChart('btc')");pg.wait_for_timeout(3000)
    ok(n+' off at first: nothing asked, nothing drawn',not fine() and E(LOOK) is None and E("document.querySelectorAll('.mk-menu button').length")==6)
    pg.click('.lc-quotehead [data-mk=st]');pg.click('.mk-menu [data-k=vp]');pg.click('.lc-quotehead [data-mk=st]');pg.wait_for_timeout(2500);x=E(LOOK);k=len(fine())
    ok(n+' switched on',x and x[0]=='1m' and x[1]>500 and k<=5,(x,k,'asked'));ok(n+' busiest price is the one made busy',x and abs(x[2]-49210)<20,x and x[2]);ok(n+' 70% between the edges',x and .7<=x[6]<.8 and x[3]<=x[2]<=x[4],x and round(x[6],3))
    ok(n+' button lit, structure not computed',E("[document.querySelector('.lc-quotehead [data-mk=st]').getAttribute('aria-pressed'),markStruct()]")==['true',False])
    words=E("(()=>{const w=[],F=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){w.push(String(t));return F.call(this,t,...a)};drawLive(livePanels[0]);CanvasRenderingContext2D.prototype.fillText=F;return w.filter(x=>/成交最多|70%/.test(x))})()");ok(n+' words',any(q.startswith('成交最多 49,') for q in words),words)
    if OUT:pg.screenshot(path=OUT+f'/{n}.png')
    a=len(asked);E("for(let i=0;i<5;i++)drawLive(livePanels[0])");pg.wait_for_timeout(1200);ok(n+' drawing again asks nothing',len(fine())<=k+1,len(fine())-k)
    k=len(fine());E("(()=>{const c=livePanels[0];let i=0;const t=setInterval(()=>{c.offset=Math.min(200,++i*10);drawLive(c);if(i===20)clearInterval(t)},40)})()");pg.wait_for_timeout(500);m=len(fine());pg.wait_for_timeout(2500);y=E(LOOK);ok(n+' dragging waits until it stops, then counts again',m==k and y!=x and y[1]>500,(y,len(fine())-k))
    ms=E("(()=>{const c=livePanels[0],r=Array.from({length:3000},(_,i)=>[i,49000+i%400,48990+i%400,5]),t=performance.now();for(let i=0;i<20;i++)vpCount(r,80);return (performance.now()-t)/20})()");ok(n+' counting is quick',ms<20,f'{ms:.1f} ms')
    for iv,step in(('1m','1m'),('1h','5m'),('4h','15m'),('1d','1h')):
      E(f"livePanels[0].count=120;loadLive(livePanels[0],'{iv}')");pg.wait_for_timeout(3000);z=E(LOOK);ok(f'{n} {iv}',z and z[0]==step and z[1]<=3000,z and z[:3])
    down[0]=1;E("vpChunks.clear();livePanels[0].vp=null;loadLive(livePanels[0],'15m')");pg.wait_for_timeout(2500);q=E(LOOK);down[0]=0;pg.wait_for_timeout(11500);ok(n+' no answer: the chart goes on, asked again after 10 s',q is None and E(LOOK) is not None)
    if n=='ipad13':
      E("document.querySelector('[data-mode]').click()");pg.wait_for_timeout(4000);ok('two charts, each its own',E("livePanels.length===2&&livePanels.every(c=>c.vp&&c.vp.b)"));OUT and pg.screenshot(path=OUT+'/dual.png')
    E("closeTradingChart();coinIv.nvda='15m';openTileChart('nvda')");pg.wait_for_timeout(2500);ok(n+' no metals, no foreign stocks',E("['XAUUSDT','SKHYNIXUSDT','ZHIPUUSDT','NVDAUSDT','BTCUSDT','SOLUSDT','1000PEPEUSDT'].map(vpCoin)")==[False]*4+[True]*3);ok(n+' no stocks',E("livePanels[0].sym")=='NVDAUSDT' and E(LOOK) is None and not [a for a in asked if a['symbol']=='NVDAUSDT' and a.get('limit')=='1000' and 'startTime' in a])
    E("closeTradingChart();markSet('vp');openTileChart('btc')");k=len(fine());pg.wait_for_timeout(2500);ok(n+' off again',len(fine())==k and E(LOOK) is None);ok(n+' no page errors',not er,er[:2]);cx.close()
  asked.clear();cx,pg,er=go(440,956,1);E=pg.evaluate;E("MARKS.on.vp=true;coinIv.btc='15m';openTileChart('btc')");pg.wait_for_timeout(3000);ok('phone: not in the menu, not drawn, nothing asked',E("document.querySelectorAll('.mk-menu [data-k=vp]').length")==0 and E(LOOK) is None and not fine() and not er,er[:2]);b.close()
print('bad',bad);sys.exit(bad>0)
