import os,subprocess,time
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
R='/home/claude/dk-quant';D='/home/claude/work/phone'
old=subprocess.run(['git','-C',R,'show','HEAD:index.html'],capture_output=True,text=True).stdout;new=open(R+'/index.html',encoding='utf-8').read()
E=[]
for i,t in enumerate((old,new)):
  # frozen data: no server, no exchange; only layout and styles are compared
  open(f'{D}/f{i}.html','w',encoding='utf-8').write(t.replace('<title>V63','<title>V64').replace('wss://52-196','wss://none.52-196'));E.append(subprocess.Popen(['python3','-m','http.server',str(9160+i),'--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL))
time.sleep(1)
SNAP="()=>[...document.querySelectorAll('body *')].filter(e=>!e.closest('script,style,#pnl-modal,.phone-nav,.ph-seg,.ph-top,#diag-retest,.lc-bookfx,[data-book-ratio],#board-open,#liq-board,#liq-board *')).map(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect(),b=getComputedStyle(e,'::before').content;return [e.tagName,e.className?.baseVal??e.className,r.x,r.y,r.width,r.height,c.display,c.order,c.fontSize,c.padding,c.margin,c.position,c.color,b].join('|')})"
with sync_playwright() as p:
  b=p.webkit.launch()
  for n,v,sc in(('iPad 横',(1180,820),(820,1180)),('iPad 竖',(820,1180),(820,1180)),('iPad 13 横',(1366,1024),(1024,1366)),('iPad 分屏窄',(375,820),(820,1180)),('iPad mini 半屏',(560,744),(744,1133)),('电脑',(1440,900),(1440,900)),('电脑窄窗',(500,800),(1920,1080)),('iPhone',(393,852),(393,852))):
    out=[];mm=0
    for i in(0,1):
      cx=b.new_context(viewport={'width':v[0],'height':v[1]},screen={'width':sc[0],'height':sc[1]},has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());cx.add_init_script("window.WebSocket=class extends EventTarget{constructor(u){super();this.url=u;this.readyState=0}send(){}close(){}};Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})");pg=cx.new_page();pg.goto(f'http://127.0.0.1:{9160+i}/f{i}.html');pg.wait_for_timeout(1500)
      a=pg.evaluate(SNAP);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(700);a2=pg.evaluate(SNAP);pg.evaluate("$('settings').classList.add('visible')");out.append((a,a2,pg.evaluate(SNAP)));mm=pg.evaluate("matchMedia('(max-width:600px) and (max-device-width:600px)').matches");cx.close()
    print(n,'phone css on:',mm,'| elements',len(out[0][1]),'| different home/chart/settings',[sum(x!=y for x,y in zip(q,w))+abs(len(q)-len(w)) for q,w in zip(*out)])
  b.close()
[e.terminate() for e in E]
