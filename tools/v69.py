import os,subprocess,time,json,tempfile
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/index.html','w',encoding='utf-8').write(open(R+'/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq"));open(D+'/leaktest.js','w').write(open(R+'/leaktest.js').read())
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','-m','http.server','9175','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1.5)
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1180,'height':820},has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.on('dialog',lambda d:d.accept())
    pg.goto('http://127.0.0.1:9175/');pg.wait_for_timeout(5000);print('normal',pg.evaluate("[dkTest=window.dkTest,livePanels.length]"));pg.evaluate("$('diag-test').click()");pg.wait_for_timeout(3000)
    done=[]
    for i in range(6):
      for _ in range(80):
        s=pg.evaluate("JSON.parse(localStorage.dk_lt)")
        if s.get('start') and s['last']-s['start']>10500:break
        pg.wait_for_timeout(500)
      n=s['n'];c=pg.evaluate("""async()=>{const c=liveChart;let k=0;const o=new MutationObserver(m=>k+=m.length);o.observe(c.host.closest('.lc-work')||document.body,{subtree:true,childList:true,attributes:true,characterData:true});const q=x=>c.host.closest('.live-chart').querySelector(x);const d0=livePanels.map(p=>p.lastDraw);await new Promise(r=>setTimeout(r,1500));o.disconnect();return {muts:k,full:livePanels.map((p,i)=>p.lastDraw!==d0[i]),direct:[HOME.direct,c.direct,ML.direct],view:window.dkTest}}""")
      txt=pg.inner_text('body > div:last-of-type').replace('\n',' ')[:110];print(n,c,txt,flush=True)
      if i==0:pg.screenshot(path=W+'/lt.png')
      # imitate iPadOS ending the page: no unload record
      s['last']=s['start']+int(9.3*60000) if n in('all','tip') else s['start']+int(18.6*60000);s['bye']=n not in('all','tip');s['done']=s['bye'];pg.evaluate("s=>{addEventListener('pagehide',e=>{},true);const f=safeStorage.set;safeStorage.set=(k,v)=>{};localStorage.dk_lt=s}",json.dumps(s));pg.reload();pg.wait_for_timeout(1500)
    pg.wait_for_timeout(1500);print('END',pg.inner_text('body > div:last-of-type').replace('\n',' '),pg.evaluate("window.dkTest"));pg.locator('body > div:last-of-type button').tap();pg.wait_for_timeout(5000);print('back to normal',pg.evaluate("[window.dkTest,HOME.direct,state.btc?.price]"),er);b.close()
finally:P.terminate();E.terminate()
