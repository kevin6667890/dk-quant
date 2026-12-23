# Grey while the exchange is closed; a coin Binance lacks is asked for once. Paths as in v69.py.
import os,subprocess,time,json,tempfile,datetime as D,re
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';T=tempfile.mkdtemp(prefix='st-',dir=W)
open(T+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9175','--bind','127.0.0.1','-d',T],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
u=lambda *a:int(D.datetime(*a,tzinfo=D.timezone.utc).timestamp()*1000)
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1180,'height':820},has_touch=True,is_mobile=True);direct=[]
    at=int(time.time())
    def route(r):
      x=r.request.url
      if '127.0.0.1' in x or 'gtimg' in x:return r.continue_()
      if 'ulist.np' in x:
        cb=re.search('cb=([^&]+)',x)[1];rows=[dict(f2=v,f3=c,f12=k,f13=m,f124=at) for v,c,k,m in((3578.63,-.68,'000001',1),(50100.5,.9,'N225',100),(4100.2,1.2,'KS11',100))]
        return r.fulfill(content_type='text/javascript',body=cb+'('+json.dumps({'data':{'diff':rows}})+')')
      if 'fapi' in x:direct.append(x)
      r.abort()
    cx.route('**/*',route);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
    pg.goto('http://127.0.0.1:9175/');pg.wait_for_timeout(9000)
    for n,k,q,now,want in [
      ('Shanghai open','sh',u(2026,12,23,2,0),u(2026,12,23,2,0),False),('Shanghai lunch','sh',u(2026,12,23,3,30),u(2026,12,23,4,0),True),
      ('Shanghai after close','sh',u(2026,12,23,7,0),u(2026,12,23,7,0),True),('holiday, old quote','sh',u(2026,12,31,7,0),u(2027,1,1,2,0),True),
      ('no quote time','sh',0,u(2026,12,23,2,0),False),('Saturday','ks11',0,u(2026,12,26,2,0),True),('Tokyo open 09:00','n225',u(2026,12,23,0,0),u(2026,12,23,0,0),False),
      ('Tokyo 15:29','n225',u(2026,12,23,6,29),u(2026,12,23,6,29),False),('Tokyo 15:30','n225',u(2026,12,23,6,30),u(2026,12,23,6,30),True),('Seoul noon','ks11',u(2026,12,23,3,0),u(2026,12,23,3,0),False)]:
      g=pg.evaluate("([k,q,n])=>marketShut(k,q,n)",[k,q,now]);print('PASS' if g==want else 'FAIL',n,g)
    look="()=>[...document.querySelectorAll('.idx,.tile')].map(e=>[e.dataset.idx||e.dataset.id,e.classList.contains('shut'),getComputedStyle(e.querySelector('i,.price')).color,e.title]).filter(x=>['sh','n225','ks11','spy','tunnel','btc'].includes(x[0]))"
    print('now',D.datetime.now(D.UTC),pg.evaluate(look));print('tunnel quote',pg.evaluate("new Date(state.tunnel.quoteAt).toISOString()"));pg.screenshot(path=W+'/shut.png')
    pg.evaluate("()=>{marketShut=()=>false;idxRender()}");print('open',pg.evaluate(look))
    print('MNT',pg.evaluate("async()=>{try{await binanceFetch('/fapi/v1/klines?symbol=MNTUSDT&interval=1d&limit=1')}catch(e){return e.message}}"),'direct',direct,'errors',er);b.close()
finally:P.terminate();E.terminate()
