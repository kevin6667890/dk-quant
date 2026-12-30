# V108: real profit and loss. Bought at noon, sold in the day, paid in, paid in without the exchange saying so, two midnights with a
# fee and a deposit between them, old days left alone. An invented OKX and invented candles. python3 tools/v108.py
import os,sys,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
# 25 December 2026, 14:00 in Toronto
WS="""(()=>{const real=Date.now.bind(Date),t0=real(),D=Date;let T=Date.parse('2026-12-25T19:00:00Z');window.off=0;const now=()=>T+real()-t0+off;window.Date=class extends D{constructor(...a){a.length?super(...a):super(now())}static now(){return now()}};window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}};})()"""
JS=r'''()=>{
 window.MID=Date.parse('2026-12-25T05:00:00Z');window.px=45000;window.mid=43000; // BTC: 43,000 until midnight, then px
 window.D={loan:[],interest:[],funding:[{ccy:'USDT',bal:'0'}],trading:[{details:[]}],savings:[],staking:[],fills:[],older:[],convert:[],worth:[{totalBal:'0',details:{}}],config:[{perm:'read_only',ip:'52.196.236.117'}],dep:[],wd:[]};window.fail={};
 dkPnl.lookup=async()=>{};window.wire={readyState:1,close(){},send(t){const q=JSON.parse(t);if(q.op==='okx'){asksOf.n++;asksOf.at=performance.now();if(q.p==='worth')asksOf.all++;}if(q.op==='okx')setTimeout(()=>dkOkx({i:q.i,d:fail[q.p]?{code:'50120',msg:'x'}:{code:'0',data:D[q.p]}}),5);}};
 binanceFetch=async p=>{const u=new URL('http://x'+p),i={'1m':6e4,'5m':3e5,'1h':36e5,'4h':144e5,'1d':864e5}[u.searchParams.get('interval')],n=+u.searchParams.get('limit');if(!i||!/BTC|USDT/.test(p))throw Error('HTTP 400');const e=Math.floor(Date.now()/i)*i;return Array.from({length:n},(_,k)=>{const t=e-(n-1-k)*i,o=t<=MID?mid:px;return [t,o,o,o,px];});};
 window.quote=()=>{for(const [id,p] of [['btc',px],['eth',1500]])Object.assign(state[id],{price:p,readAt:Date.now(),error:''});};quote();const hold=()=>{SV.ready=true;SV.ws=wire;SV.trouble=0;HOME.last=Date.now();};hold();setInterval(()=>{quote();hold();},100);
 const g=k=>$('pnl-dialog').querySelector('[data-pnl-v='+k+']').textContent;window.net=()=>({eq:g('eq'),day:g('daily'),est:$('pnl-today-est').textContent,src:$('pnl-source').textContent,note:$('pnl-chart-note').textContent,st:$('pnl-status').textContent});
 window.num=t=>+t.replace(/[^0-9.\-−]/g,'').replace('−','-');window.cfg=()=>JSON.parse(localStorage.dk_quant_personal_pnl_v1||safeStorage.get('dk_quant_personal_pnl_v1'));
 window.asksOf={n:0,all:0,at:0}; // a click while the page is just asking is lost, and a slow machine takes longer: until the whole round was asked and is over
 window.again=async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));$('settings-open').click();for(let k=0;k<12;k++){const n=asksOf.all;document.querySelector('#okx-box [data-now]')?.click();await w(350);if(asksOf.all>n)break;}for(let k=0;k<40&&performance.now()-asksOf.at<700;k++)await w(100);await w(300);$('settings').classList.remove('visible');await w(500);};
 window.fill=(id,t,side,sz,p,fee,ccy)=>({instId:'BTC-USDT',tradeId:id,billId:id,side,fillSz:String(sz),fillPx:String(p),fee:String(fee),feeCcy:ccy,ts:String(t),fillTime:String(t),fillIdxPx:''});}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    def fresh(n='ipad13',w=1366,h=1024,seed=None,setup=''):
      touch=n!='pc';cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)))
      U=f'http://127.0.0.1:{H.server_port}/index.html';pg.goto(U)
      if seed:pg.evaluate("s=>localStorage.setItem('dk_quant_personal_pnl_v1',s)",seed);pg.reload()
      pg.wait_for_timeout(1300);E=pg.evaluate;E(JS);E(setup or '1');E("dkPnl.page(true)");E("$('settings-open').click()");pg.wait_for_timeout(200)
      for k in('key','secret','pass'):pg.locator(f'#okx-box [data-k={k}]').fill('abc')
      E("document.querySelector('#okx-box form').requestSubmit()");pg.wait_for_timeout(1800);E("$('settings').classList.remove('visible')");pg.wait_for_timeout(1300);return cx,pg,er
    N=lambda pg,k='day':pg.evaluate(f"num(net().{k})")
    # 1. No bitcoin at midnight, one bought at noon for 45,000; it is still 45,000.
    cx,pg,er=fresh(setup="D.trading=[{details:[{ccy:'BTC',eq:'1'},{ccy:'USDT',eq:'5000'}]}];D.fills=[fill('1',MID+12*36e5,'buy',1,45000,0,'BTC')]");x=pg.evaluate('net()');ok('bought at noon, price unchanged: nothing earned (was +2,000)',abs(N(pg))<1 and x['eq']=='$50,000.00' and x['est']=='估算',x);cx.close()
    # 2. One held since yesterday, sold for 46,000, fee 46.
    cx,pg,er=fresh(setup="D.trading=[{details:[{ccy:'USDT',eq:'45954'}]}];D.fills=[fill('1',MID+6*36e5,'sell',1,46000,-46,'USDT')]");x=pg.evaluate('net()');ok('sold in the day: the gain stays, less the fee (was 0)',abs(N(pg)-2954)<1,x);cx.close()
    # 3. Paid in today; then a sum the exchange does not list
    cx,pg,er=fresh(setup="D.funding=[{ccy:'USDT',bal:'10500'}];D.dep=[{depId:'9',ts:String(MID+36e5),ccy:'USDT',amt:'500',state:'2'},{depId:'8',ts:String(MID+72e5),ccy:'USDT',amt:'70',state:'0'}];D.wd=[{wdId:'7',ts:String(MID+36e5),ccy:'USDT',amt:'40',state:'-2'}]");x=pg.evaluate('net()');ok('paid in: no profit, and it says so; not credited or cancelled ones do not count',abs(N(pg))<1 and '转入 $500.00' in x['src'],x)
    pg.evaluate("D.funding=[{ccy:'USDT',bal:'11300'}]");pg.evaluate('again()');x=pg.evaluate('net()');f=pg.evaluate("cfg().flows.map(f=>[f.id[0],Math.round(f.usd)])");ok('800 more, not listed: no profit either',abs(N(pg))<1 and x['eq']=='$11,300.00' and f==[['d',500],['j',800]],[x['day'],f])
    pg.evaluate("D.dep.push({depId:'10',ts:String(Date.now()-3e5),ccy:'USDT',amt:'800',state:'2'})");pg.evaluate('again()');f=pg.evaluate("cfg().flows.map(f=>[f.id,Math.round(f.usd)])");ok('listed later: counted once',f==[['d9',500],['d10',800]] and abs(N(pg))<1,f)
    pg.evaluate("D.fills=[fill('5',Date.now()-2000,'buy',.1,45100,0,'BTC')];D.trading=[{details:[{ccy:'BTC',eq:'.1'}]}];D.funding=[{ccy:'USDT',bal:'6790'}]");pg.evaluate('again()');f=pg.evaluate("cfg().flows.length");ok('a trade is no payment; its spread is a loss',f==2 and abs(N(pg)+10)<1,[f,pg.evaluate('net()')])
    pg.evaluate("D.dep=[];D.wd=[];fail.dep=1;D.funding=[{ccy:'USDT',bal:'5790'}]");pg.evaluate('again()');f=pg.evaluate("cfg().flows.map(f=>Math.round(f.usd))");ok('the list refused: taken out is still seen',f[-1]==-1000 and abs(N(pg)+10)<1,f)
    pg.evaluate("(()=>{$('pnl-other').click();const e=$('pnl-editor');e.hidden=false;const i=document.querySelector('[data-pnl-symbol=USDT] input')||null;if(i)i.value='300';$('pnl-save').click()})()");pg.wait_for_timeout(1500);x=pg.evaluate('net()');ok('typed in by hand: no profit',abs(N(pg)+10)<1 and N(pg,'eq')>10580,x);cx.close();ok('no errors so far',not er,er[:3])
    # 4. Two midnights: 1 bitcoin, 10,000 borrowed; interest 2 and a trade fee 5, 400 paid in, price 45,000 -> 45,500. Old days stay.
    seed="{\"rows\":[],\"debt\":0,\"fx\":7,\"ccy\":\"USD\",\"since\":1790000000000,\"archive\":{\"2026-12-20\":{\"v\":123,\"estimated\":true},\"2026-12-24\":{\"v\":77,\"estimated\":true}}}"
    for n,w,h in(('ipad13',1366,1024),('phone',440,956),('pc',1600,900)):
      cx,pg,er=fresh(n,w,h,seed,"D.trading=[{details:[{ccy:'BTC',eq:'1'}]}];D.loan=[{collateralData:[],loanData:[{ccy:'USDT',amt:'10000'}],collateralNotionalUsd:'45000',loanNotionalUsd:'10000',curLTV:'.2',marginCallLTV:'.7',liqLTV:'.8'}]");x=pg.evaluate('net()');ok(n+' before the first record: estimate, dashed',x['est']=='估算' and '倒推' in x['note'],x)
      pg.evaluate("off+=10*36e5-Date.now()%36e5+2000");pg.wait_for_timeout(400);pg.evaluate('again()');pg.wait_for_timeout(1500);x=pg.evaluate('net()');s=pg.evaluate("cfg().snaps");ok(n+' first midnight written down',s.get('2026-12-26',{}).get('v')==35000 and x['est']=='' and abs(N(pg))<1,[s,x])
      pg.evaluate("off+=8*36e5");pg.wait_for_timeout(300);pg.evaluate('again()');pg.evaluate("px=45500;quote();D.loan[0].loanData[0].amt='10002';D.trading=[{details:[{ccy:'BTC',eq:'1'},{ccy:'USDT',eq:'395'}]}];D.dep=[{depId:'20',ts:String(Date.now()-6e4),ccy:'USDT',amt:'400',state:'2'}]");pg.evaluate('again()');x=pg.evaluate('net()');ok(n+' in the day: price, interest and fee count, the deposit does not',abs(N(pg)-493)<.6 and '转入 $400.00' in x['src'],x)
      pg.evaluate("off+=16*36e5-Date.now()%36e5+1500");pg.wait_for_timeout(400);pg.evaluate('again()');pg.wait_for_timeout(1500);a=pg.evaluate("cfg().archive");ok(n+' the day is kept as real',abs(a['2026-12-26']['v']-493)<.6 and a['2026-12-26'].get('real')==1,a.get('2026-12-26'));ok(n+' old days untouched',a['2026-12-20']['v']==123 and a['2026-12-24']['v']==77)
      pg.evaluate("$('pnl-cal-open').click()");pg.wait_for_timeout(500);c=pg.evaluate("[...document.querySelectorAll('#pc-grid .pc-cell')].filter(e=>e.querySelector('b').textContent!=='—').map(e=>e.querySelector('small').textContent+(e.querySelector('b').classList.contains('est')?'e':'r'))");ok(n+' calendar: estimated ones paler','20e' in c and '24e' in c and '26r' in c and '27r' in c and '日是估算' in pg.evaluate("$('pc-covered').textContent"),c);pg.screenshot(path=f'/tmp/v108_{n}_cal.png');pg.evaluate("$('pc-close').click()")
      pg.evaluate("document.querySelector('[data-pnl-days=\"7\"]').click()");pg.wait_for_timeout(1200);ok(n+' week: recorded and estimated apart',pg.evaluate("net().note")=='有几段是估算的，按住会标“估”',pg.evaluate("net().note"));pg.screenshot(path=f'/tmp/v108_{n}_week.png');ok(n+' no errors',not er,er[:3]);cx.close()
    b.close()
finally:H.shutdown();print('bad',bad)
sys.exit(1 if bad else 0)
