# Phone pages at several iPhone sizes, with the status bar and home bar simulated. Paths as in v69.py.
import os,subprocess,time,json,tempfile,sys
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';T=tempfile.mkdtemp(prefix='st-',dir=W)
t=open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq")
for n,top,bot in (('a',62,34),('b',59,34),('c',20,0),('d',0,34)):open(f'{T}/{n}.html','w',encoding='utf-8').write(t.replace('env(safe-area-inset-top,0px)',f'{top}px').replace('env(safe-area-inset-bottom,0px)',f'{bot}px'))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9175','--bind','127.0.0.1','-d',T],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
C=json.dumps(dict(rows=[dict(s='BTC',q=.13,c=60000),dict(s='ETH',q=3,c=1420)],okxQ=dict(BTC=.13,ETH=3,NVDA=1.2),okxDebt=100,debt=100,fx=7,ccy='USD',since=1,archive={},auto=True,cost=dict(BTC=dict(c=60000,q=.13),ETH=dict(c=1420,q=3)),extra={},xdebt=0))
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for name,page,vp in (('17 Pro Max','a',(440,956)),('17','b',(402,874)),('SE','c',(375,667)),('17 Pro Max black bar','d',(440,894))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=vp[0],height=vp[1]),device_scale_factor=2,has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url or 'gtimg' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
      k=name.replace(' ','');shot=lambda n:pg.screenshot(path=f'{W}/ph_{k}_{n}.png')
      pg.goto(f'http://127.0.0.1:9175/{page}.html');pg.wait_for_timeout(6500);shot('home')
      ok(name+' home fits, no sideways scroll',pg.evaluate("[$('grid').scrollHeight-$('grid').clientHeight,document.documentElement.scrollWidth-innerWidth]")[1]<=0,pg.evaluate("[$('grid').scrollHeight-$('grid').clientHeight,$('tile-btc').offsetHeight,document.querySelector('#spark-btc').offsetWidth]"))
      cut=pg.evaluate("[...document.querySelectorAll('.tile')].filter(e=>{const n=e.querySelector('.name').getBoundingClientRect(),s=e.querySelector('.spark').getBoundingClientRect(),p=e.querySelector('.price'),c=e.querySelector('.top-pct').getBoundingClientRect();const r=document.createRange();r.selectNodeContents(p);return r.getBoundingClientRect().left<s.right||c.right>innerWidth}).map(e=>e.id)");ok(name+' no overlaps',not cut,cut)
      tab=lambda t:(pg.locator(f'[data-tab={t}]').last.tap(),pg.wait_for_timeout(900))
      tab('liq');pg.wait_for_timeout(1500);shot('liq');pg.locator('[data-w="240"]').tap();ok(name+' window',pg.evaluate("mlWindow")==240)
      tab('pnl');ok(name+' hint without an account',pg.evaluate("!$('ph-hint').hidden&&!$('pnl-modal').hidden"));shot('pnl0')
      pg.locator('#ph-hint button').tap();pg.wait_for_timeout(600);ok(name+' hint leads to settings',pg.evaluate("$('settings').classList.contains('visible')&&$('pnl-modal').hidden"));shot('set')
      pg.evaluate("$('settings-save').click()");pg.wait_for_timeout(400);ok(name+' saving goes home',pg.evaluate("document.body.dataset.tab")=='home')
      pg.locator('#tile-btc').tap();pg.wait_for_timeout(4500);shot('chart');ok(name+' chart parts',pg.evaluate("(()=>{const w=document.querySelector('.lc-work');return w.scrollHeight<=w.clientHeight+1&&!!document.querySelector('.lc-quotehead .lc-price').textContent.match(/\\d/)})()"),pg.evaluate("[document.querySelector('.lc-canvas').clientHeight,document.querySelector('.lc-side').clientHeight]"))
      pg.locator('.ph-tabs [data-k=tape]').tap();pg.wait_for_timeout(1500);shot('tape');pg.locator('.ph-tabs [data-k=ind]').tap();pg.wait_for_timeout(800);shot('ind')
      pg.locator('.ph-tf [data-k="1h"]').tap();pg.wait_for_timeout(1800);ok(name+' interval',pg.evaluate("livePanels[0].interval+livePanels[0].bars.length")=='1h500')
      pg.evaluate("()=>{const s=document.querySelector('[data-chart-symbol]');s.value='eth';s.onchange({target:s})}");pg.wait_for_timeout(2500);ok(name+' other coin',pg.evaluate("[document.querySelectorAll('.lc-bookquote').length,document.querySelectorAll('.ph-tabs').length,document.querySelectorAll('.ph-tf').length,livePanels[0].sym].join()")=='1,1,1,ETHUSDT')
      pg.locator('.lc-close').tap();pg.wait_for_timeout(500);ok(name+' back',not pg.evaluate("$('chart-modal').classList.contains('visible')"))
      pg.evaluate("c=>{addEventListener('pagehide',()=>localStorage.dk_quant_personal_pnl_v1=c);localStorage.dk_quant_personal_pnl_v1=c}",C);pg.reload();pg.wait_for_timeout(5500);tab('pnl');pg.wait_for_timeout(3000);shot('pnl')
      ok(name+' P&L',pg.evaluate("$('ph-hint').hidden&&/\\d/.test(document.querySelector('[data-pnl-v=eq]').textContent)&&$('pnl-dialog').scrollWidth<=innerWidth"));pg.locator('#pnl-cal-open').tap();pg.wait_for_timeout(500);shot('cal');pg.locator('#pc-close').tap()
      pg.evaluate("showAlert('eth',1,0)");pg.locator('#alert-pop button').tap();pg.wait_for_timeout(1200);ok(name+' alert opens a chart over P&L',pg.evaluate("$('pnl-modal').hidden&&livePanels.length===1"));pg.locator('.lc-close').tap();tab('home')
      print('errors',er,flush=True);cx.close()
      if len(sys.argv)>1:break
    b.close()
finally:P.terminate();E.terminate()
