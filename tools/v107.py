# V107: the live price stands out, a book that has stopped says so, settings in groups, the width bar can be grabbed.
# python3 tools/v107.py   (PLAYWRIGHT_BROWSERS_PATH as usual)
import os,sys,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
JS=r'''()=>{const T=Date.now(),real=Date.now.bind(Date);window.off=0;Date.now=()=>real()+off;window.words=[];const F=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){words.push([String(t),String(this.fillStyle)]);return F.call(this,t,...a);};
 openTileChart('btc');window.c=livePanels[0];clearTimeout(c.retry);const t0=Math.floor(T/9e5)*9e5;
 window.setup=()=>{c.bars=Array.from({length:260},(_,i)=>{const p=49300+60*Math.sin(i/7)+i*.4;return {t:t0-(259-i)*9e5,o:p,h:p+30,l:p-30,c:p+5,v:10,q:1e5,bq:5e4,event:T};});c.gen=(c.gen||0)+1;c.room=.2;c.latest={p:c.bars.at(-1).c,t:T};};setup();
 window.book=()=>{const at=Date.now(),row=i=>[49350-i*10,1+i,1e5];window.fake={at,b:[0,1,2,3,4].map(i=>[49350-i*10,1+i,1e5]),a:[0,1,2,3,4].map(i=>[49360+i*10,1+i,1e5]),bestBid:49350,bestAsk:49360,};fake.rows={st:10,sb:50,fb:5,fa:5,b:fake.b,a:fake.a};};
 mergedVenueBook=()=>window.fake||null;flowDirect=()=>{};window.stopped=()=>{const e=document.querySelector('.lc-stopped');return e&&!e.hidden?e.textContent:'';};}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('ipad11',820,1180),('phone',440,956),('pc',1600,900)):
      touch=n!='pc';cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script("window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}}");cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);E=pg.evaluate;E(JS);pg.wait_for_timeout(600);E('setup()')
      x=E("(words=[],drawLive(c),words.filter(w=>/^[\\d,.:]+$/.test(w[0])))");price=[w for w in x if w[1]=='#0c0c0c'];ok(n+' live price dark on white, once',len(price)==1,price);ok(n+' averages keep their colour',sum(w[1] in('#78b4ff','#cf93ef','#ffab9b','#c2c7cf','#76d8c2') for w in x)>=4,len(x));ok(n+' time left under it',any(w[1]=='#3a3a3a' for w in x))
      E("book()");pg.wait_for_timeout(500);ok(n+' running book: nothing said',E("stopped()")=='');E("off+=5000");pg.wait_for_timeout(300);ok(n+' five seconds: nothing yet',E("stopped()")=='',E("stopped()"))
      E("off+=3500");pg.wait_for_timeout(300);t=E("stopped()");ok(n+' stopped: how long',t.startswith('停了 ') and t.endswith('秒') and 8<=int(t[3:-2])<=10,t);pg.screenshot(path=f'/tmp/v107_{n}_stop.png')
      E("fake=null;off+=200000");pg.wait_for_timeout(300);ok(n+' gone altogether: minutes',E("stopped()")=='停了 3 分钟',E("stopped()"));E("book()");pg.wait_for_timeout(400);ok(n+' runs again',E("stopped()")=='' and not E("!!document.querySelector('.book-stale')"))
      if n in('ipad13','pc'):
        g=E("(()=>{const r=document.querySelector('.lc-width').getBoundingClientRect(),w=()=>document.querySelector('.lc-chartpair').clientWidth,at=(x,y)=>document.elementFromPoint(x,y)?.className||'';return {x:r.left,m:r.top+r.height/2,hit:[at(r.left-8,r.top+300),at(r.right+9,r.top+300)],top:at(r.left-8,r.top+20),w:w()}})()");ok(n+' width bar: grabbed beside it, not over the buttons','lc-width' in str(g['hit'][0]) and 'lc-width' in str(g['hit'][1]) and 'lc-width' not in str(g['top']),g)
        pg.mouse.move(g['x']-7,g['m']);pg.mouse.down();pg.mouse.move(g['x']-107,g['m'],steps=4);pg.mouse.up();ok(n+' and it moves',80<g['w']-E("document.querySelector('.lc-chartpair').clientWidth")<120)
      E("closeTradingChart()");E("$('settings-open').click()");pg.wait_for_timeout(500)
      x=E("({v:document.querySelector('.set-tools').open,see:$('diag-test').checkVisibility?$('diag-test').checkVisibility():$('diag-test').offsetParent!==null,t:document.querySelector('.settings-box').innerText.replace(/\\s+/g,' ')})");ok(n+' tools folded, old notes gone',not x['v'] and not x['see'] and 'TradingView' not in x['t'],x['t'][:160] if x['see'] else '')
      pg.screenshot(path=f'/tmp/v107_{n}_set.png')
      E("(()=>{const e=$('move-threshold');e.value='0.7';e.dispatchEvent(new Event('change'))})()");ok(n+' threshold kept without the button',E("alertSettings.move===.7&&config.move===.7&&JSON.stringify({...localStorage}).includes('\"move\\\\\":0.7')"),E("config.move"))
      E("document.querySelector('.set-tools summary').click()");pg.wait_for_timeout(200);ok(n+' tools open',E("$('diag-box').textContent.includes('DK Quant V')&&$('diag-test').offsetHeight>0"));
      if n=='phone':
        o=E("[...document.querySelectorAll('.settings-box>*')].filter(e=>e.offsetHeight).sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(e=>e.id||e.textContent.slice(0,6))");ok('phone order',o.index('push-box')<o.index('okx-box')<o.index('symbol-settings')<o.index('settings-save'),o)
      ok(n+' no errors',not er,er[:3]);cx.close()
    b.close()
finally:H.shutdown();print('bad',bad)
sys.exit(1 if bad else 0)
