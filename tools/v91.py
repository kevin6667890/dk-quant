# V91: sessions (fixed dates), icons, chart bands, prices and results at the levels; live data through px.cjs.
import os,sys,subprocess,time,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9189','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
US=[('2026-12-23T21:00-05:00','night'),('2026-12-24T03:59-05:00','night'),('2026-12-24T04:00-05:00','pre'),('2026-12-24T09:30-05:00','day'),('2026-12-24T13:00-05:00','post'),('2026-12-24T17:00-05:00','shut'),('2026-12-24T21:30-05:00','shut'),('2026-12-25T10:00-05:00','shut'),('2026-12-27T20:59-05:00','shut'),('2026-12-27T21:00-05:00','night'),('2026-12-28T15:59-05:00','day'),('2026-12-28T16:00-05:00','post'),('2026-12-28T20:00-05:00','shut'),('2026-12-31T21:30-05:00','shut'),('2027-01-01T21:30-05:00','shut'),('2027-01-17T21:30-05:00','shut'),('2027-01-18T21:30-05:00','night'),('2027-07-06T09:30-04:00','day'),('2027-07-06T09:00-04:00','pre'),('2026-12-02T22:00-05:00','shut')]
HK=[('2026-12-28T09:00+08:00','pre'),('2026-12-28T09:30+08:00','day'),('2026-12-28T12:00+08:00','lunch'),('2026-12-28T13:00+08:00','day'),('2026-12-28T16:00+08:00','shut'),('2026-12-31T12:30+08:00','shut'),('2027-01-01T10:00+08:00','shut'),('2026-12-26T10:00+08:00','shut')]
fails=[]
_ok=ok
def ok(n,c,*a):
  if not c:fails.append(n)
  _ok(n,c,*a)
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,vp,sc in(('ipad13',(1366,1024),(1024,1366)),('ipad11',(1180,820),(820,1180)),('port',(820,1180),(820,1180)),('phone',(440,956),(440,956))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9189/');pg.wait_for_timeout(9000)
      if n=='ipad13':
        for m,l in(('us',US),('hk',HK)):
          bad=[(t,s,g) for t,s in l if (g:=pg.evaluate("([m,t])=>session(m,Date.parse(t))",[m,t]))!=s];ok(m+' sessions',not bad,bad)
        ok('markets',pg.evaluate("['NVDAUSDT','ZHIPUUSDT','XAUUSDT','BTCUSDT','AAPLUSDT','SAMSUNGUSDT','ANTUSDT','OPENAIUSDT'].map(sesMarket).join()")=='us,hk,gold,,us,,us,');ok('renamed contract followed',pg.evaluate("(()=>{const k=config.symbols.xrp;config.symbols.xrp='ANTHROPICUSDT';applySavedSymbols();const r=map.xrp.binance+' '+map.xrp.name;config.symbols.xrp=k||'XRPUSDT';applySavedSymbols();return r})()")=='ANTUSDT Anthropic · PERP')
      ok(n+' home marks',True,pg.evaluate("[...document.querySelectorAll('.tile .ses')].map(e=>e.closest('.tile').dataset.id+':'+e.dataset.s).join(' ')"));cut=pg.evaluate("[...document.querySelectorAll('.tile .name')].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflow!=='visible').map(e=>e.textContent)");ok(n+' names not cut',not cut,cut);pg.screenshot(path=W+f'/v91_{n}.png')
      if n=='phone':print(n,'errors',er);fails.append(1) if er else None;cx.close();continue
      pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(5000);d=pg.evaluate("(()=>{const d=MARKS.data.get('BTC');return [d.liq.length,d.stops.length,d.done]})()");print(d);pg.screenshot(path=W+f'/v91_{n}_btc.png')
      pg.evaluate("toggleDualChart()");pg.wait_for_timeout(4500);pg.screenshot(path=W+f'/v91_{n}_dual.png')
      if n=='ipad13':
        pg.evaluate("(()=>{const d=MARKS.data.get('BTC'),i=Math.round(Math.log(livePanels[0].bars.at(-1).c*1.006)*2000);d.done=[[Date.now(),i,'s',10260],[Date.now()-60000,i-24,'l',3400]];markAsk=()=>{};drawLive(livePanels[0])})()");pg.wait_for_timeout(300);pg.screenshot(path=W+'/v91_done.png')
        for iv in('15m','1h','1m'):
          pg.evaluate("i=>{if(livePanels.length>1)toggleDualChart();coinIv.nvda=i;closeTradingChart();openTileChart('nvda')}",iv);pg.wait_for_timeout(4000);pg.evaluate("(()=>{const c=livePanels[0];if(c.interval==='15m'){c.manualZoom=true;c.count=128}const t=performance.now();for(let i=0;i<20;i++)drawLive(c);return (performance.now()-t)/20})()");pg.screenshot(path=W+f'/v91_nvda_{iv}.png')
      print(n,'errors',er);fails.append(1) if er else None;cx.close()
    b.close()
finally:P.terminate();E.terminate()
sys.exit(1 if fails else 0)
