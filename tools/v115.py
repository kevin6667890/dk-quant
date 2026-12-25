# V115: the five indices at the top stay on one line on iPads and computers, whatever their numbers; those that follow the US session are
# dimmed with it. The phone is the same as before. python3 tools/v115.py [old index.html, to compare the phone with]
import os,re,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v109.py',encoding='utf-8').read();exec(compile(s[:s.index('# every minute 60')],'v109','exec'))
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SET="""a=>{idxPollEM=idxPollBN=async()=>{};const v=a==='alt'?{sh:[3557.74,-.72],n225:[89.39,-.42],ks11:[126.43,-.6],spy:[737.99,-.23],qqq:[678.73,-.2]}:{sh:[13557.74,-10.72],n225:[149512.3,-10.55],ks11:[14102.5,-12.35],spy:[1737.99,-10.23],qqq:[1678.73,-10.2]};for(const k in v)Object.assign(idxState[k],{p:v[k][0],pct:v[k][1],useAlt:a==='alt'&&(k==='n225'||k==='ks11'),at:Date.now()});idxRender();const b=$('idx-bar').getBoundingClientRect();return [...document.querySelectorAll('.idx')].map(e=>{const r=e.getBoundingClientRect();return {n:e.children[0].textContent,top:Math.round(r.top),in:r.left>=b.left-1&&r.right<=b.right+1&&r.bottom<=b.bottom+2,f:parseFloat(getComputedStyle(e.querySelector('i')).fontSize),o:+getComputedStyle(e.querySelector('i')).opacity,c:e.dataset.dim||'',l:Math.round(r.left),w:Math.round(r.width)}})}"""
def page(b,n,w,h,f='index.html'):
  t='pc' not in n;cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=t,is_mobile=t,device_scale_factor=2,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/{f}');pg.wait_for_timeout(1500);return cx,pg,er
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('ipad13 up',1024,1366),('ipad11',1194,834),('ipad11 up',834,1194),('ipad mini',1133,744),('pc',1920,1080),('pc small',1440,900)):
      cx,pg,er=page(b,n,w,h)
      for a in('alt','long'):
        x=pg.evaluate(SET,a);pg.wait_for_timeout(100);ok(f'{n} {a}: five on one line, none cut off',len(x)==5 and len({q['top'] for q in x})==1 and all(q['in'] for q in x) and x[0]['f']>=8.5 and (' up' in n or all(q['w']>90 for q in x)),[(q['n'],q['top'],q['in'],q['f'],q['l'],q['w']) for q in x])
        if a=='alt':ok(f'{n}: Christmas: SPY, QQQ and the stand-ins dimmed',[q['c'] for q in x][1:]==['2']*4 and all(q['o']==.5 for q in x[1:]) and [q['n'] for q in x][1:3]==['日本','韩国'],x);pg.screenshot(path=f"/tmp/v115_{n.replace(' ','')}.png",clip=dict(x=0,y=0,width=w,height=56));size=x[0]['f']
      y=pg.evaluate(SET,'alt');ok(f'{n}: shorter numbers: the size comes back',y[0]['f']==size,[size,y[0]['f']])
      if n=='pc':ok('pc: letters as large as before',size==19,size)
      pg.evaluate("off+=(Date.parse('2026-12-28T15:00:00Z')-Date.now())");z=pg.evaluate(SET,'alt');ok(f'{n}: Monday, New York open: bright',all(q['o']==1 and q['c']=='' for q in z[1:]),z)
      pg.evaluate("off+=7*36e5");z=pg.evaluate(SET,'alt');ok(f'{n}: after hours: a little darker',all(q['o']==.8 for q in z[1:]),z);ok(f'{n}: no errors',not er,er);cx.close()
    if len(sys.argv)>1:
      import shutil;shutil.copy(sys.argv[1],R+'/old_v115.html');l=[]
      for f in('old_v115.html','index.html'):cx,pg,er=page(b,'phone',440,956,f);l.append([[(q['n'],q['top'],q['f'],q['o'],q['l'],q['w']) for q in pg.evaluate(SET,a)] for a in('alt','long')]);cx.close()
      os.remove(R+'/old_v115.html');ok('phone: the same as before',l[0]==l[1],l)
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
