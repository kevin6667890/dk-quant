# V128: the liquidation list has one movement: all that came within a beat goes in together and the list slides once.
# python3 tools/v128.py
import os
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v117.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")],'v117','exec'))
WATCH="""()=>{const el=document.querySelector('#market-liq [data-ml-rows]'),o=window.seen={frames:[],beats:[],anim:0,over:0};let n=0,last=null;const A=Element.prototype.animate;Element.prototype.animate=function(...a){if(this.classList.contains('liq-row')){o.anim++;if(this.getAnimations().some(x=>!(x instanceof CSSAnimation)&&x.playState==='running'))o.over++;}return A.apply(this,a);};
new MutationObserver(l=>{const k=l.reduce((n,m)=>n+m.addedNodes.length,0);if(k)o.beats.push([Math.round(performance.now()),k]);}).observe(el,{childList:true});
const f=()=>{const top=el.getBoundingClientRect().top,m={};for(const r of el.children)m[r.dataset.uid]=Math.round((r.getBoundingClientRect().top-top)*10)/10;o.frames.push(m);if(!o.stop)requestAnimationFrame(f);};requestAnimationFrame(f);}"""
FEED="([n,old])=>{window.no=window.no||0;for(let i=0;i<n;i++){no++;mlEvent({venue:'Binance',symbol:'MAGMAUSDT',side:no%3?'SELL':'BUY',t:window.tt=(window.tt||Date.now()-20000)+3,price:1+no/1e5,qty:no,amount:100+no*7})}}"
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h,t in(('phone',402,874,True),('iPad',1366,1024,True),('PC',1600,900,False)):
      cx,pg,er=page(b,w,h,t,dpr=2 if t else 1);E=pg.evaluate
      E("()=>{if(innerWidth<=600)document.querySelector('.phone-nav [data-tab=liq],.phone-nav [data-k=liq]')?.click();else if(document.querySelector('#market-liq').hidden)mlToggle(true);ML.active=true;}");pg.wait_for_timeout(500)
      E(FEED,[30,0]);pg.wait_for_timeout(900);x=E("(()=>{const l=[...document.querySelectorAll('#market-liq .liq-row')];return [l.length,l.filter(n=>n.classList.contains('enter')).length,l[0]?.offsetHeight,document.querySelector('#market-liq [data-ml-rows]').clientHeight]})()");ok(f'{n}: the first thirty are just there',x[0]>=30 and x[1]==0 and x[3]>100,x);H0=x[2]
      E(WATCH)
      for k in(1,3,31,0,25,2,1,8,23,4,1,1):
        if k:E(FEED,[k,0])
        pg.wait_for_timeout(120)
      pg.wait_for_timeout(700);o=E("(seen.stop=1,seen)");gaps=[b[0]-a[0] for a,b in zip(o['beats'],o['beats'][1:])]
      ok(f'{n}: beats a quarter of a second apart, all rows in them',min(gaps)>=215 and sum(k for _,k in o['beats'])==100,[o['beats'],gaps]);ok(f'{n}: never two movements at once',o['over']==0 and o['anim']>0,[o['over'],o['anim']])
      up=jump=mid=0;big=max(k for _,k in o['beats'])
      for a,c in zip(o['frames'],o['frames'][1:]):
        both=[(a[u],c[u]) for u in a if u in c and a[u]<x[3]-50];up+=sum(q<g-1 for g,q in both);d={round(q-g) for g,q in both}
        if d and max(d)-min(d)>30:jump+=1;why=[(round(g),round(q-g)) for g,q in both]
        if both and any(q>g+1 for g,q in both):mid+=1
      ok(f'{n}: nothing goes up again, all rows move together',up==0 and jump==0,[up,jump,jump and why]);ok(f'{n}: it really slides, also with {big} at once',mid>=len(o['beats'])*3 and big>=20,[mid,len(o['beats'])])
      l=E("[...document.querySelectorAll('#market-liq .liq-row')].map(n=>+n.dataset.t)");ok(f'{n}: newest first, fifty at most',l==sorted(l,reverse=True) and len(l)==50,len(l))
      for k in(1,6,30): # held still in the middle of the slide: every row is one row's height from the next
        E(FEED,[k,0]);z=E("async()=>{let l,an;for(let i=0;i<90;i++){l=[...document.querySelectorAll('#market-liq .liq-row')];an=l.flatMap(n=>n.getAnimations().filter(a=>!(a instanceof CSSAnimation)));if(an.length)break;await new Promise(requestAnimationFrame)}for(const a of an){a.pause();a.currentTime=70}const t=l.filter(n=>n.getAnimations().some(a=>!(a instanceof CSSAnimation))).map(n=>n.getBoundingClientRect().top),g=t.slice(1).map((y,i)=>Math.round((y-t[i])*10)/10),r=[an.length,Math.min(...g),Math.max(...g)];for(const a of an)a.finish();return r}");ok(f'{n}: {k} new, held in the middle: no row out of step',z[0]>5 and abs(z[1]-H0)<.3 and abs(z[2]-H0)<.3,z);pg.wait_for_timeout(500)
      E("([f])=>{window.t9=+document.querySelectorAll('#market-liq .liq-row')[4].dataset.t-1;mlEvent({venue:'Kraken',symbol:'PF_XBTUSD',side:'SELL',t:t9,price:9,qty:1,amount:5555})}",[0]);pg.wait_for_timeout(700);l=E("[...document.querySelectorAll('#market-liq .liq-row')].map(n=>+n.dataset.t)");ok(f'{n}: a late one goes to its place',l==sorted(l,reverse=True),l[:7])
      ok(f'{n}: no errors',not er,er[:3]);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
