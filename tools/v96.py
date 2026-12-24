# V96: 万 / 亿, stocks and metals, marks and leaderboard on the phone, the download (/tmp/d0.zip stands in for the server's file).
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
    Z=open('/tmp/d0.zip','rb').read()
    for n,vp,sc in(('ipad13',(1366,1024),(1024,1366)),('ipad11',(1180,820),(820,1180)),('phone',(440,956),(440,956))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True,timezone_id='America/Toronto',accept_downloads=True);cx.route('**/*',lambda r:r.fulfill(status=200,body=Z,headers={'Content-Disposition':'attachment; filename="liquidations-2026-12-24.zip"','Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Content-Disposition'}) if '/status?d=' in r.request.url else r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9189/');pg.wait_for_timeout(9000)
      ok(n+' numbers',pg.evaluate("[189.95,3400,29123,361000,8.9e6,3.61e7,1.05e8,-40.85e6,0,999.999,9999.6].map(compactNum).join(' ')")=='189.95 3400 2.91万 36.1万 890万 3610万 1.05亿 -4085万 0 1000 1万',pg.evaluate("[189.95,3400,29123,361000,8.9e6,3.61e7,1.05e8,-40.85e6,0,999.999,9999.6].map(compactNum).join(' ')"));left=pg.evaluate("document.body.innerText.match(/[$ ]?[\\d.]+[KMB]\\b/g)");ok(n+' no K or M left on the home page',not left,left)
      if n=='phone':
        pg.click('.phone-nav [data-tab=liq]');pg.wait_for_timeout(1500);pg.screenshot(path=W+'/v96_ph_liq.png');pg.click('#board-open');pg.wait_for_timeout(3500);pg.screenshot(path=W+'/v96_ph_board.png');ok('phone board fills the page',pg.evaluate("(()=>{const r=$('liq-board').getBoundingClientRect(),n=$('phone-nav').getBoundingClientRect();return r.width===innerWidth&&Math.abs(r.bottom-n.top)<2&&$('liq-board').scrollWidth<=innerWidth})()"));pg.click('.lb-dl');pg.wait_for_timeout(200);pg.screenshot(path=W+'/v96_ph_dl.png');pg.click('.phone-nav [data-tab=home]');ok('another page closes it',pg.evaluate("$('liq-board').hidden"))
      else:
        pg.click('#board-open');pg.wait_for_timeout(2500);pg.click('.lb-dl');pg.wait_for_timeout(300)
        pg.evaluate("(()=>{navigator.canShare=()=>false})()")
        with pg.expect_download(timeout=15000) as dl:pg.click('[data-dl="0"]')
        ok(n+' download',dl.value.suggested_filename=='liquidations-2026-12-24.zip' and os.path.getsize(dl.value.path())==len(Z));pg.wait_for_timeout(300);pg.screenshot(path=W+f'/v96_{n}_board.png');pg.evaluate("(()=>{Object.defineProperty(navigator,'maxTouchPoints',{value:5,configurable:true});navigator.canShare=()=>true;navigator.share=async o=>{window.shared=o.files[0].name+o.files[0].size}})()");pg.click('[data-dl="1"]');pg.wait_for_timeout(1500);pg.click('[data-dl=save]');pg.wait_for_timeout(300);ok(n+' share sheet',pg.evaluate("window.shared")=='liquidations-2026-12-24.zip'+str(len(Z)),pg.evaluate("document.querySelector('.lb-dlbox p').textContent"));pg.click('.lb-x')
      for c in('nvda','xau','mu','btc'):
        pg.evaluate("c=>{closeTradingChart();coinIv[c]='15m';openTileChart(c);const p=livePanels[0];p.room=.38}",c);pg.wait_for_timeout(5000);print(n,c,pg.evaluate("(()=>{const c=livePanels[0],d=MARKS.data.get(markCoin(c));drawLive(c);return [d?.none,d?.liq?.length,d?.stops?.length,document.querySelector('[data-mk=liq]').className]})()"));pg.screenshot(path=W+f'/v96_{n}_{c}.png')
      if n=='phone':
        pg.click('.ph-mk [data-mk=st]');pg.wait_for_timeout(300);pg.screenshot(path=W+'/v96_ph_menu.png');pg.click('.ph-mk [data-k=bos]');pg.click('.ph-mk [data-k=fvg]');pg.click('.ph-tf button:nth-child(4)');pg.wait_for_timeout(3000);pg.screenshot(path=W+'/v96_ph_st.png');ok('phone keeps its own switches',pg.evaluate("safeStorage.get('dk_marks')")is None,pg.evaluate("safeStorage.get('dk_marks_ph')"));pg.click('.ph-mk [data-mk=liq]');ok('off',pg.evaluate("!MARKS.on.liq"))
      print(n,'errors',er);cx.close()
    b.close()
finally:P.terminate();E.terminate()
