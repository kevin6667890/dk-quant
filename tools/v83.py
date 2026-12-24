# Leaderboard on the page, against a local server with made-up history (px2.cjs = px.cjs pointed at 127.0.0.1:8799).
import os,subprocess,time,json,tempfile,random,datetime as dt
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W);ST=tempfile.mkdtemp();os.mkdir(ST+'/liq');random.seed(3)
now=time.time()*1000;L={}
C=['BTC','ETH','SOL','XRP','XAG','DOGE','MU','SNDK','BNB','1000PEPE','ENA','HOME','MARSCOIN','ZIL'];V=['Bybit','Binance','OKX','Gate','Bitget','BitMEX','HTX','Kraken']
for i in range(38000):
  t=int(now-random.random()*22*3.6e6);c=C[min(13,int(random.expovariate(.35)))];v=V[min(7,int(random.expovariate(.7)))]
  L.setdefault(dt.datetime.fromtimestamp(t/1000,dt.timezone.utc).strftime('%Y-%m-%d'),[]).append(json.dumps([t,v,c+'USDT',c,'BUY' if random.random()<.65 else 'SELL',1,1,round(random.lognormvariate(5.6,2.1),2),0]))
f=min(L);L[f].insert(0,json.dumps({'t':int(now-22*3.6e6),'start':14}))
for k,x in L.items():open(f'{ST}/liq/{k}.jsonl','w').write('\n'.join(x)+'\n')
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
env=dict(os.environ,NODE_PATH=W+'/node_modules');A=subprocess.Popen(['node',R+'/server/liq.cjs'],env=dict(env,STATE_DIRECTORY=ST,PORT='8799'),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);P=subprocess.Popen(['node',W+'/px2.cjs'],env=env);E=subprocess.Popen(['python3','-m','http.server','9183','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(3)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
CUT="""()=>[...document.querySelectorAll('.lb-row>*,.lb-sum b')].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='none').map(e=>e.textContent)"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,vp,sc,mob in (('ipad13',(1366,1024),(1024,1366),1),('ipad13up',(1024,1366),(1024,1366),1),('ipad11',(1180,820),(820,1180),1),('split',(375,820),(820,1180),1),('pc',(1440,900),(1440,900),0),('phone',(440,956),(440,956),1)):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=bool(mob),is_mobile=bool(mob));cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9183/');pg.wait_for_timeout(3000)
      if n=='phone':ok('phone: no button',not pg.locator('#board-open').is_visible());cx.close();continue
      over=pg.evaluate("document.documentElement.scrollWidth-innerWidth");pg.locator('#board-open').click();pg.wait_for_timeout(2500)
      q=pg.evaluate("()=>{const a=$('liq-board').getBoundingClientRect(),g=$('grid').getBoundingClientRect();return [Math.abs(a.left-g.left)<1&&Math.abs(a.width-g.width)<1&&Math.abs(a.height-g.height)<1,document.querySelectorAll('.lb-row:not(.h):not(.t)').length,document.querySelectorAll('.lb-row.t').length,$('liq-board').scrollHeight-$('liq-board').clientHeight]}")
      ok(n+' open',q[0] and q[1]==20 and q[2]==8,q);ok(n+' nothing cut off',not pg.evaluate(CUT),pg.evaluate(CUT)[:5]);ok(n+' no sideways scroll',over<=0,over);pg.screenshot(path=f'{W}/lb_{n}.png')
      if n=='ipad13':
        pg.locator('.lb-tabs button').nth(2).click();pg.wait_for_timeout(1500);ok('7 days',pg.locator('.lb-sum').count()==1,pg.inner_text('.lb-head small'));pg.screenshot(path=f'{W}/lb7.png');pg.locator('.lb-tabs button').nth(1).click();pg.wait_for_timeout(1500);ok('yesterday',pg.locator('.lb-sum').count()==1)
        ok('no animations',pg.evaluate("$('liq-board').getAnimations({subtree:true}).length")==0)
        pg.locator('.lb-x').click();ok('closed and emptied',pg.evaluate("$('liq-board').hidden&&!$('liq-board').querySelector('.lb-body').children.length"));pg.locator('#board-open').click();pg.keyboard.press('Escape');ok('Escape closes',pg.evaluate("$('liq-board').hidden"))
      if er:print('ERRORS',n,er)
      cx.close()
    b.close()
finally:
  for x in(A,P,E):x.terminate()
