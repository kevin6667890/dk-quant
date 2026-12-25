# V103: two charts show less, one chart and the phone show what they did. python3 tools/v103.py <old index.html>
import os,sys,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0;old=open(sys.argv[1],encoding='utf-8').read()
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
  def do_GET(s):
    if s.path!='/old.html':return super().do_GET()
    s.send_response(200);s.send_header('Content-Type','text/html; charset=utf-8');s.end_headers();s.wfile.write(old.encode())
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
NEW=open(R+'/index.html',encoding='utf-8').read().split('<title>')[1][:4]
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
JS=r'''two=>{const T=Date.now();Date.now=()=>T;performance.now=()=>5e4;setInterval=()=>0;window.S=p=>Math.round(Math.log(p)*2000);openTileChart('btc');if(two)document.querySelector('[data-mode]').click();markAsk=()=>{};binanceFetch=()=>new Promise(()=>{});
 MARKS.on.vp=true;const t0=Math.floor(T/9e5)*9e5;for(const c of livePanels){c.sym='BTCUSDT';clearTimeout(c.retry);c.bars=Array.from({length:200},(_,i)=>{const p=49300+400*Math.sin(i/9);return {t:t0-(199-i)*9e5,o:p,h:p+130,l:p-130,c:p+5,v:10+i%7,q:1e5,bq:5e4,event:T};});c.count=80;c.room=.35;c.view=null;c.latest={p:49300,t:T};c.bars.at(-1).c=49300;c.vp={gen:c.gen,step:'1m',n:9,...vpCount(c.bars.slice(-60).map(b=>[b.t,b.h,b.l,b.v]),60)};vpAsk=()=>{};}
 const liq=[],stops=[];for(let i=0;i<24;i++){const p=48750+i*48;if(Math.abs(p-49300)<30)continue;liq.push([S(p),p<49300?60+i*i*9:0,p>49300?60+i*i*9:0,0]);if(i%3===0)stops.push([S(p+20),300+i*40,0,0]);}
 markMessage({k:'whales',s:'BTC',px:49300,liq,stops,done:[[T,S(49450),'s',260]]});
 window.look=()=>{const c=livePanels[0],w=[],G=CanvasRenderingContext2D.prototype,F=G.fillText,B=G.fillRect;let vp=0,bars=0;G.fillText=function(t,...a){w.push(String(t));return F.call(this,t,...a)};G.fillRect=function(...a){const s=this.fillStyle;if(/^rgba\(176, 184, 222/.test(s))vp++;if(/^rgba\(255, 190, 60, 0\.(5|27)/.test(s))bars++;return B.apply(this,a)};drawLive(c);G.fillText=F;G.fillRect=B;return {w:w.filter(x=>/万|千|成交最多|70%|触发|碰/.test(x)).sort(),vp,bars};};}'''
with sync_playwright() as p:
  b=p.webkit.launch()
  def go(w,h,two,src=None,js=''):
    cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=1,has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.add_init_script("window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}}");cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));
    pg.goto(f'http://127.0.0.1:{H.server_port}/'+('old.html' if src else 'index.html'));pg.wait_for_timeout(1200);pg.evaluate(JS,two);pg.wait_for_timeout(300);x=pg.evaluate('('+(js or '0')+',look())');v=pg.title()[:4];assert (v!=NEW)==bool(src),v;cx.close();return x,er
  for n,w,h in(('ipad13',1366,1024),('ipad11',1180,820),('upright',820,1180)):
    one,e1=go(w,h,False);was,_=go(w,h,False,old);ok(n+' one chart as before',one==was and one['vp']>20,(len(one['w']),one['vp'],one['bars']))
    two,e2=go(w,h,True);wasTwo,_=go(w,h,True,old);num=[x for x in two['w'] if ' · ' in x];ok(n+' two charts: less',len(two['w'])<=9 and len(two['w'])<len(wasTwo['w']) and two['vp']==0 and two['bars']<wasTwo['bars'],(two,'before',len(wasTwo['w']),wasTwo['vp'],wasTwo['bars']))
    ok(n+' busiest price kept, triggered kept',any('成交最多' in x for x in two['w']) and any('止损已触发' in x for x in two['w']) and not any('70%' in x for x in two['w']))
    t,_=go(w,h,True,None,"markTick(livePanels[0],49360),markTick(livePanels[0],49240),(livePanels[0].latest.p=49300)");ok(n+' touched is shown in two charts',any('确认中' in x for x in t['w']),[x for x in t['w'] if '确认中' in x]);ok(n+' no page errors',not e1+e2,(e1+e2)[:2])
  a,e=go(440,956,False);c,_=go(440,956,False,old);ok('phone as before',a==c and not e,len(a['w']));b.close()
print('bad',bad);sys.exit(bad>0)
