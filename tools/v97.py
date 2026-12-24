# V97: errors of the page's own code reach the server once. px.cjs drops the run reports of all tests, so they don't fill the real list.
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
    cx=b.new_context(viewport=dict(width=1366,height=1024),screen=dict(width=1024,height=1366),has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();pg.goto('http://127.0.0.1:9189/');pg.wait_for_timeout(5000)
    pg.evaluate("(()=>{window.sent=[];const w=SV.ws,s=w.send;w.send=function(m){if(m.includes('\"me\"'))sent.push(JSON.parse(m));return s.call(this,m)}})()");base=pg.evaluate("sent.flatMap(m=>m.e||[]).length")
    pg.evaluate("(()=>{for(let i=0;i<20;i++)setTimeout(()=>{noSuchThing.x=1},i);setTimeout(()=>{Promise.reject(Error('late answer'))},30)})()");pg.wait_for_timeout(11000);e=pg.evaluate("sent.flatMap(m=>m.e||[])");ok('page errors are sent once, counted',len(e)<=4 and any('noSuchThing' in x[1] and x[3]>=3 for x in e) and any('late answer' in x[1] for x in e),e);pg.wait_for_timeout(10500);ok('and not again',len(pg.evaluate("sent.flatMap(m=>m.e||[])"))==len(e),pg.evaluate("sent.length"))
    pg.evaluate("(()=>{setTimeout(()=>{throw Error('just before the end')},0)})()");pg.wait_for_timeout(200);ok('kept for the next start',pg.evaluate("localStorage.getItem('dk_errs')||''").find('just before')>0);cx.close()
    b.close()
finally:P.terminate();E.terminate()
