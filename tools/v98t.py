# V98: a level that is touched: waiting, triggered, or still there. An invented server answers; no exchange is needed.
# Nothing from outside gets in: a real price near 49,390 once spoilt a run.
# python3 tools/v98t.py   (PLAYWRIGHT_BROWSERS_PATH as usual)
import os,sys,http.server,threading,functools,tempfile
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
JS=r'''()=>{const T=Date.now();window.off=0;Date.now=()=>T+off+performance.now()*0;
 window.S=p=>Math.round(Math.log(p)*2000);window.words=[];const F=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){words.push(String(t));return F.call(this,t,...a);};
 openTileChart('btc');window.c=livePanels[0];clearTimeout(c.retry);markAsk=()=>{};const t0=Math.floor(T/9e5)*9e5;
 window.setup=()=>{c.bars=Array.from({length:120},(_,i)=>{const p=49300+60*Math.sin(i/7);return {t:t0-(119-i)*9e5,o:p,h:p+130,l:p-130,c:p+5,v:10,q:1e5,bq:5e4,event:T};});c.gen=(c.gen||0)+1;c.room=.4;c.bars.at(-1).c=49340;c.latest={p:49340,t:T};};setup();
 window.say=(liq,stops,done=[])=>markMessage({k:'whales',s:'BTC',px:49340,liq,stops,done});
 window.trade=p=>{c.latest={p,t:Date.now()};c.bars.at(-1).c=p;markTick(c,p);};
 window.look=()=>{words=[];drawLive(c);return words.filter(w=>/止损|止盈|碰|爆|确认|触发|穿过/.test(w)).join(' | ');};}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('ipad11',820,1180),('phone',440,956)):
      def fresh():
        cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=1,has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.add_init_script("window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}}");cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);pg.evaluate(JS);pg.wait_for_timeout(700);pg.evaluate('setup()');return cx,pg,er
      cx,pg,er=fresh();E=pg.evaluate;ST="[[S(49390),2620,0,0]]"
      x=E(f"(say([],{ST}),look())");ok(n+' before',x.startswith('止损 262万') and '碰' not in x,x)
      x=E("(trade(49400),look())");ok(n+' touched: waits at once','碰到 · 确认中 262万' in x and '止损' not in x,x)
      x=E(f"(off=1000,say([],{ST}),look())");ok(n+' an answer within 3 s is too early','确认中' in x,x)
      x=E("(off=5000,trade(49350),say([],[[S(49390),0,0,2620]]),look())");ok(n+' server still asking','确认中' in x,x)
      x=E(f"(off=9000,say([],{ST}),look())");ok(n+' not triggered','止损 262万' in x and '碰过没触发' in x and '确认中' not in x,x)
      if n!='ipad11':pg.screenshot(path=f'/tmp/v98t_{n}_held.png')
      x=E("(off=12000,trade(49400),look())");ok(n+' rubbing against it does not flicker','碰过没触发' in x and '确认中' not in x,x)
      x=E(f"(off=9000+290000,trade(49350),say([],{ST}),look())");ok(n+' still marked before five minutes','碰过没触发' in x,x)
      x=E(f"(off=9000+301000,say([],{ST}),look())");ok(n+' then plain again','止损 262万' in x and '碰' not in x,x)
      x=E("(trade(49400),off+=4000,say([],[],[[Date.now(),S(49390),'s',2620]]),look())");ok(n+' triggered','止损已触发 262万' in x and '确认中' not in x,x)
      cx.close();cx,pg,er2=fresh();E=pg.evaluate;LQ="[[S(49390),0,8200,0]]"
      x=E(f"(say({LQ},[]),trade(49400),look())");ok(n+' liquidation: waits','碰到 · 确认中 820万' in x,x)
      if n=='ipad13':pg.screenshot(path='/tmp/v98t_wait.png')
      x=E(f"(off=5000,trade(49350),say({LQ},[]),look())");ok(n+' liquidation: survived','碰过没爆' in x and '确认中' not in x,x)
      x=E("(off=50000,trade(49400),off+=4000,say([],[],[[Date.now(),S(49390),'l',8200]]),look())");ok(n+' liquidation: happened','已爆仓 820万' in x and '碰' not in x,x)
      ok(n+' no page errors',not er+er2,(er+er2)[:2]);cx.close()
    b.close()
finally:H.shutdown()
print('bad',bad);sys.exit(bad>0)
