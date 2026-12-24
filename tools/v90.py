# V90: settings on two devices through a local server (run/ = copy of server/, port 8799, px2.cjs relays 8791).
import os,subprocess,time,tempfile,shutil,json
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W);ST=tempfile.mkdtemp()
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
shutil.rmtree(W+'/run',ignore_errors=True);shutil.copytree(R+'/server',W+'/run')
serve=lambda:subprocess.Popen(['node',W+'/run/liq.cjs'],env=dict(os.environ,STATE_DIRECTORY=ST,PORT='8799',NODE_USE_ENV_PROXY='1'),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
S=serve();time.sleep(5);P=subprocess.Popen(['node',W+'/px2.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9189','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
ALL="()=>({s:Object.fromEntries(assets.filter(a=>a.type==='perp').map(a=>[a.id,a.binance])),m:alertSettings.move,p:$('period').value,l:String(mlWindow),b:bookOff,k:Object.fromEntries(MARK_LIST.map(([k])=>[k,!!MARKS.on[k]])),iv:coinIv})"
def same(a,b,t=9):
  for _ in range(t*2):
    x,y=a.evaluate(ALL),b.evaluate(ALL)
    if x==y:return True
    time.sleep(.5)
  print(json.dumps(x)[:700]);print(json.dumps(y)[:700]);return False
try:
  with sync_playwright() as p:
    b=p.webkit.launch();er=[];pg=[]
    def dev(vp,sc):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());q=cx.new_page();q.on('pageerror',lambda e:er.append(str(e)));q.on('dialog',lambda d:d.accept());q.goto('http://127.0.0.1:9189/');q.wait_for_timeout(5000);return q
    i,h=dev((1366,1024),(1024,1366)),dev((440,956),(440,956))
    seg="()=>{const n={};for(const a of assets)if(a.type==='perp')n[a.id]=a.binance;return n}"
    i.evaluate("()=>{const n={};for(const a of assets)if(a.type==='perp')n[a.id]=a.binance;n.xrp='HYPEUSDT';changeSymbols(n);$('period').value='240';$('period').onchange()}")
    i.click('#settings-open');i.click('#sync-box [data-s=start]');i.wait_for_timeout(2500);ok('started',i.evaluate("$('sync-box').textContent.includes('同步已开启')"));i.click('#sync-box [data-s=code]');i.wait_for_timeout(1000);code=i.evaluate("$('sync-box').textContent.match(/(\\d{3}) (\\d{3})/)?.slice(1).join('')");ok('code',bool(code) and len(code)==6)
    i.locator('#sync-box').scroll_into_view_if_needed();i.screenshot(path=W+'/v90_ipad.png')
    h.click('.phone-nav [data-tab=set]');h.click('#sync-box [data-s=type]');h.fill('#sync-box input','000000' if code!='000000' else '111111');h.click('#sync-box [data-s=join]');h.wait_for_timeout(1200);ok('wrong code refused',h.evaluate("$('sync-box').textContent.includes('不对')"))
    h.fill('#sync-box input',code);h.screenshot(path=W+'/v90_phone1.png');h.click('#sync-box [data-s=join]');ok('phone takes the iPad settings',same(i,h) and h.evaluate("map.xrp.binance")=='HYPEUSDT' and h.evaluate("$('period').value")=='240');h.screenshot(path=W+'/v90_phone2.png')
    h.evaluate("()=>{const n={};for(const a of assets)if(a.type==='perp')n[a.id]=a.binance;n.doge='TSLAUSDT';changeSymbols(n);config.move=alertSettings.move=.7;mlSetWindow($('market-liq'),'day')}");ok('phone -> iPad',same(i,h) and i.evaluate("map.doge.binance")=='TSLAUSDT' and i.evaluate("alertSettings.move")==.7,i.evaluate("document.querySelector('#tile-doge .name')?.textContent"))
    i.click('#settings-close');i.evaluate("()=>{const g=$('grid');g.append(g.firstElementChild);saveCardOrder();markSet('fvg')}");h.wait_for_timeout(2500);o=[q.evaluate("[...$('grid').children].map(e=>e.dataset.id).join()") for q in(i,h)];ok('marks follow, card places do not',same(i,h) and o[0]!=o[1]);h.locator('#symbol-settings .mv button',has_text='置顶').last.click();ok('phone: to the top, iPad unchanged',h.evaluate("$('grid').firstElementChild.dataset.id+'|'+$('symbol-settings').querySelector('input').id")=='eth|symbol-input-eth' and i.evaluate("[...$('grid').children].map(e=>e.dataset.id).join()")==o[0]);h.locator('#symbol-settings').scroll_into_view_if_needed();h.wait_for_timeout(300);h.screenshot(path=W+'/v91_mv.png')
    i.evaluate("openTileChart('btc')");h.evaluate("()=>{document.querySelector('.phone-nav [data-tab=home]').click();openTileChart('btc')}");i.wait_for_timeout(2500);h.locator('.ph-tf button',has_text='4h').click();i.wait_for_timeout(2500);ok('interval live on the iPad',i.evaluate("livePanels[0].interval")=='4h' and same(i,h))
    i.evaluate("()=>{const s=document.querySelector('[data-interval]');s.value='1h';s.onchange()}");h.wait_for_timeout(2500);ok('and back, phone row too',h.evaluate("livePanels[0].interval+document.querySelector('.ph-tf [aria-pressed=true]').textContent")=='1h1h')
    h.evaluate("()=>{const n={};for(const a of assets)if(a.type==='perp')n[a.id]=a.binance;n.btc='LTCUSDT';changeSymbols(n)}");i.wait_for_timeout(3000);ok('coin of an open chart changes',i.evaluate("livePanels[0].sym+livePanels.length+(liveChart.sym)")=='LTCUSDT1LTCUSDT')
    S.terminate();S.wait();h.evaluate("alertSettings.move=config.move=.9;saveConfig()");time.sleep(3);S=serve();t=time.time();ok('change made while the server was away',same(i,h,60) and i.evaluate("alertSettings.move")==.9,round(time.time()-t));h.wait_for_timeout(1500)
    n=[q.evaluate("(()=>{let n=0;const w=SV.ws,s=w.send;w.send=function(m){if(m.includes('\"sync\"'))n++;return s.call(this,m)};return new Promise(r=>setTimeout(()=>{w.send=s;r(n)},6000))})()") for q in(i,h)];ok('quiet when nothing changes',n==[0,0],n)
    h.reload();h.wait_for_timeout(5000);ok('after a reload',same(i,h));st=json.loads(subprocess.run(['curl','-s','localhost:8799/status'],capture_output=True,text=True).stdout);print(st['sync'],oct(os.stat(ST+'/sync.json').st_mode)[-3:] if os.path.exists(ST+'/sync.json') else 'not saved')
    h.evaluate("closeTradingChart();document.querySelector('.phone-nav [data-tab=set]').click()");h.click('#sync-box [data-s=leave]');h.wait_for_timeout(800);h.evaluate("alertSettings.move=2");i.wait_for_timeout(2500);ok('left: no longer follows',i.evaluate("alertSettings.move")==.9);print('errors',er);b.close()
finally:
  for q in(S,P,E):q.terminate()
