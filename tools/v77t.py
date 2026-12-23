# V77: live book through the real server (flash, marker, rows, other coin, closing) and the book-only retest. Paths as in v69.py.
import os,subprocess,time,json,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
t=open(R+'/leaktest.js',encoding='utf-8').read();assert 's.only?25:' in t;open(D+'/leaktest.js','w',encoding='utf-8').write(t.replace('s.only?25:','s.only?.2:'))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9177','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
PIX="""async q=>{const v=document.querySelector(q);let out=[];for(let k=0;k<25;k++){await new Promise(r=>setTimeout(r,60));const d=v.getContext('2d').getImageData(v.width-3,0,1,v.height).data;let m=0,solid=0;for(let i=3;i<d.length;i+=4){m=Math.max(m,d[i]<200?d[i]:0);solid+=d[i]>200}out.push([m,solid])}return out}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1180,'height':820},screen={'width':820,'height':1180},device_scale_factor=2,has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.on('dialog',lambda d:d.accept())
    pg.goto('http://127.0.0.1:9177/');pg.wait_for_timeout(4000);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(4000)
    x=pg.evaluate(PIX,'[data-bids] canvas');ok('bars and flashes move',len({v[0] for v in x})>3 and max(v[0] for v in x)>40,sorted({v[0] for v in x})[:12]);ok('marker line drawn',any(v[1]>=2 for v in x))
    ok('no system animations left in the book',pg.evaluate("document.querySelector('.lc-bookpanel').getAnimations({subtree:true}).length")==0)
    g=pg.locator('[data-book-grip]').bounding_box();pg.mouse.move(g['x']+g['width']/2,g['y']+4);pg.mouse.down();pg.mouse.move(g['x']+g['width']/2,g['y']+140,steps=6);pg.mouse.up();pg.wait_for_timeout(1500)
    ok('dragging changes rows',pg.evaluate("bookRows>7&&document.querySelectorAll('[data-bids] .lc-bookrow').length===bookRows&&(v=>Math.abs(v.height/2-v.clientHeight)<1)(document.querySelector('[data-bids] canvas'))"),pg.evaluate('bookRows'));pg.screenshot(path=W+'/v77_ipad.png')
    pg.evaluate("()=>{const s=document.querySelector('[data-chart-symbol]');s.value='eth';s.onchange({target:s})}");pg.wait_for_timeout(3000);ok('other coin',pg.evaluate("document.querySelectorAll('.lc-bookfx').length")==3 and pg.evaluate("document.querySelectorAll('[data-asks] .lc-bookrow').length===bookRows"))
    pg.evaluate("toggleDualChart()");pg.wait_for_timeout(2500);pg.screenshot(path=W+'/v77_dual.png');pg.evaluate("document.querySelector('.lc-close').click()");pg.wait_for_timeout(800);ok('closed',pg.evaluate("document.querySelectorAll('.lc-bookfx').length")==0)
    pg.evaluate("$('diag-retest').click()")
    S=lambda:json.loads(pg.evaluate("localStorage.dk_lt||'{}'"));box=lambda:pg.inner_text('body > div:last-of-type').replace('\n',' ')[:170]
    for _ in range(120):
      pg.wait_for_timeout(500)
      try:
        if S().get('r'):break
      except Exception:pass
    pg.wait_for_timeout(2500);s=S();ok('retest runs the book only and reports',s['r'][0]['n']=='book' and not s['r'][0]['died'] and '通过' in box(),box())
    pg.locator('body > div:last-of-type button').tap();pg.wait_for_timeout(4000);ok('back to normal',S()['on'] is False);print('errors',er);b.close()
finally:P.terminate();E.terminate()
