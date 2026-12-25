# V105: only what is known is said. Chart: closed, reduced by how much, not known. Profit window: a borrowed coin without a price,
# an account that cannot be read. An invented server answers. python3 tools/v105.py   (PLAYWRIGHT_BROWSERS_PATH as usual)
import os,sys,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
WS="window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}}"
JS=r'''()=>{const T=Date.now(),real=Date.now.bind(Date);window.off=0;Date.now=()=>real()+off;
 window.D={loan:[{collateralData:[{ccy:'BTC',amt:'1'}],loanData:[{ccy:'USDT',amt:'10000'}],collateralNotionalUsd:'50000',loanNotionalUsd:'10000',curLTV:'.2',marginCallLTV:'.7',liqLTV:'.8'}],interest:[],funding:[{ccy:'USDT',bal:'1000'}],trading:[{details:[]}],savings:[],staking:[],fills:[],older:[],convert:[],worth:[{totalBal:'41000',details:{}}],config:[{perm:'read_only',ip:'52.196.236.117'}]};
 window.fail={};window.asked=[];dkPnl.lookup=async()=>{};
 SV.ready=true;SV.ws={readyState:1,close(){},send(t){const q=JSON.parse(t);if(q.op==='okx'){asked.push(q.p);setTimeout(()=>dkOkx({i:q.i,d:fail[q.p]?{code:'50001',msg:'x'}:{code:'0',data:D[q.p]}}),5);}}};
 window.quote=()=>{for(const [id,p] of [['btc',50000],['eth',1500]])Object.assign(state[id],{price:p,readAt:Date.now(),error:''});};quote();setInterval(quote,300);
 window.net=()=>({eq:$('pnl-dialog').querySelector('[data-pnl-v=eq]').textContent,debt:$('pnl-dialog').querySelector('[data-pnl-v=debt]').textContent,daily:$('pnl-dialog').querySelector('[data-pnl-v=daily]').textContent,st:$('pnl-status').textContent,note:$('pnl-chart-note').textContent,mini:$('pm-ltv').textContent});
 window.again=async()=>{$('settings-open').click();const b=[...document.querySelectorAll('#okx-box [data-now]')][0];b.click();await new Promise(r=>setTimeout(r,900));$('settings').classList.remove('visible');};}'''
CH=r'''()=>{window.S=p=>Math.round(Math.log(p)*2000);window.words=[];const T=Date.now(),F=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){words.push(String(t));return F.call(this,t,...a);};
 openTileChart('btc');window.c=livePanels[0];clearTimeout(c.retry);markAsk=()=>{};const t0=Math.floor(T/9e5)*9e5;
 window.setup=()=>{c.bars=Array.from({length:120},(_,i)=>{const p=49300+60*Math.sin(i/7);return {t:t0-(119-i)*9e5,o:p,h:p+130,l:p-130,c:p+5,v:10,q:1e5,bq:5e4,event:T};});c.gen=(c.gen||0)+1;c.room=.4;c.bars.at(-1).c=49340;c.latest={p:49340,t:T};};setup();
 window.see=done=>{markMessage({k:'whales',s:'BTC',px:49340,liq:[],stops:[],done:done.map(x=>[Date.now(),S(x[0]),...x.slice(1)])});words=[];drawLive(c);return words.filter(w=>/仓|没了|不明|触发/.test(w)).join(' | ');};}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('ipad11',820,1180),('phone',440,956),('pc',1600,900)):
      touch=n!='pc'
      def fresh():
        cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);return cx,pg,er
      cx,pg,er=fresh();E=pg.evaluate;E(CH);pg.wait_for_timeout(700);E('setup()')
      x=E("see([[49390,'g',2650],[49300,'r',2650,20]])");ok(n+' closed and reduced','已平仓 265万' in x and '减仓 20% 265万' in x and '不明' not in x,x)
      x=E("see([[49390,'u',2650,100],[49280,'u',2650,20]])");ok(n+' unknown','仓位没了 265万' in x and '减仓 20% 265万' in x and x.count('原因不明')==2 and '已平仓' not in x,x);pg.screenshot(path=f'/tmp/v105_{n}_chart.png')
      x=E("see([[49390,'u',980000,98],[49280,'r',990000,99]])");ok(n+' 98% is not gone','减仓 98%' in x and '减仓 99%' in x and '没了' not in x,x)
      x=E("see([[49390,'v',2650]])");ok(n+' order unknown','挂单没了 265万' in x and '触发' not in x,x)
      e1=list(er);cx.close();cx,pg,er=fresh();E=pg.evaluate;E(JS)
      if n=='phone':E("$('ph-pnl')?.click?.()")
      E("dkPnl.page(true)");E("$('settings-open').click()");pg.wait_for_timeout(200)
      for k in('key','secret','pass'):pg.locator(f'#okx-box [data-k={k}]').fill('abc')
      E("document.querySelector('#okx-box form').requestSubmit()");pg.wait_for_timeout(1500);E("$('settings').classList.remove('visible')");pg.wait_for_timeout(900)
      x=E('net()');ok(n+' account read: LIVE','LIVE' in x['st'] and '41,000' in x['eq'],x)
      E("(D.loan[0].loanData=[{ccy:'QQZ',amt:'100'}],D.loan[0].loanNotionalUsd='10000')");E('again()');pg.wait_for_timeout(500);x=E('net()');ok(n+' debt without a quote: what OKX says','LIVE' in x['st'] and '41,000' in x['eq'] and '10,000' in x['debt'],x)
      E("D.loan[0].loanNotionalUsd=''");E('again()');pg.wait_for_timeout(500);x=E('net()');ok(n+' nobody knows its price: no net worth',x['eq']=='—' and x['debt']=='—' and x['daily']=='—' and 'QQZ 没报价' in x['st'] and '先不算' in x['note'],x);pg.screenshot(path=f'/tmp/v105_{n}_debt.png')
      E("(D.loan[0].loanData=[{ccy:'USDT',amt:'10000'}],D.loan[0].loanNotionalUsd='10000')");E('again()');pg.wait_for_timeout(500);x=E('net()');ok(n+' back again','LIVE' in x['st'] and '41,000' in x['eq'],x)
      # 1000 moves from the funding to the trading account while one of them cannot be read
      E("(fail.funding=1,D.trading=[{details:[{ccy:'USDT',eq:'1000'}]}])");E('again()');pg.wait_for_timeout(500);x=E('net()');ok(n+' one part unread: nothing counted twice','41,000' in x['eq'],x)
      E("off=200000");E('again()');pg.wait_for_timeout(500);x=E('net()');ok(n+' and no longer LIVE','LIVE' not in x['st'] and 'OKX 停在' in x['st'] and '停在' in x['mini'],x);pg.screenshot(path=f'/tmp/v105_{n}_late.png')
      if n!='phone':
        E("$('pnl-minimize').click()");pg.wait_for_timeout(700);pg.screenshot(path=f'/tmp/v105_{n}_mini.png')
        E("dkPnl.page(true)")
      E("(fail.funding=0,D.funding=[])")
      for _ in range(6): # a press while it is still asking is not taken
        E('again()');pg.wait_for_timeout(500);x=E('net()')
        if 'LIVE' in x['st']:break
      ok(n+' read again: LIVE','LIVE' in x['st'] and '41,000' in x['eq'],x)
      ok(n+' no errors',not er and not e1,(e1+er)[:3]);cx.close()
    b.close()
finally:H.shutdown();print('bad',bad)
sys.exit(1 if bad else 0)
