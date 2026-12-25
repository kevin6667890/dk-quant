# The "账户" tab with an invented exchange and server: lists, one account, one liquidation, back, refused questions, slow answers after
# closing, and that the page around it stays as it was. python3 tools/accounts.py
import os,json,time,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,'' if c else x,flush=True)
WS="""(()=>{class W extends EventTarget{constructor(u){super();this.url=u;this.readyState=0;this.sent=[];(window.WSs||=[]).push(this)}send(x){this.sent.push(x);window.onSent?.(x)}close(){this.readyState=3}}W.CONNECTING=0;W.OPEN=1;W.CLOSING=2;W.CLOSED=3;window.WebSocket=W})()"""
now=int(time.time()*1000);U='0x'+'ab'*20;D=864e5
def f(ago,side,sz,px,start,pnl=0,fee=0,**k):return dict(coin='BTC',time=int(now-ago*6e4),side=side,sz=str(sz),px=str(px),startPosition=str(start),closedPnl=str(pnl),fee=str(fee),tid=int(ago*10+sz),dir='',**k)
FILLS=[f(300,'B',1,45600,0,0,20),f(274,'B',2,44700,1,0,40),f(235,'A',1,44000,3,-1000,20),f(198,'A',2,43150,2,-3700,40,liquidation=dict(liquidatedUser=U)),f(90,'B',1,43000,0),f(60,'A',1,44000,1,1000)]
hist=lambda n,a,b:[[int(now-n+i*n/20),str(a+(b-a)*i/20)] for i in range(21)];P=lambda n:dict(accountValueHistory=hist(n,20000,15000),pnlHistory=hist(n,0,-5000),vlm='1');state={'refuse':0,'slow':0};asked=[]
def api(route):
  q=route.request
  if q.method=='OPTIONS':return route.fulfill(status=200,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'})
  b=json.loads(q.post_data);t=b['type'];asked.append(t)
  if state['refuse']:state['refuse']-=1;return route.fulfill(status=429,headers={'access-control-allow-origin':'*'},body='')
  if state['slow']:time.sleep(state['slow'])
  x={'portfolio':[[k,P(n)] for k,n in (('day',D),('week',7*D),('month',30*D),('allTime',200*D),('perpDay',D),('perpWeek',7*D),('perpMonth',30*D),('perpAllTime',200*D))],'userFills':FILLS[::-1],'userFillsByTime':FILLS,'userFunding':[dict(time=int(now-250*6e4),delta=dict(type='funding',coin='BTC',usdc='-40'))],'clearinghouseState':dict(marginSummary=dict(accountValue='15000' if 'dex' not in b else '0'),assetPositions=[] if 'dex' in b else [dict(position=dict(coin='BTC',szi='0.5',entryPx='43000',positionValue='22000',unrealizedPnl='500',liquidationPx='42000'))])}[t]
  route.fulfill(status=200,headers={'access-control-allow-origin':'*','content-type':'application/json'},body=json.dumps(x))
def kl(route):
  import urllib.parse as u;q=dict(u.parse_qsl(u.urlparse(route.request.url).query))
  if 'startTime' not in q:return route.abort()
  if q['symbol']!='BTCUSDT':return route.fulfill(status=400,headers={'access-control-allow-origin':'*'},body='{}')
  a=int(q['startTime']);route.fulfill(status=200,headers={'access-control-allow-origin':'*','content-type':'application/json'},body=json.dumps([[a+i*60000,str(100-i*.2),str(100.1-i*.2),str(96 if i==10 else 99.7-i*.2),str(99.8-i*.2),'1000',0,'1000000',1,'1','300000','0'] for i in range(16)]))
SETUP="""()=>{SV.ready=true;SV.ws={readyState:1,send(x){const q=JSON.parse(x);if(q.op!=='traders')return;(window.asks||=[]).push(q);const n=Date.now();if(window.mute)return;
 const u='0x'+'ab'.repeat(20),a=q.a==='list'?{w:q.w,lose:q.lose?true:false,at:n-6e5,done:90,all:167,active:9,n:9,x:Array.from({length:30},(_,i)=>[u.slice(0,-2)+String(10+i),4.4e7,(q.lose?-1:1)*(1.8e7-i*1e5),i?.25:null,i===2?5e10:1e8,.1,i===3?null:'xyz:NVDA',1,3.3e7])}:q.a==='busts'?{upto:n,x:Array.from({length:40},(_,i)=>[i===2?n-864e5:AT,n,'BTC','SELL',85e4-i*1e4,u,i?1:3,i===1?null:4e4-i*1e3])}:{i:q.i,x:[AT,'BTC','SELL',86300,2,u]};setTimeout(()=>dkTraders({k:'traders',a:q.a,...a}),40);}};}"""
BOARD="q=>dkBoard({k:'board',d:0,ready:true,from:Date.now()-4e7,to:Date.now(),first:0,coins:1,all:[3e6,1e6,9],c:[['BTC',3e6,1e6,9]],v:[['Binance',2e6,1e6,5],['Hyperliquid',1e6,0,4]],top:[[AT,'Hyperliquid','BTC',86300,1],[AT,'Bybit','BTC',50000,1],[AT,'Bybit','ODD',4000,0]],hl:null})"
SETUP,BOARD=[x.replace('AT,',str(int(now-198*6e4))+',') for x in (SETUP,BOARD)]
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h,touch in (('iPad 13',1366,1024,1),('iPad 11',1194,834,1),('iPad upright',834,1194,1),('PC',1920,1080,0),('phone',440,956,1),('small phone',375,812,1)):
      cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=bool(touch),is_mobile=bool(touch),timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route('https://api.hyperliquid.xyz/**',api);cx.route('**/fapi/v1/klines*',kl)
      pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);E=pg.evaluate;ph='phone' in n;before=E("JSON.stringify([...document.querySelectorAll('#grid,#market-liq')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}))");loaded=E("!!window.dkAcc");E(SETUP)
      if ph:pg.click('.phone-nav [data-tab=liq]');pg.wait_for_timeout(200)
      pg.click('#board-open');pg.wait_for_timeout(200);E(BOARD);W=lambda ms=500:pg.wait_for_timeout(ms);T=lambda:E("document.querySelector('.lb-body').innerText");over=lambda:E("(()=>{const e=$('liq-board');return e.scrollWidth-e.clientWidth})()")
      ok(f'{n}: nothing of it is loaded before it is wanted',not loaded);pg.click('.lb-tabs [data-d=acc]');W(1500);ph=E("getComputedStyle(document.querySelector('.ac-phone')).display!=='none'");v=lambda s:pg.locator(s).filter(visible=True).count();ok(f'{n}: lists, no sideways scrolling',over()<=0 and v('.ac-r')==(30 if ph else 50) and v('.ac-g')==1,[over(),v('.ac-r'),v('.ac-g')])
      ok(f'{n}: head on one line',E("(()=>{const a=document.querySelector('.lb-head strong').getBoundingClientRect(),b=document.querySelector('.lb-x').getBoundingClientRect();return b.top<a.bottom&&b.right<=innerWidth})()"))
      pg.locator('.ac-cols [data-w=day]').click();W(300);pg.locator('[data-part=lose]').filter(visible=True).click();W(400);ok(f'{n}: the ones who lost, 24 hours','−$1,800万' in T() and E("asks.at(-1).w==='day'||asks.at(-2).w==='day'"),T()[:300])
      if ph:pg.click('[data-part=bust]');W(300)
      ok(f'{n}: what is left',E("document.querySelector('[data-left]').textContent")=='$1.50万');pg.locator('.ac-r:has([data-left])').filter(visible=True).first.click();W(1800);t=T();ok(f'{n}: account',all(x in t for x in ('50%','−$4,860','1 轮','100%','再跌 4.5% 就爆','1.5 倍')),t[:900]);ok(f'{n}: fits',over()<=0,over())
      pg.locator('.ac-o').nth(1).click();W(150);t=E("document.querySelector('.ac-s').innerText").replace('\n',' ');ok(f'{n}: the round of the plan, step by step',all(x in t for x in ('开多 1','加多 2','减仓 1','平仓 2','−$4,700','−$120','−$40','45,000')) and over()<=0,t);pg.click('[data-span=allTime]');pg.click('[data-sort=win]');W(150);ok(f'{n}: sorted by gain','+$1,000' in pg.locator('.ac-o').first.inner_text(),pg.locator('.ac-o').first.inner_text())
      pg.click('[data-back]');W(300);ok(f'{n}: back to the lists',v('.ac-r')>=20)
      pg.click('.lb-tabs [data-d="0"]');W(200);E("document.querySelector('.lb-body').textContent=''");E(BOARD);W(200)
      if pg.locator('.lb-row.t').count():
        pg.locator('.lb-row.t').first.click();W(1800);t=T();ok(f'{n}: a liquidation of Hyperliquid, the real entry','−2.0' in t.replace('-','−') and '主动卖的占 70%' in t and '45,000' in t and '−$4,860' in t and over()<=0,t);pg.locator('.ac-more[data-u]').click();W(1500);ok(f'{n}: into the account','每一轮' in T());pg.click('[data-back]');W(1500);ok(f'{n}: back to it','爆之前 10 分钟' in T(),T()[:200]);pg.click('[data-back]');W(300);E(BOARD);W(200);ok(f'{n}: back to the board',v('.lb-row.t')==3)
        pg.locator('.lb-row.t').nth(1).click();W(900);t=T();ok(f'{n}: another exchange: only an estimate','粗估' in t and '20 倍' in t,t);pg.click('[data-back]');W(200);E(BOARD);W(150);pg.locator('.lb-row.t').nth(2).click();W(900);ok(f'{n}: a coin Binance does not have','币安没有这个币' in T(),T())
      else:ok(f'{n}: rows of the board',False)
      if n in('iPad 13','phone'):
        pg.click('.lb-tabs [data-d=acc]');W(600)
        if ph:pg.click('[data-part=win]');W(400)
        state['refuse']=1;pg.locator('.ac-r').filter(visible=True).first.click();W(8500);ok(f'{n}: refused once, asked again','每一轮' in T(),T()[:200]);state['slow']=.8;pg.click('[data-back]');W(200);pg.locator('.ac-r').filter(visible=True).first.click();W(200);pg.click('.lb-x');W(6000);state['slow']=0;ok(f'{n}: closed while it was being read: stays closed and empty',E("$('liq-board').hidden&&!document.querySelector('.lb-body').children.length"))
        pg.click('#board-open');W(200);E(BOARD);E('mute=1');pg.click('.lb-tabs [data-d=acc]');W(200);E("dkAcc.close()");
      pg.click('.lb-x');W(300)
      if 'phone' in n:pg.click('.phone-nav [data-tab=quotes]') if pg.locator('.phone-nav [data-tab=quotes]').count() else pg.locator('.phone-nav button').first.click();W(300)
      ok(f'{n}: the page around it as before',E("JSON.stringify([...document.querySelectorAll('#grid,#market-liq')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}))")==before);ok(f'{n}: no errors',not er,er);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:600],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
