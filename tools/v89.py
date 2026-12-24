# V89: liquidation bars, stops and structure on live data (px.cjs): buttons, menu, saved choice, sizes, errors; phone unchanged.
import os,subprocess,time,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9189','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
ok=lambda n,c,x='':print('PASS' if c else 'FAIL',n,x,flush=True)
HEAD="()=>livePanels.map(c=>{const h=c.host.querySelector('.lc-quotehead'),r=e=>e.getBoundingClientRect(),v=[...h.querySelectorAll('select,.lc-controls>*')].filter(e=>r(e).width&&!e.matches('.mk-menu')).map(e=>[e.className.split(' ')[0]+(e.dataset.mk||''),Math.round(r(e).left),Math.round(r(e).right)]).sort((a,b)=>a[1]-b[1]);return {over:v.some((x,i)=>i&&x[1]<v[i-1][2]-1),out:v.at(-1)[2]>r(c.host).right+1,v}})"
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,vp,sc in(('ipad13',(1366,1024),(1024,1366)),('ipad11',(1180,820),(820,1180)),('port',(820,1180),(820,1180)),('pc',(1440,900),(1440,900)),('phone',(440,956),(440,956))):
      cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9189/');pg.wait_for_timeout(3500);pg.evaluate("openTileChart('btc','15m')");pg.wait_for_timeout(4500)
      if n=='phone':
        ok('phone: nothing shown or asked',pg.evaluate("[...document.querySelectorAll('.lc-mk,.mk-menu')].every(e=>!e.getClientRects().length)&&!MARKS.data.size"));pg.screenshot(path=W+'/v89_phone.png')
      else:
        x=pg.evaluate(HEAD);ok(n+' single header',not any(q['over'] or q['out'] for q in x),x if any(q['over'] or q['out'] for q in x) else '')
        d=pg.evaluate("[...MARKS.data].map(([k,v])=>[k,v.liq?.length,v.stops?.length,Math.round(v.sig?.length/1024)])");ok(n+' data',d and d[0][1]>20,d)
        if n=='ipad13':
          pg.screenshot(path=W+'/v89_1.png');pg.click('[data-mk=st]')
          for k in('bos','eq','fvg','ob'):pg.click(f'.mk-menu button[data-k={k}]')
          pg.wait_for_timeout(400);pg.screenshot(path=W+'/v89_2.png');pg.click('.mk-menu button[data-k=fib]');pg.touchscreen.tap(400,500);ok('menu closes outside',pg.evaluate("document.querySelector('.mk-menu').hidden"));ok('saved',pg.evaluate("safeStorage.get('dk_marks')"),pg.evaluate("safeStorage.get('dk_marks')"));pg.wait_for_timeout(600);pg.screenshot(path=W+'/v89_3.png')
          print(pg.evaluate("(()=>{const c=livePanels[0],s=markCalc(c);const t=performance.now();for(let i=0;i<20;i++){c.mkKey='';markCalc(c)}const a=(performance.now()-t)/20,u=performance.now();for(let i=0;i<20;i++)drawLive(c);return {calcMs:a.toFixed(2),drawMs:((performance.now()-u)/20).toFixed(2),ev:s.ev.length,fvg:s.fvg.length,eq:s.eq,ob:s.ob}})()"))
        pg.evaluate("toggleDualChart()");pg.wait_for_timeout(4500);x=pg.evaluate(HEAD);ok(n+' dual header',not any(q['over'] or q['out'] for q in x),x if any(q['over'] or q['out'] for q in x) else '')
        pg.screenshot(path=W+f'/v89_{n}_dual.png')
        if n=='ipad13':
          for i in('1m','4h','1w'):
            pg.evaluate("i=>livePanels.forEach(c=>loadLive(c,i))",i);pg.wait_for_timeout(3000);pg.screenshot(path=W+f'/v89_{i}.png')
          pg.evaluate("openTileChart('nvda','15m')");pg.wait_for_timeout(4000);ok('stock greys the button',pg.evaluate("document.querySelector('[data-mk=liq]').classList.contains('none')"))
      print(n,'errors',er);cx.close()
    b.close()
finally:P.terminate();E.terminate()
