# White-screen test: leaving the page voids the step. Paths as in v69.py.
import os,subprocess,time,json,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"))
t=open(R+'/leaktest.js',encoding='utf-8').read();assert 'Math.max(12,' in t
open(D+'/leaktest.js','w',encoding='utf-8').write(t.replace('Math.max(12,','Math.max(.2,'))  # steps of 12 s after the control
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9175','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1180,'height':820},has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.on('dialog',lambda d:d.accept())
    S=lambda:json.loads(pg.evaluate("localStorage.dk_lt"));box=lambda:pg.inner_text('body > div:last-of-type').replace('\n',' ')[:170]
    def run(ms=5500):
      for _ in range(120):
        s=S()
        if s.get('start') and s['last']-s['start']>=ms:return s
        pg.wait_for_timeout(500)
      raise SystemExit('did not start: '+json.dumps(s))
    hide="v=>{Object.defineProperty(document,'hidden',{value:v,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}"
    # iPadOS ending the page: nothing more is written, then the page loads again
    kill=lambda:(pg.evaluate("()=>{const v=localStorage.dk_lt;addEventListener('pagehide',()=>localStorage.dk_lt=v);document.addEventListener('visibilitychange',()=>localStorage.dk_lt=v)}"),pg.reload(),pg.wait_for_timeout(1500))
    def ok(n,c):print('PASS' if c else 'FAIL',n,'|',box(),flush=True)
    pg.goto('http://127.0.0.1:9175/');pg.wait_for_timeout(5000);pg.evaluate("$('diag-test').click()");pg.wait_for_timeout(1500)
    pg.evaluate(hide,True);s=S();kill();ok('left while preparing, page ended',s['away'] and S()['r']==[] and '作废' in box())
    run();pg.evaluate(hide,True);s=S();pg.wait_for_timeout(6000);ok('left while running',s['away'] and s['start']==0 and S()['start']==0)
    kill();s=S();ok('page ended in the background is not counted',s['r']==[] and s['n']=='all' and '作废' in box())
    s=run();ok('the clock starts from zero again',s['last']-s['start']<12000)
    pg.evaluate(hide,True);pg.wait_for_timeout(500);pg.evaluate(hide,False);pg.wait_for_timeout(2500);s=S();ok('left and came back',s['r']==[] and s['n']=='all' and '作废' in box())
    run();kill();s=S();ok('ended in the foreground is counted',len(s['r'])==1 and s['r'][0]['died'] and s['n']=='book' and '作废' not in box())
    for _ in range(90):
      if len(S()['r'])>1:break
      pg.wait_for_timeout(500)
    pg.wait_for_timeout(1500);s=S();ok('a step that runs to its end is counted',len(s['r'])==2 and not s['r'][1]['died'] and s['n']=='tape' and '作废' not in box())
    pg.locator('body > div:last-of-type button').tap();pg.wait_for_timeout(5000);print('stopped',S()['on'],pg.evaluate("[window.dkTest,HOME.direct,state.btc?.price]"),'errors',er);b.close()
finally:P.terminate();E.terminate()
