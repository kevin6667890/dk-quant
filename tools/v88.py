# Countdown under the live price, on live data (px.cjs): texts, seconds moving on without trades, crosshair, dual, phone.
import os,subprocess,time,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9189','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,vp,sc in(('ipad',(1366,1024),(1024,1366)),('phone',(440,956),(440,956))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9189/');pg.wait_for_timeout(3500);pg.evaluate("openTileChart('btc','1m')");pg.wait_for_timeout(3500)
      if n=='ipad':
        pg.evaluate("toggleDualChart()");pg.wait_for_timeout(3500)
        t0=pg.evaluate("Date.now()/1000");x=pg.evaluate("""()=>{const r={},now=Date.now;for(const [i,s] of Object.entries(chartIntervals)){const b=Math.floor(Date.now()/s)*s;r[i]=barLeft({interval:i,bars:[{t:b}]})}Date.now=()=>1798132000000;for(const [i,t] of [['1m',1798131960000],['4h',1798128000000],['1d',1798070400000],['1w',1797811200000],['1h',1798128000000]])r[i+'!']=barLeft({interval:i,bars:[{t}]});Date.now=now;return r}""");print(x)
        ok('texts',x['1m!']=='00:20' and x['4h!']=='2:53:20' and x['1d!']=='6:53:20' and x['1h!'].startswith('0') or x['1h!']=='00:00',x['1h!'])
        ok('moves without trades',pg.evaluate("""async()=>{const c=livePanels[0];const seen=[];const o=CanvasRenderingContext2D.prototype.fillText;const keep=c.paintCount;CanvasRenderingContext2D.prototype.fillText=function(t){if(this.canvas===c.canvas&&/^\\d+:\\d\\d$/.test(t))seen.push(t);return o.apply(this,arguments)};await new Promise(r=>setTimeout(r,4200));CanvasRenderingContext2D.prototype.fillText=o;return new Set(seen).size}""")>=4)
        bx=pg.locator('.lc-main canvas').first.bounding_box();pg.screenshot(path=W+'/v88_ipad.png');pg.mouse.move(bx['x']+200,bx['y']+150);pg.wait_for_timeout(700);pg.screenshot(path=W+'/v88_cross.png')
      else:pg.screenshot(path=W+'/v88_phone.png')
      print('errors',er);cx.close()
    b.close()
finally:P.terminate();E.terminate()
