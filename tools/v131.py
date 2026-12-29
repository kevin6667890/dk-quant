# V131: a flood of liquidations: every frame of the list is full of rows, none of it black.
# python3 tools/v131.py [another page file in the repo's folder]
import os,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v117.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")],'v117','exec'))
F=sys.argv[1] if len(sys.argv)>1 else 'index.html'
FEED="n=>{window.no=window.no||0;for(let i=0;i<n;i++){no++;mlEvent({venue:'Binance',symbol:'MAGMAUSDT',side:no%3?'SELL':'BUY',t:window.tt=(window.tt||Date.now()-20000)+3,price:1+no/1e5,qty:no,amount:100+no*7})}}"
# how much of the list's height no row covers, frame by frame
WATCH="""()=>{const el=document.querySelector('#market-liq [data-ml-rows]'),o=window.hole=[],f=()=>{const b=el.getBoundingClientRect(),l=[...el.querySelectorAll('.liq-row')].map(r=>r.getBoundingClientRect()).filter(r=>r.bottom>b.top&&r.top<b.bottom).sort((x,y)=>x.top-y.top);let at=b.top,gap=0;for(const r of l){if(r.top>at+2)gap+=r.top-at;at=Math.max(at,r.bottom);}if(at<b.bottom-2)gap+=b.bottom-at;o.push([Math.round(performance.now()),Math.round(gap/b.height*100),el.children.length]);window.raf=requestAnimationFrame(f);};f();}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h,t in(('iPad',1366,1024,True),('phone',402,874,True),('PC',1600,900,False)):
      for rate in(10,40,80,150):
        cx,pg,er=page(b,w,h,t,F,dpr=2 if t else 1);E=pg.evaluate
        E("()=>{if(innerWidth<=600)document.querySelector('.phone-nav [data-tab=liq],.phone-nav [data-k=liq]')?.click();else if(document.querySelector('#market-liq').hidden)mlToggle(true);ML.active=true;}");pg.wait_for_timeout(400);E(FEED,60);pg.wait_for_timeout(900);E(WATCH)
        for _ in range(50):E(FEED,max(1,rate//10));pg.wait_for_timeout(100)
        pg.wait_for_timeout(900);x=E("(cancelAnimationFrame(raf),hole)");bad_=[q for q in x if q[1]>10];ms=0
        for i,q in enumerate(x[1:],1):
          if q[1]>10:ms+=q[0]-x[i-1][0]
        ok(f'{n}: {rate} a second, never black',not bad_ and len(x)>60,[len(x),'frames',len(bad_),'black',max(q[1] for q in x),'% at worst',ms,'ms in all']);ok(f'{n}: {rate} a second, fifty rows in the end',x[-1][2]==50,x[-1]);ok(f'{n}: no errors',not er,er[:2]);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
