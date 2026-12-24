# V92: empty space right of the candles, passed levels of any size, large liquidations of the exchanges; live data through px.cjs.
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
    for n,vp,sc in(('ipad13',(1366,1024),(1024,1366)),('phone',(440,956),(440,956))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9189/');pg.wait_for_timeout(5000)
      def drag(dx,i=0):
        bx=pg.locator('.lc-main .lc-canvas').nth(i).bounding_box();x,y=bx['x']+bx['width']*.45,bx['y']+bx['height']*.3;pg.mouse.move(x,y);pg.mouse.down()
        for q in range(1,13):pg.mouse.move(x+dx*q/12,y)
        pg.mouse.up();pg.mouse.move(5,5);pg.wait_for_timeout(500)
      st=lambda i=0:pg.evaluate("i=>{const c=livePanels[i];return [c.offset,+(c.room||0).toFixed(2),!!c.tipDraw]}",i)
      pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(4500);ok(n+' starts without space',st()==[0,0,True],st());drag(-pg.evaluate("livePanels[0].canvas.clientWidth")*.3);a=st();ok(n+' dragged left: space, candle still live',a[0]==0 and .25<a[1]<=.5 and a[2],a);pg.wait_for_timeout(1500);pg.screenshot(path=W+f'/v92_{n}.png')
      drag(-900 if n!='phone' else -200);drag(-300);ok(n+' at most half',st()[1]==.5,st());drag(160);b1=st();ok(n+' back a little',0<b1[1]<.5,b1);pg.evaluate("loadLive(livePanels[0],'1h')");pg.wait_for_timeout(3000);ok(n+' kept on another interval',abs(st()[1]-b1[1])<.011,st());pg.reload();pg.wait_for_timeout(6000)
      if not pg.evaluate("livePanels.length"):pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(3500)
      ok(n+' kept after a reload',abs(st()[1]-b1[1])<.011,st());drag(420 if n!='phone' else 380);ok(n+' right: history again',st()[0]>0 and st()[1]==0,st());pg.evaluate("livePanels[0].canvas.dispatchEvent(new MouseEvent('dblclick'))");ok(n+' double tap: live, with the kept space',st()[0]==0 and abs(st()[1]-b1[1])<.011,st())
      if n=='ipad13':
        pg.evaluate("loadLive(livePanels[0],'15m');toggleDualChart()");pg.wait_for_timeout(4500);drag(-150,0);drag(-150,1);print(st(0),st(1))
        pg.evaluate("""()=>{const c=livePanels[0],p=c.bars.at(-1).c,k=v=>Math.round(Math.log(p*v)*2000),mk=(v,amt,s,ven)=>({symbol:'BTCUSDT',base:'BTC',side:s,venue:ven,t:Date.now(),price:p*v,qty:amt/p,amount:amt,uid:'x'+Math.random(),id:String(Math.random())});mlEvent(mk(1.004,820000,'BUY','Binance'));mlEvent(mk(.994,2300000,'SELL','OKX'));mlEvent(mk(.9941,700000,'SELL','Bybit'));mlEvent(mk(1.008,90000,'BUY','OKX'));const d=MARKS.data.get('BTC');d.done=[[Date.now(),k(1.0065),'g',6],[Date.now(),k(1.007),'g',41],[Date.now(),k(1.011),'s',10260],[Date.now(),k(.9915),'g',450]];window.freeze=1;markAsk=()=>{};markMessage=()=>{};drawLive(c)}""");ok('large ones noted',pg.evaluate("bigLiq.filter(x=>String(x.uid)&&x.base==='BTC').length")>=3);pg.wait_for_timeout(300);pg.screenshot(path=W+'/v92_dual.png')
      print(n,'errors',er);cx.close()
    b.close()
finally:P.terminate();E.terminate()
