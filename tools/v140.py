# V140: the card of the candle under the crosshair and the volume number on the scale. Invented candles. python3 tools/v140.py
import os,sys,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
WS="""(()=>{const real=Date.now.bind(Date),t0=real(),D=Date,T=Date.parse('2026-12-25T19:00:20Z');window.off=0;const now=()=>T+real()-t0+off;window.Date=class extends D{constructor(...a){a.length?super(...a):super(now())}static now(){return now()}};window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}};})()"""
# every minute 60 is bought and 40 sold: +20 a minute, so 14 hours after midnight = 840 minutes = 16,800
JS=r'''()=>{window.MID=Date.parse('2026-12-25T05:00:00Z');window.urls=[];window.failPast=0;
 binanceFetch=async p=>{urls.push(p);const u=new URL('http://x'+p),g=k=>u.searchParams.get(k);if(p.includes('openInterestHist')){const i={'5m':3e5,'15m':9e5,'1h':36e5,'4h':144e5,'1d':864e5}[g('period')],n=+g('limit'),e=Math.floor(Date.now()/i)*i;return Array.from({length:n},(_,k)=>({timestamp:e-(n-1-k)*i,sumOpenInterest:String(1000+k)}));}
  const i=chartIntervals[g('interval')];if(!i||!p.includes('klines'))throw Error('HTTP 400');if(g('startTime')&&failPast-->0)throw Error('off');const e=g('endTime')?+g('endTime'):Date.now(),end=Math.floor(e/i)*i,n=+g('limit'),from=+(g('startTime')||0),l=[];for(let t=end-(n-1)*i;t<=end;t+=i){if(t<from)continue;const m=Math.min(i,Date.now()-t)/6e4,o=Math.round(490000+400*Math.sin(t/i/9))/10;l.push([t,o,o+20,o-20,o+(t/i%3)*5-5,10,t+i-1,m*100,1,1,m*60]);}return l;};
 window.sent=[];window.wire={readyState:1,close(){},send(t){const q=JSON.parse(t);if(q.op==='oi'){sent.push(q);const x=[];for(let t=Math.ceil(q.from/q.p)*q.p;t<=q.to;t+=q.p)x.push([t,500]);setTimeout(()=>homeMessage({k:'oi',s:q.s,p:q.p,x}),20);}}};const hold=()=>{SV.ready=true;SV.ws=wire;HOME.last=Date.now();};hold();setInterval(hold,100);
 window.cvd=()=>{const c=livePanels[0],i=indicatorsCached(c).cvd;return {n:c.bars.length,last:Math.round(i.at(-1)),first:i[0],b0:c.bars[0].t,at:t=>i[c.bars.findIndex(b=>b.t===t)]};};
 window.words=[];const F=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){words.push(String(t));return F.call(this,t,...a);};}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('phone',440,956),('small',375,667),('pc',1600,900)):
      touch=n!='pc';ph=n in('phone','small');cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;E(JS)
      E("coinIv.btc='1h';openTileChart('btc')");pg.wait_for_timeout(1200)
      x=E("(()=>{const c=livePanels[0];c.cross=null;words=[];drawLive(c);const a=words.slice();return [a.some(t=>t.startsWith('VOL')),a.includes(compactNum(c.bars.at(-1).v)),!c.card||c.card.hidden]})()");ok(n+' the volume stands on the scale, no card without the crosshair',all(x),x)
      x=E("(()=>{const now=Date.now(),row=(v,a,t,p=49000)=>[v,'BTCUSDT','BTC','BUY',t,p,a,0],small=Array.from({length:500},(_,i)=>row('Gate',50,now-i*10)),snap=(r,g)=>({t:now,since:now-1e6,b:[],r,g,s:[],day:null}),n=()=>bigLiq.map(q=>q.amount).sort().join();ML.active=true;bigLiq=[];const s=[];mlAdopt(snap(small,[row('Binance',2e5,now-3e5),row('Gate',1e5,now-4e5,49010)]));s.push(n());mlAdopt(snap([row('Binance',2e5,now-3e5),...small],[row('Binance',2e5,now-3e5)]));s.push(n());mlAdopt(snap(small,undefined));s.push(n());words=[];drawLive(livePanels[0]);return [...s,words.filter(w=>w.startsWith('已爆仓')).length>0,words.some(w=>w.startsWith('已爆仓')&&/49,/.test(w))]})()");ok(n+' large liquidations stay over a new connection, none twice',x==['100000,200000']*3+[True,False],x)
      x=E("(()=>{const c={interval:'5m',bars:Array.from({length:30},(_,i)=>({t:i*3e5,o:100,h:101,l:99,c:100+(i>17?(i-17)*.1:0),q:100,bq:i>17?60:50}))},o=c.bars.map((b,i)=>1000+(i>17?i-17:0)),a=flowRead(c,o,29,true),b=flowRead(c,o.map(v=>2000-v),29,true);c.bars.forEach((b,i)=>{b.bq=40;b.c=100-i*.1});const d=flowRead(c,o,29,true);return [a.oiSays,Math.round(a.net),a.when,b.oiSays,d.oiSays,d.takerSays,Object.keys(FLOW_SAYS).length]})()");ok(n+' what it says',x==['主动开多，推着涨',240,'1小时','空头平仓，推着涨','主动开空，砸着跌','主动卖，价跟着跌',27],x)
      for iv in('5m','1h'):
        E("i=>loadLive(livePanels[0],i)",iv);pg.wait_for_timeout(900);x=E("(()=>{words=[];drawLive(livePanels[0]);return words.filter(w=>/小时|上一根|可能|主动|换手|买卖|实时/.test(w))})()");ok(n+' '+iv+' stands beside the titles',len(x)>=(2 if ph else 3),x);pg.screenshot(path=f'/tmp/v141_{n}_{iv}.png')
      x=E("(()=>{const c=livePanels[0],now=Date.now(),k=Array.from({length:61},(_,i)=>({t:now-(60-i)*6e4-3e4,c:100+(i>55?(i-55)*.1:0),q:i>55?300:100,bq:i>55?200:50})),f=o=>({k,oi:Array.from({length:70},(_,i)=>[now-(69-i)*6e4,1000+(i>64?(i-64)*o:0)]),ok:now,at:now+1e9,past:now});FLOW.set(c.sym,f(2));bigLiq=[];const a=flowNow(c);words=[];c.cross=null;drawLive(c);const w=words.slice();FLOW.set(c.sym,f(-2));bigLiq=[{base:'BTC',side:'BUY',t:now-1e4,price:1,amount:3e5}];const b=flowNow(c);const lo=f(2);lo.k=lo.k.map((x,i)=>i>55?{...x,q:20,bq:15}:x);FLOW.set(c.sym,lo);const g=weigh(flowNow(c));window.w146=[weigh(a).oiTell,a.cvdTell,weigh(b).oiTell,g.oiTell,g.cvdTell];words=[];drawLive(c);w146.push(words.some(x=>x.includes('不算数')));FLOW.set(c.sym,f(2));return [a.oiSays,a.takerSays,a.vol.text,a.vol.says,b.oiSays,w.some(x=>x.includes('实时5分钟')),w.some(x=>x.startsWith('VOL  实时5分钟 放量'))]})()");ok(n+' the last five minutes',x[0]=='主动开多，推着涨' and x[1]=='主动买，价跟着涨' and x[2].startswith('放量 ') and x[3]=='真有人在追' and x[4]=='空头爆仓30万，推着涨' and x[5] and x[6],x);x=E('w146');ok(n+' the volume has its say',x==['放量，很可能主动开多，推着涨','放量主动买，价跟着涨','放量，空头爆仓30万，推着涨','缩量，加仓不多，不算数','缩量，买的略多，不算数',True],x);pg.screenshot(path=f'/tmp/v144_{n}.png')
      x=E("(()=>{const c=livePanels[0];c.bars.at(-1).v=77;words=[];c.tipDraw&&(c.infoAt=0,c.tipDraw());return words.includes('77')})()");ok(n+' it follows the running candle',x,x)
      for side,at in(('left',.2),('right',.8)):
        x=E("at=>{const c=livePanels[0],w=c.canvas.clientWidth-c.axisWidth;c.cross={x:w*at,y:150};words=[];drawLive(c);const d=c.card,r=d.getBoundingClientRect(),q=c.canvas.getBoundingClientRect();return {t:d.innerText.replace(/\\n+/g,' '),hid:d.hidden,l:r.left-q.left,r:r.right-q.left,b:r.bottom-q.top,y:r.top-q.top,cx:w*at,w,h:c.canvas.clientHeight,vol:words.includes('10')}}",at)
        ok(f'{n} crosshair {side}: the card is on the other side and inside',not x['hid'] and (x['l']>x['cx'] if at<.5 else x['r']<x['cx']) and x['l']>=0 and x['r']<=x['w'] and x['b']<x['h'] and x['y']>=0,x)
        ok(f'{n} {side}: all ten lines',all(k in x['t'] for k in('时间','开盘','最高','最低','收盘','涨跌额','涨跌幅','振幅','成交量 (BTC)','成交额 (USDT)')) and x['vol'],x['t'])
        pg.screenshot(path=f'/tmp/v140_{n}_{side}.png')
      x=E("(()=>{const c=livePanels[0];c.cross=null;drawLive(c);return c.card.hidden})()");ok(n+' gone with the crosshair',x)
      if not ph:
        pg.locator('.lc-mode').first.click();pg.wait_for_timeout(1500);x=E("(()=>{const c=livePanels[0];c.cross={x:60,y:120};drawLive(c);const r=c.card.getBoundingClientRect(),q=c.canvas.getBoundingClientRect();return [livePanels.length,r.left>=q.left,r.right<=q.right]})()");ok(n+' two charts: inside its own',x==[2,True,True],x);pg.screenshot(path=f'/tmp/v140_{n}_dual.png')
      if n=='phone':
        E("Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))");x=E("(localStorage.getItem('dk_last_look')||'').length");ok('phone: what was on the screen is kept',2e4<x<3e6,x);pg.evaluate("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true})")
        pg.reload(wait_until='domcontentloaded');pg.wait_for_timeout(250);x=E("[!!document.getElementById('last-look'),document.getElementById('last-look')?.style.opacity]");pg.screenshot(path='/tmp/v144_look.png');ok('phone: opened again, it is there at once',x==[True,'1'],x);pg.wait_for_timeout(6000);ok('and goes away by itself',not E("!!document.getElementById('last-look')"))
      ok(n+' no errors',not er,er[:3]);cx.close()
    b.close()
finally:H.shutdown();print('bad',bad)
sys.exit(1 if bad else 0)
