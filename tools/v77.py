# Order book on canvas (V77) against the CSS version (V76): same frames in, pixels compared settled and mid-animation; then draw cost and layers.
import os,subprocess,io,sys,tempfile,time
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
from PIL import Image,ImageChops
R='/home/claude/dk-quant';D=tempfile.mkdtemp();O='/home/claude/work/srv/'
for n,t in (('old',subprocess.run(['git','-C',R,'show','e854295:index.html'],capture_output=True,text=True).stdout),('new',open(R+'/index.html',encoding='utf-8').read())):open(f'{D}/{n}.html','w',encoding='utf-8').write(t)
S=subprocess.Popen(['python3','-m','http.server','9176','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1)
WS="window.WebSocket=class extends EventTarget{constructor(u){super();this.url=u;this.readyState=0}send(){}close(){}};Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})"
FEED="""([k,far,rows])=>{const c=liveChart;clearInterval(c.panelTimer);window.flowDirect=()=>{};if(rows!==bookRows){bookRows=rows;c.bookUI.scroll.style.setProperty('--book-rows',rows)}
 let s=k*7919+13;const R=()=>(s=(s*16807)%2147483647)/2147483647,top=47000+(k>5?50:0),side=d=>Array.from({length:rows},(_,i)=>{let x=k<2?0:0;const q=(k%3===1&&i%2?31.5:40)+R()*600,p=top+d*(i+(d>0?1:0))*50;return [p,q,q*p]});
 c.direct=false;c.srvMiss=0;c.srvBook={rows:{k:'b',a:side(1),b:side(-1),st:50,sb:50,fa:far,fb:far},bestBid:top,bestAsk:top+50,at:Date.now()};paintDerivatives(c)}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for name,vp,sc,dpr in (('iPad',(1180,820),(820,1180),2),('iPad 13',(1366,1024),(1024,1366),2),('split',(375,820),(820,1180),2),('PC',(1440,900),(1440,900),1),('phone',(440,956),(440,956),3)):
      sh={}
      for v in ('old','new'):
        cx=b.new_context(viewport=dict(width=vp[0],height=vp[1]),screen=dict(width=sc[0],height=sc[1]),device_scale_factor=dpr,has_touch=True,is_mobile=True);cx.add_init_script(WS);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
        pg.goto(f'http://127.0.0.1:9176/{v}.html');pg.wait_for_timeout(1200);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(700);box=pg.locator('.lc-bookscroll');sh[v]=[]
        for far,rows in ((7,7),(4,7),(10,10)):
          for k in range(1,9):pg.evaluate(FEED,[k,far,rows]);pg.wait_for_timeout(120)
          pg.wait_for_timeout(700);sh[v].append(Image.open(io.BytesIO(box.screenshot())).convert('RGB'))
        if er:print('ERRORS',v,er)
        if v=='new' and name in('iPad','phone'):
          print(name,'ms per drawn frame',pg.evaluate("""async F=>{const f=eval(F);const p=CanvasRenderingContext2D.prototype,o=p.clearRect;let n=0,t=0;const rq=window.requestAnimationFrame;window.requestAnimationFrame=g=>rq(x=>{const a=performance.now();g(x);const d=performance.now()-a;t+=d;n++});for(let k=1;k<40;k++){f([k%9,7,7]);await new Promise(r=>setTimeout(r,100))}window.requestAnimationFrame=rq;return [+(t/n).toFixed(3),n]}""",FEED))
        cx.close()
      for i,(x,y) in enumerate(zip(sh['old'],sh['new'])):
        d=ImageChops.difference(x,y).convert('L') if x.size==y.size else None
        if d is None:print(name,i,'SIZE',x.size,y.size);continue
        h=d.histogram();print(name,('all rows full','far rows','10 rows')[i],x.size,'pixels off by >2:',sum(h[3:]),'>12:',sum(h[13:]),'max',max(j for j,q in enumerate(h) if q))
      if name in('iPad','phone'):w=[sh['old'][1],sh['new'][1]];c=Image.new('RGB',(w[0].width*2+10,w[0].height),(90,90,90));c.paste(w[0],(0,0));c.paste(w[1],(w[0].width+10,0));c.save(O+f'book_{name}.png')
    b.close()
finally:S.terminate()
