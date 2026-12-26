# V118: an order that went without triggering after the price was there says why: withdrawn, moved, made smaller, void. What the server only
# saw come close counts if this page's price touched the level. Invented levels. python3 tools/v118.py
import os,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v105.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")].replace('__file__',repr(R+'/tools/v105.py')),'v105','exec'))
SEE="""()=>{window.show=(done,stops=[])=>{markMessage({k:'whales',s:'BTC',px:49340,liq:[],stops:stops.map(x=>[S(x[0]),...x.slice(1)]),done:done.map(x=>[Date.now(),S(x[0]),...x.slice(1)])});words=[];drawLive(c);return words.filter(w=>/万 · /.test(w)).join(' | ');};}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('phone',440,956),('pc',1600,900)):
      t=n!='pc';cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=t,is_mobile=t,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);E=pg.evaluate;E(CH);pg.wait_for_timeout(700);E('setup()');E(SEE)
      x=E("show([[49400,'w',2800],[49280,'h',2100]])");ok(n+' withdrawn, moved','已撤单 280万 · 49,390' in x and '已改价 210万 · 49,2' in x,x)
      x=E("show([[49400,'j',1120,40],[49280,'k',2100]])");ok(n+' made smaller, void','撤掉 40% 112万' in x and '已作废 210万' in x,x)
      x=E("show([[49400,'w',150]])");ok(n+' under 200,000 no words',x=='',x)
      x=E("show([[49400,'W',2800]])");ok(n+' only close, never touched here: nothing',x=='',x)
      E("show([],[[49400,2800,0,0]])");x=E("(()=>{markTick(c,49450);words=[];drawLive(c);return words.filter(w=>/万 · /.test(w)).join('|')})()");ok(n+' touched: being asked','碰到 · 确认中 280万' in x,x)
      x=E("show([[49400,'W',2800]])");ok(n+' touched here, then withdrawn: said','已撤单 280万' in x and '确认中' not in x,x);y=E("show([[49400,'W',2800]])");ok(n+' still there in the next answer',y==x,y);pg.screenshot(path=f'/tmp/v118_{n}.png')
      x=E("(()=>{const d=MARKS.data.get('BTC');d.done[0][0]-=11*6e4;words=[];drawLive(c);return words.filter(w=>/万 · /.test(w)).join('|')})()");ok(n+' gone after ten minutes',x=='',x);ok(n+' no errors',not er,er[:3]);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
