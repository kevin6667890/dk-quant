# Tape with thirteen venues: the page against a local server (px2.cjs), or with "live" against the real one (px.cjs).
import os,sys,subprocess,time,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';live='live' in sys.argv;D=tempfile.mkdtemp(prefix='st-',dir=W);env=dict(os.environ,NODE_PATH=W+'/node_modules')
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq").replace("good=String(q.v).split('|').includes('Binance')&&!late" if not live else "\0","good=!late"))
S=[subprocess.Popen(['node',W+('/px.cjs' if live else '/px2.cjs')],env=env),subprocess.Popen(['python3','-m','http.server','9186','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL)]
if not live:S.append(subprocess.Popen(['node',R+'/server/liq.cjs'],env=dict(env,STATE_DIRECTORY=tempfile.mkdtemp(),PORT='8799'),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
time.sleep(12 if not live else 2)
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1366,'height':1024},screen={'width':1024,'height':1366},device_scale_factor=2,has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('http://127.0.0.1:9186/');pg.wait_for_timeout(3500);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(7000)
    print(pg.evaluate("""()=>{const c=liveChart,s={};for(const x of c.tape)s[x.src]=(s[x.src]||0)+1;return {label:document.querySelector('[data-tapesources]').textContent,tip:document.querySelector('[data-tapesources]').title,rate:document.querySelector('[data-taperate]').textContent,direct:!!c.direct,rows:document.querySelectorAll('.lc-taperow').length,ordered:c.tape.every((x,i)=>!i||x.t<=c.tape[i-1].t+1),queue:c.tapeQueue.length}}"""))
    print(pg.evaluate("async()=>{const l=[];for(let i=0;i<40;i++){const a=performance.now();await new Promise(r=>setTimeout(r,100));l.push(performance.now()-a-100)}l.sort((a,b)=>a-b);return 'timer late median '+l[20].toFixed(1)+' max '+l[39].toFixed(1)}"),'errors',er);pg.screenshot(path=W+'/v86.png');b.close()
finally:
  for x in S:x.terminate()
