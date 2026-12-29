# V130: the clock-work of what the audit of 29 December found (tools/v130.cjs), and in the real page: a fast venue and a change of source.
# python3 tools/v130.py [another page file in the repo's folder]
import os,subprocess,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v117.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")],'v117','exec'))
F=sys.argv[1] if len(sys.argv)>1 else 'index.html'
SWITCH="""async()=>{const c=liveChart,send=(ago,p)=>flowMessage({k:'t',s:c.sym,x:[[0,p,1,Date.now()-ago,1]]}),has=p=>c.tape.filter(x=>x.p===p).length,w=ms=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){send(100,1500);await w(50)}
await w(600);c.tape.unshift({p:1779,v:1,t:Date.now()+3000,buy:true});flowSwitch(c);for(let i=0;i<10;i++){send(100,1602);await w(50)}await w(700);return [has(1500),has(1602)]}"""
try:
  r=subprocess.run(['node',R+'/tools/v130.cjs',R+'/'+F],capture_output=True,text=True);print(r.stdout,r.stderr[-400:]);ok('the clock-work',r.returncode==0)
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h,t in(('iPad',1366,1024,True),('PC',1600,900,False)):
      cx,pg,er=page(b,w,h,t,F,dpr=2 if t else 1);E=pg.evaluate;E("coinIv.eth='1m';openTileChart('eth')");pg.wait_for_timeout(2500);E("()=>{const c=liveChart;flowDirectStop(c);flowDirect=()=>{};flowSwitch(c);}")
      x=E(SWITCH);ok(f'{n}: a venue three seconds fast, then a change of source: the others go on',x[0]>0 and x[1]==10,x)
      ok(f'{n}: no errors',not er,er[:3]);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
