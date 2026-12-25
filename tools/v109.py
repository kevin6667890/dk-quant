# V109: CVD from Toronto's midnight on every interval, the same day total on 1m, 5m and 15m, daily candles without a restart, RSI and CVD
# numbers under the crosshair, open interest older than Binance keeps. Invented candles. python3 tools/v109.py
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
  const i=chartIntervals[g('interval')];if(!i||!p.includes('klines'))throw Error('HTTP 400');if(g('startTime')&&failPast-->0)throw Error('off');const e=g('endTime')?+g('endTime'):Date.now(),end=Math.floor(e/i)*i,n=+g('limit'),from=+(g('startTime')||0),l=[];for(let t=end-(n-1)*i;t<=end;t+=i){if(t<from)continue;const m=Math.min(i,Date.now()-t)/6e4,o=49000+40*Math.sin(t/i/9);l.push([t,o,o+20,o-20,o+(t/i%3)*5-5,10,t+i-1,m*100,1,1,m*60]);}return l;};
 window.sent=[];window.wire={readyState:1,close(){},send(t){const q=JSON.parse(t);if(q.op==='oi'){sent.push(q);const x=[];for(let t=Math.ceil(q.from/q.p)*q.p;t<=q.to;t+=q.p)x.push([t,500]);setTimeout(()=>homeMessage({k:'oi',s:q.s,p:q.p,x}),20);}}};const hold=()=>{SV.ready=true;SV.ws=wire;HOME.last=Date.now();};hold();setInterval(hold,100);
 window.cvd=()=>{const c=livePanels[0],i=indicatorsCached(c).cvd;return {n:c.bars.length,last:Math.round(i.at(-1)),first:i[0],b0:c.bars[0].t,at:t=>i[c.bars.findIndex(b=>b.t===t)]};};
 window.words=[];const F=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){words.push(String(t));return F.call(this,t,...a);};}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('ipad13',1366,1024),('phone',440,956),('pc',1600,900)):
      touch=n!='pc';cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=1,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;E(JS)
      E("coinIv.btc='1m';openTileChart('btc')");got={}
      for i in('1m','5m','15m','1h','4h'):
        E("i=>loadLive(livePanels[0],i)",i);pg.wait_for_timeout(900);got[i]=E("cvd().last")
      ok(n+' the same day total on every interval',all(abs(v-16807)<=25 for v in got.values()),got)
      E("loadLive(livePanels[0],'5m')");pg.wait_for_timeout(800);x=E("[cvd().at(MID),cvd().at(MID-3e5),cvd().at(MID-5*36e5)]");ok(n+' starts at Toronto midnight, not at 19:00 (UTC)',x[0]==100 and x[1]==28800 and x[2]==(19*60+5)*20,x)
      E("loadLive(livePanels[0],'4h')");pg.wait_for_timeout(900);x=E("[cvd().at(MID-36e5),cvd().at(MID-5*36e5),cvd().at(MID+3*36e5),cvd().at(MID-49*36e5),cvd().b0,cvd().first]");ok(n+' 4h in winter: the candle from 23:00 shows what came after midnight',x[:4]==[3600,27600,8400,3600] and x[5] is not None,x)
      E("failPast=4;loadLive(livePanels[0],'1m')");pg.wait_for_timeout(700);a=E("(()=>{const c=livePanels[0];return [indicatorsCached(c).cvd.at(-1),(words=[],drawLive(c),words.filter(w=>w==='—').length)]})()");E("failPast=0");pg.wait_for_timeout(5600);z=E("cvd().last");ok(n+' the earlier part fails: no number instead of a wrong one, asked again',a[0] is None and (a[1]>=1 or n=='phone') and abs(z-16807)<=40,[a,z])
      s=E("(()=>{const c=livePanels[0],k=c.bars.at(-1);let t=k.t;for(let j=0;j<130;j++){t+=6e4;mergeLive(c,{t,o:49000,h:49001,l:48999,c:49000,v:1,q:100,bq:60,closed:true,fillId:j,event:t});}const r=[c.bars.length,Math.round(indicatorsCached(c).cvd.at(-1)),c.cvdPre.list.length];for(let j=0;j<3000;j++){t+=6e4;mergeLive(c,{t,o:49000,h:49001,l:48999,c:49000,v:1,q:100,bq:60,closed:true,fillId:j+500,event:t});}return [...r,c.cvdPre.list.length]})()");ok(n+' candles that fall off the start stay counted',s[0]==600 and abs(s[1]-(z+130*20))<=25 and s[3]<=1441,s)
      E("loadLive(livePanels[0],'1d')");pg.wait_for_timeout(1200);x=E("(()=>{const c=livePanels[0],i=indicatorsCached(c).cvd;return [i.length,i[0],i[1],i.at(-2)]})()");ok(n+' daily: adds up without a restart',x[1]==28800 and x[2]==57600 and x[3]>28800*400,x)
      o=E("(()=>{const c=livePanels[0];return {n:c.oi.length,first:c.oi[0].t===c.bars[0].t,old:c.oi[0].v,ask:sent.filter(x=>x.p===864e5).length,q:sent.at(-1)}})()");ok(n+' open interest: older than 30 days from the server, asked once',o['n']>450 and o['first'] and o['old']==500 and o['ask']==1,o)
      if n!='phone':
        E("loadLive(livePanels[0],'5m')");pg.wait_for_timeout(900);x=E("(()=>{const c=livePanels[0];c.cross=null;words=[];drawLive(c);const a=words.slice();c.cross={x:c.canvas.clientWidth*.3,y:120};words=[];drawLive(c);const b=words.slice(),i=indicatorsCached(c),w=c.canvas.clientWidth;const has=(l,v)=>l.includes(compactNum(v)),end=c.bars.length-1;let k=-1;for(let j=0;j<=end;j++)if(b.includes(i.k[j]?.toFixed(1))&&has(b,i.cvd[j])&&b.includes(i.d[j]?.toFixed(1)))k=j;c.cross=null;return {last:has(a,i.cvd[end])&&a.includes(i.k[end].toFixed(1)),k,end}})()");ok(n+' RSI and CVD numbers follow the crosshair',x['last'] and 0<x['k']<x['end']-5,x)
        pg.screenshot(path=f'/tmp/v109_{n}.png')
      ok(n+' no errors',not er,er[:3]);cx.close()
    b.close()
finally:H.shutdown();print('bad',bad)
sys.exit(1 if bad else 0)
