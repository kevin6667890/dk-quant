import os,subprocess,time,sys,re
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
W='/home/claude/work/srv';MIN=float(sys.argv[1]);want=sys.argv[2].split(',')
s=open('/home/claude/dk-quant/index.html',encoding='utf-8').read().replace("wss://52-196-236-117.sslip.io/liq","ws://127.0.0.1:8791/liq");open(W+'/lk.html','w',encoding='utf-8').write(s)
P=subprocess.Popen(['node',W+'/px.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules'));E=subprocess.Popen(['python3','/home/claude/tools/soaksrv2.py','1','9170',W+'/lk.html'],stderr=subprocess.DEVNULL);time.sleep(2)
CSS={'noanim':'*,*::before,*::after{animation:none!important;transition:none!important}'}
def web():
    o={}
    for d in os.listdir('/proc'):
        if d.isdigit():
            try:
                c=open(f'/proc/{d}/cmdline').read()
                if 'WebProcess' in c:o[int(d)]=0
            except OSError:pass
    return set(o)
def mem(p):
    t=open(f'/proc/{p}/smaps_rollup').read();return round((int(re.search(r'Private_Dirty:\s+(\d+)',t)[1]))/1024,1)
try:
  with sync_playwright() as p:
    L=[]
    for n in want:
      a=web();b=p.webkit.launch();pg=b.new_context(viewport={'width':1180,'height':820},device_scale_factor=1,has_touch=True,is_mobile=True).new_page();pg.goto('http://127.0.0.1:9170/');pg.wait_for_timeout(2500)
      if n!='home':
        pg.evaluate("openTileChart('eth')");pg.wait_for_timeout(1500);pg.evaluate("document.querySelector('[data-mode]').click()");pg.wait_for_timeout(1500)
      if n in CSS:pg.add_style_tag(content=CSS[n])
      L.append((n,pg,list(web()-a)));print(n,L[-1][2],pg.evaluate("[livePanels.length,liveChart?.direct,HOME.direct]"),flush=True)
    t0=time.time();k=0
    while time.time()-t0<MIN*60:
      if k%2==0:print(round((time.time()-t0)/60,1),{n:max(mem(q) for q in ps) for n,_,ps in L},flush=True)
      k+=1;L[0][1].wait_for_timeout(15000)
    for n,pg,_ in L:print(n,pg.evaluate("dkProbe.snap()"))
finally:P.terminate();E.terminate()
