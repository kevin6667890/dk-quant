# Order book type against the panel width: nothing cut off or overlapping, book and tape about the same size, phones unchanged.
import os,subprocess,tempfile,time
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
R='/home/claude/dk-quant';D=tempfile.mkdtemp()
for n,s in(('old',subprocess.run(['git','-C',R,'show','HEAD:index.html'],capture_output=True,text=True).stdout),('new',open(R+'/index.html',encoding='utf-8').read())):open(f'{D}/{n}.html','w',encoding='utf-8').write(s)
S=subprocess.Popen(['python3','-m','http.server','9181','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1)
WS="window.WebSocket=class extends EventTarget{constructor(u){super();this.url=u;this.readyState=0}send(){}close(){}};Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})"
FEED="""([top,q])=>{const c=liveChart;clearInterval(c.panelTimer);window.flowDirect=()=>{};const st=top>1000?50:top>1?1:top/100,side=d=>Array.from({length:bookRows},(_,i)=>{const p=top+d*(i+(d>0?1:0))*st,n=q*(1+i*.37);return [p,n,n*p]});c.direct=false;c.srvMiss=0;c.srvBook={rows:{k:'b'+top,a:side(1),b:side(-1),st,sb:st,fa:9,fb:9},bestBid:top,bestAsk:top+st,at:Date.now()};paintDerivatives(c);
const o={cut:[],fonts:''};for(const r of document.querySelectorAll('[data-asks] .lc-bookrow,[data-bids] .lc-bookrow')){const b=[...r.children].map(e=>{const g=document.createRange();g.selectNodeContents(e);return g.getBoundingClientRect()}),k=r.getBoundingClientRect();if(b[0].right>b[1].left||b[0].left<k.left-.5||b[1].right>k.right+.5||b[2].bottom>k.bottom+1||b[1].top<k.top-1)o.cut.push([...r.children].map(e=>e.textContent).join(' '));if(!o.fonts)o.fonts=[...r.children].map(e=>parseFloat(getComputedStyle(e).fontSize).toFixed(1)).join('/')+' row '+k.height.toFixed(1)}return o}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,vp,sc,drag in(('iPad 13',(1366,1024),(1024,1366),0),('iPad 13 30%',(1366,1024),(1024,1366),80),('iPad 13 wide',(1366,1024),(1024,1366),180),('iPad 13 up',(1024,1366),(1024,1366),0),('iPad 11',(1180,820),(820,1180),0),('split',(375,820),(820,1180),0),('PC',(1440,900),(1440,900),0),('phone',(440,956),(440,956),0),('SE',(375,667),(375,667),0)):
      for v in('old','new'):
        cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True);cx.add_init_script(WS);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();pg.goto(f'http://127.0.0.1:9181/{v}.html');pg.wait_for_timeout(1000);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(700)
        if drag:pg.mouse.move(1015,300);pg.mouse.down();pg.mouse.move(1015-drag,300,steps=6);pg.mouse.up();pg.wait_for_timeout(300)
        o=[pg.evaluate(FEED,x) for x in([47000,622.14],[47000,4622.14],[107000,99.5],[1527,12345.6],[0.00001234,123456789012])];print(f'{n:13}',v,o[0]['fonts'],'long:',o[4]['fonts'],'CUT' if any(x['cut'] for x in o) else 'ok',sum([x['cut'][:1] for x in o],[]));cx.close()
    b.close()
finally:S.terminate()
