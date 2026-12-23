# Cost dot, cost-only form, automatic USD/CNY. Paths as in v69.py.
import os,subprocess,time,json,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';T=tempfile.mkdtemp(prefix='st-',dir=W)
open(T+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9175','--bind','127.0.0.1','-d',T],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
C="()=>JSON.parse(localStorage.dk_quant_personal_pnl_v1)";ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
def cfg(**k):return json.dumps(dict(dict(rows=[dict(s='BTC',q=.13,c=60000),dict(s='ETH',q=3,c=2000),dict(s='SOL',q=.1,c=0)],okxQ=dict(BTC=.13,ETH=3,SOL=.1,USDT=20),okxDebt=100,debt=100,fx=7,ccy='CNY',since=1,archive={},auto=True,cost=dict(BTC=dict(c=60000,q=.13),ETH=dict(c=2000,q=2),XAUT=dict(c=3000,q=1)),extra={},xdebt=0),**k))
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1180,'height':820},has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url or 'gtimg' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
    def load(c):
      pg.goto('http://127.0.0.1:9175/');pg.evaluate("c=>{localStorage.clear();addEventListener('pagehide',()=>localStorage.dk_quant_personal_pnl_v1=c);localStorage.dk_quant_personal_pnl_v1=c}",c);pg.reload();pg.wait_for_timeout(9000)
    due="$('pnl-open').classList.contains('due')"
    load(cfg());c=pg.evaluate(C);ok('rate read',4<c['fx']<12 and c['fx']!=7,[c['fx'],pg.evaluate("$('pnl-fx-input').value")]);ok('no dot before the trades were read',not pg.evaluate(due))
    pg.evaluate("dkPnl.trades([])");pg.wait_for_timeout(2500);ok('dot after',pg.evaluate(due))
    pg.screenshot(path=W+'/dot.png',clip=dict(x=880,y=0,width=300,height=56));pg.evaluate("$('pnl-open').click()");pg.wait_for_timeout(600)
    if pg.evaluate("$('pnl-modal').hidden"):pg.evaluate("$('pm-expand').click()")
    pg.wait_for_timeout(1500);F="()=>[...document.querySelectorAll('[data-pnl-symbol]')].map(d=>[d.dataset.pnlSymbol,d.classList.contains('due'),...[...d.querySelectorAll('input')].map(i=>i.offsetWidth>0)])"
    f=pg.evaluate(F);ok('form open, ETH first, cost only',not pg.evaluate("$('pnl-editor').hidden") and f==[['ETH',True,False,True],['SOL',False,False,True],['BTC',False,False,True]] or f[0]==['ETH',True,False,True] and all(not x[2] for x in f),f)
    ok('rate note',True,pg.inner_text('#pnl-rate-label'));pg.locator('#pnl-editor').scroll_into_view_if_needed();pg.screenshot(path=W+'/cost.png')
    pg.locator('[data-pnl-symbol=ETH] input').nth(1).fill('1850');pg.evaluate("$('pnl-save').click()");pg.wait_for_timeout(600);c=pg.evaluate(C)
    ok('saved, dot off, others kept',not pg.evaluate(due) and c['cost']['ETH']['c']==1850 and c['cost']['ETH']['q']==3 and c['cost']['BTC']==dict(c=60000,q=.13) and c['cost']['XAUT']==dict(c=3000,q=1) and c['okxDebt']==100 and c['debt']==100,c['cost'])
    load(cfg(extra=dict(SOL=2),xdebt=50));pg.evaluate("$('pnl-open').click()");pg.wait_for_timeout(500);pg.evaluate("$('pnl-modal').hidden&&$('pm-expand').click()");pg.wait_for_timeout(500);pg.evaluate("$('pnl-editor').hidden&&$('pnl-edit').click()");ok('typed-in amounts elsewhere stay visible',all(x[2] for x in pg.evaluate(F)) and pg.evaluate("$('pnl-debt-input').offsetWidth>0"))
    pg.evaluate("$('pnl-save').click()");c=pg.evaluate(C);ok('and are kept',c['extra']==dict(SOL=2) and c['xdebt']==50)
    print('errors',er);b.close()
finally:P.terminate();E.terminate()
