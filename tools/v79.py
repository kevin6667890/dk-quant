# Tape spacing: nothing cut off at any width, for BTC and for the longest prices and amounts; phones as before.
import os,subprocess,tempfile,time
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
R='/home/claude/dk-quant';D=tempfile.mkdtemp()
for n,s in(('old',subprocess.run(['git','-C',R,'show','HEAD:index.html'],capture_output=True,text=True).stdout),('new',open(R+'/index.html',encoding='utf-8').read())):open(f'{D}/{n}.html','w',encoding='utf-8').write(s)
S=subprocess.Popen(['python3','-m','http.server','9180','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1)
WS="window.WebSocket=class extends EventTarget{constructor(u){super();this.url=u;this.readyState=0}send(){}close(){}};Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})"
JS="""v=>{const el=document.querySelector('.lc-tape');el.innerHTML=[['47,006.5','2.4K'],['47,006.5','123.4K'],['107,006.5','12.3M'],['0.00001234','999.9K'],['3,613.22','5']].map(([p,a])=>`<div class="lc-taperow big" style="color:red">${v==='old'?'<span class="lc-tapesrc">OKX</span>':''}<span class="lc-tapetime">20:48:58</span><span>${p}</span><span>${a}</span></div>`).join('');
return [...el.children].map(r=>{const b=[...r.children].map(e=>{const g=document.createRange();g.selectNodeContents(e);return [g.getBoundingClientRect(),e]});return {h:+r.getBoundingClientRect().height.toFixed(1),font:getComputedStyle(r).fontSize,gaps:b.slice(1).map((x,i)=>Math.round(x[0].left-b[i][0].right)),cut:b.filter(([x,e])=>e.scrollWidth>e.clientWidth+1||x.width>e.getBoundingClientRect().width+.6).map(x=>x[1].textContent)}})}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,vp,sc in(('iPad 13',(1366,1024),(1024,1366)),*[(f'iPad 13 {w}%',(1366,1024),(1024,1366)) for w in (26,30,34,38)],('iPad 13 up',(1024,1366),(1024,1366)),('iPad 11',(1180,820),(820,1180)),('split',(375,820),(820,1180)),('PC',(1440,900),(1440,900)),('PC wide',(1920,1080),(1920,1080)),('phone',(440,956),(440,956))):
      for v in('old','new'):
        cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=2,has_touch=True,is_mobile=True);cx.add_init_script(WS);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();pg.goto(f'http://127.0.0.1:9180/{v}.html');pg.wait_for_timeout(1000);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(700);pg.evaluate("()=>{if(liveChart)clearInterval(liveChart.panelTimer);document.querySelectorAll('.ph-tabs button')[1]?.click()}");pg.wait_for_timeout(300)
        if '%' in n:pg.evaluate("w=>{const s=document.querySelector('.lc-side');s.style.setProperty('width',w+'px','important');s.style.setProperty('flex','none','important');s.style.setProperty('min-width',w+'px','important');s.style.setProperty('max-width','none','important');const p=s.parentElement;if(getComputedStyle(p).display==='grid')p.style.setProperty('grid-template-columns','minmax(0,1fr) auto '+w+'px','important')}",int(n.split()[2][:-1])*13.66);pg.wait_for_timeout(200)
        x=pg.evaluate(JS,v);w=pg.evaluate("document.querySelector('.lc-tape').clientWidth");print(w,end=' ');print(f'{n:11}',v,x[0]['font'],'h',x[0]['h'],'BTC gaps',x[0]['gaps'],'long price',x[3]['gaps'],'CUT' if any(q['cut'] for q in x) else 'ok',sum([q['cut'] for q in x],[]));cx.close()
    b.close()
finally:S.terminate()
