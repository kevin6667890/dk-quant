# V129: a flood of trades in the real page: the list keeps moving and nothing else on the chart waits for it. The clock-work of it is in tools/v129.cjs.
# python3 tools/v129.py [another page file in the repo's folder]
import os,subprocess,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v117.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")],'v117','exec'))
F=sys.argv[1] if len(sys.argv)>1 else 'index.html'
# n fills a second for `secs`, a packet every 100 ms, one of them 600 ms late in every 15th packet; then what the list did
FLOOD="""async([n,secs])=>{const c=liveChart,el=document.querySelector('[data-tape]'),t0=performance.now();let moves=[],frames=[],on=1,sent=0,worst=0;const mo=new MutationObserver(()=>moves.push(performance.now()));mo.observe(el,{childList:true,subtree:true,characterData:true});
const f=t=>{frames.push(performance.now());if(on)requestAnimationFrame(f)};requestAnimationFrame(f);
for(let k=0;performance.now()-t0<secs*1000;k++){const now=Date.now(),m=Math.round(n/10),x=[];for(let i=0;i<m;i++)x.push([i%4,2000+(k*7+i)%90/100,1+i%30,now-200+Math.floor(i*100/m),i%2]);if(k%15===14)x[0][3]=now-600;const a=performance.now();flowMessage({k:'t',s:c.sym,x});worst=Math.max(worst,performance.now()-a);sent+=m;await new Promise(r=>setTimeout(r,Math.max(0,t0+(k+1)*100-performance.now())));}
on=0;mo.disconnect();const gap=(l,from)=>{l=l.filter(t=>t>from);let g=l.length?l[0]-from:9999,p=l[0];for(const t of l){g=Math.max(g,t-p);p=t}return Math.round(g)},from=t0+2500;return {sent,moves:moves.filter(t=>t>from).length,gap:gap([...moves,performance.now()],from),frames:frames.filter(t=>t>from).length,frameGap:gap(frames,from),worst:Math.round(worst),rows:el.childElementCount,queue:c.tapeQueue.length,rate:document.querySelector('[data-taperate]')?.textContent,forced:c.tapeForced||0}}"""
try:
  r=subprocess.run(['node',R+'/tools/v129.cjs',R+'/'+F],capture_output=True,text=True);print(r.stdout);ok('the clock-work',r.returncode==0)
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h,t in(('iPad',1366,1024,True),('PC',1600,900,False)):
      cx,pg,er=page(b,w,h,t,F,dpr=2 if t else 1);E=pg.evaluate;E("coinIv.eth='1m';openTileChart('eth')");pg.wait_for_timeout(2500);E("()=>{const c=liveChart;flowDirectStop(c);flowDirect=()=>{};flowSwitch(c);}")
      for rate in(60,12500,25000,50000,60):
        x=E(FLOOD,[rate,8]);ok(f'{n}: {rate} a second: the list never stands still',x['moves']>60 and x['gap']<700 and x['rows']>10,x)
      ok(f'{n}: no errors',not er,er[:3]);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
