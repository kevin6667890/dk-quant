# P&L on a phone with a status bar, Toronto days, retry of history, other platforms. Paths as in v69.py.
import os,subprocess,time,json,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';T=tempfile.mkdtemp(prefix='st-',dir=W)
t=open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq")
open(T+'/index.html','w',encoding='utf-8').write(t);open(T+'/p.html','w',encoding='utf-8').write(t.replace('env(safe-area-inset-top,0px)','59px').replace('env(safe-area-inset-bottom,0px)','34px').replace('env(safe-area-inset-top)','59px'))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9175','--bind','127.0.0.1','-d',T],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
C=json.dumps(dict(rows=[dict(s='BTC',q=.13,c=60000),dict(s='ETH',q=3,c=2000)],okxQ=dict(BTC=.13,ETH=3),okxDebt=100,debt=100,fx=7,ccy='USD',since=1,archive={},auto=True,cost=dict(BTC=dict(c=60000,q=.13),ETH=dict(c=2000,q=3)),extra={},xdebt=0))
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for name,page,vp in(('phone','p.html',(393,852)),('ipad','index.html',(1180,820))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=vp[0],height=vp[1]),has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url or 'gtimg' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
      pg.goto('http://127.0.0.1:9175/'+page);pg.evaluate("c=>{addEventListener('pagehide',()=>localStorage.dk_quant_personal_pnl_v1=c);localStorage.dk_quant_personal_pnl_v1=c}",C);pg.reload();pg.wait_for_timeout(6000)
      pg.evaluate("$('pnl-open').click()");pg.wait_for_timeout(500);pg.screenshot(path=f'{W}/m_{name}_mini.png');pg.evaluate("$('pm-expand').click()");pg.wait_for_timeout(3500);pg.screenshot(path=f'{W}/m_{name}_full.png')
      day=pg.evaluate("[$('pnl-daily-list').innerText.replace(/\\n/g,' '),$('pnl-chart-start').textContent,document.querySelector('[data-pnl-v=daily]').textContent]");ok(name+' days filled','—' not in day[0],day)
      exp=pg.evaluate("async()=>{const s=marketDay().start,f=async c=>+(await binanceFetch('/fapi/v1/klines?symbol='+c+'USDT&interval=1m&limit=1&startTime='+s))[0][1];return .13*(dkPnl.price('BTC')-await f('BTC'))+3*(dkPnl.price('ETH')-await f('ETH'))}");got=float(pg.evaluate("document.querySelector('[data-pnl-v=daily]').textContent").replace('−','-').replace('$','').replace(',','').replace('+',''));ok(name+' today counts from Toronto midnight',abs(exp-got)<25,[round(exp,2),got])
      pg.evaluate("$('pnl-cal-open').click()");pg.wait_for_timeout(500);pg.screenshot(path=f'{W}/m_{name}_cal.png');ok(name+' calendar',pg.evaluate("document.querySelectorAll('.pc-cell').length")==31 and pg.evaluate("document.querySelector('.pc-cell.today small').textContent")==time.strftime('%-d',time.localtime()));pg.locator('#pc-close').tap()
      pg.evaluate("document.querySelector('#pnl-dialog').scrollTop=600");pg.wait_for_timeout(200)
      if name=='phone':r=pg.evaluate("(()=>{const r=$('pnl-close').getBoundingClientRect();return [r.top,r.bottom,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===$('pnl-close')]})()");ok('close button below the status bar, also when scrolled',r[0]>=59 and r[2],r)
      pg.evaluate("$('pnl-edit').click()");pg.evaluate("$('pnl-other').click()");ok(name+' other platforms can be opened',pg.evaluate("$('pnl-debt-input').offsetWidth>0"))
      pg.locator('#pnl-close').tap();pg.wait_for_timeout(300);ok(name+' closed',pg.evaluate("$('pnl-modal').hidden"))
      if name=='ipad':
        pg.evaluate("()=>{const f=binanceFetch;let k=0;window.kk=()=>k;binanceFetch=async(u,t)=>{if(u.includes('klines')&&u.includes('limit=500')&&k++<1)throw Error('x');return f(u,t)};openTileChart('btc')}");pg.wait_for_timeout(2500);n0=pg.evaluate("livePanels[0].bars.length");pg.wait_for_timeout(6500);n1=pg.evaluate("livePanels[0].bars.length");ok('history is asked for again',n0<5 and n1>=499,[n0,n1])
      print('errors',er);cx.close()
    b.close()
finally:P.terminate();E.terminate()
