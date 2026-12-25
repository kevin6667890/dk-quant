# V110: the third review of the profit and loss: a deposit listed late, listed early (over midnight too), small ones, Bybit connected and
# disconnected in the day, another account behind the key, a coin that loses its price, the short windows, how far back is drawn.
# Shares the invented OKX and candles of v108.py. python3 tools/v110.py
import os,re,sys,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0;src=open(R+'/tools/v108.py',encoding='utf-8').read();WS=re.search(r'WS="""(.*?)"""',src,re.S).group(1);JS=re.search(r"JS=r'''(.*?)'''",src,re.S).group(1)
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
BY=r'''()=>{window.B={info:{readOnly:1,ips:['52.196.236.117'],deadlineDay:0,userID:7},wallet:{list:[{totalEquity:'2000',coin:[{coin:'USDT',equity:'2000',usdValue:'2000'}]}]},fund:{balance:[]},usdt:{list:[]},usdc:{list:[]},dep:{rows:[]},inner:{rows:[]},wd:{rows:[]}};const s=wire.send;wire.send=t=>{const q=JSON.parse(t);if(q.op==='bybit')setTimeout(()=>dkOkx({i:q.i,d:{retCode:0,result:B[q.p]}}),5);else s(t);};}'''
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    def keys(pg,box,names):
      pg.evaluate("$('settings-open').click()");pg.wait_for_timeout(200)
      for k in names:pg.locator(f'#{box} [data-k={k}]').fill('abc')
      pg.evaluate(f"document.querySelector('#{box} form').requestSubmit()");pg.wait_for_timeout(1800);pg.evaluate("$('settings').classList.remove('visible')");pg.wait_for_timeout(1300)
    def fresh(setup='1'):
      cx=b.new_context(viewport=dict(width=1366,height=1024),screen=dict(width=1366,height=1024),device_scale_factor=1,has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)))
      pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;E(JS);E(BY);E("D.config=[{perm:'read_only',ip:'52.196.236.117',uid:'111'}];D.funding=[{ccy:'USDT',bal:'10000'}]");E(setup);E("dkPnl.page(true)");keys(pg,'okx-box',('key','secret','pass'));return cx,pg,er
    N=lambda pg,k='day':pg.evaluate(f"num(net().{k})")
    def night(pg): # to one second past the next midnight, with a record
      pg.evaluate("off+=(()=>{const n=Date.now(),d=Date.parse('2026-12-26T05:00:00Z');return d>n?d-n+1500:d+864e5-n+1500})()");pg.wait_for_timeout(300);pg.evaluate('again()');pg.wait_for_timeout(1200)
    hours=lambda pg,h:(pg.evaluate(f"off+={h}*36e5"),pg.wait_for_timeout(200),pg.evaluate('again()'),pg.evaluate('again()'))
    # 01 listed 61 minutes after the balance showed it
    cx,pg,er=fresh();night(pg);ok('record at midnight',pg.evaluate("cfg().snaps['2026-12-26']?.v")==10000);hours(pg,12);pg.evaluate("window.at=Date.now();D.funding=[{ccy:'USDT',bal:'10500'}]");pg.evaluate('again()');a=N(pg)
    hours(pg,1.02);pg.evaluate("D.dep=[{depId:'1',ts:String(at),ccy:'USDT',amt:'500',state:'2'}]");pg.evaluate('again()');f=pg.evaluate("cfg().flows.map(f=>[f.id,f.usd])");ok('01 deposit listed after 61 minutes: once',a==0 and N(pg)==0 and f==[['d1',500]],[a,N(pg),f])
    # 02 listed before the balance shows it, midnight in between
    pg.evaluate("D.dep.push({depId:'2',ts:String(Date.now()-6e4),ccy:'USDT',amt:'300',state:'2'})");pg.evaluate('again()');x=pg.evaluate('net()');ok('02 listed first: no loss in the meantime',N(pg)==0 and '转入 $500.00' in x['src'],x)
    pg.evaluate("D.funding=[{ccy:'USDT',bal:'10800'}]");pg.evaluate('again()');x=pg.evaluate('net()');ok('02 then the balance: still nothing',N(pg)==0 and '转入 $800.00' in x['src'],x);pg.evaluate("off+=(()=>{const d=Date.parse('2026-12-27T05:00:00Z');return d-Date.now()-50000})()");pg.wait_for_timeout(200);pg.evaluate('again()');pg.evaluate("D.dep.push({depId:'3',ts:String(Date.now()-6e4),ccy:'USDT',amt:'250',state:'2'})");pg.evaluate('again()');w=pg.evaluate("cfg().flows.filter(f=>f.wait).length")
    pg.evaluate("off+=52000");pg.wait_for_timeout(1500);pg.evaluate('again()');s=pg.evaluate("cfg().snaps['2026-12-27']?.v");pg.evaluate("D.funding=[{ccy:'USDT',bal:'11050'}]");pg.evaluate('again()');x=pg.evaluate('net()');v=pg.evaluate("cfg().archive['2026-12-26']");ok('02 over midnight: neither day has a result from it',w>=1 and s==10800 and v['v']==0 and N(pg)==0 and '转入 $250.00' in x['src'],[w,s,v,x]);cx.close();ok('no errors',not er,er[:2])
    # 03, 08 a small one in a large account, the list refused; the short window
    cx,pg,er=fresh("D.funding=[{ccy:'USDT',bal:'100000'}];fail.dep=1");night(pg);hours(pg,3);pg.evaluate("D.funding=[{ccy:'USDT',bal:'100200'}]");pg.evaluate('again()');x=pg.evaluate("cfg().flows.map(f=>f.usd)");ok('03 200 dollars in an account of 100,000: seen',x==[200] and N(pg)==0,x)
    pg.evaluate("dkPnl.page(true);$('pnl-minimize').click();if($('pm-float').textContent==='浮动')$('pm-float').click();$('pm-chart-mode').value='3600000';$('pm-chart-mode').onchange()");pg.wait_for_timeout(1500);pg.evaluate("D.funding=[{ccy:'USDT',bal:'100260'}]");pg.evaluate('again()');pg.wait_for_timeout(700);w=pg.evaluate("[$('pm-window-label').textContent,num($('pm-window-pl').textContent)]");ok('08 last hour: payments are no profit',w[0].startswith('近1小时') and w[1]==0,w);cx.close();ok('no errors ',not er,er[:2])
    # 04 Bybit connected at noon and taken away again
    cx,pg,er=fresh("D.funding=[{ccy:'USDT',bal:'6000'}]");night(pg);hours(pg,14);keys(pg,'bybit-box',('key','secret'));x=pg.evaluate('net()');ok('04 connected in the day: 2,000 more, nothing earned',x['eq']=='$8,000.00' and N(pg)==0,x)
    pg.evaluate("$('settings-open').click();document.querySelector('#bybit-box [data-del]').click()");pg.wait_for_timeout(900);pg.evaluate("$('settings').classList.remove('visible')");pg.wait_for_timeout(900);x=pg.evaluate('net()');ok('04 taken away: nothing lost',x['eq']=='$6,000.00' and N(pg)==0,x)
    # 05 another OKX account
    pg.evaluate("D.fills=[fill('1',Date.now()-36e5,'buy',.01,45000,0,'BTC')];D.dep=[{depId:'5',ts:String(Date.now()-36e5),ccy:'USDT',amt:'40',state:'2'}]");pg.evaluate('again()');a=pg.evaluate("[cfg().legs.length,cfg().flows.filter(f=>f.id==='d5').length,cfg().uid.okx]")
    pg.evaluate("$('settings-open').click();document.querySelector('#okx-box [data-del]').click()");pg.wait_for_timeout(600);pg.evaluate("$('settings').classList.remove('visible');D.config[0].uid='222';D.fills=[];D.dep=[];D.funding=[{ccy:'USDT',bal:'900'}]");keys(pg,'okx-box',('key','secret','pass'));z=pg.evaluate("[cfg().legs.length,cfg().flows.filter(f=>f.id==='d5').length,cfg().uid.okx,Object.keys(cfg().archive).length>0]");x=pg.evaluate('net()');ok('05 another account: trades and payments of the old one are gone, the calendar stays',a==[1,1,'111'] and z==[0,0,'222',True] and x['eq']=='$900.00' and abs(N(pg))<1,[a,z,x]);cx.close();ok('no errors  ',not er,er[:2])
    # 06 a coin that had a price
    cx,pg,er=fresh("D.funding=[{ccy:'USDT',bal:'10000'},{ccy:'QQZ',bal:'5'},{ccy:'DUST',bal:'9'}];window.known=1;const p0=dkPnl.price;dkPnl.price=s=>s==='QQZ'?(known?100:null):p0(s)");pg.evaluate('again()');pg.evaluate("known=0");pg.evaluate("off+=9*36e5");pg.wait_for_timeout(200);pg.evaluate('again()');night(pg);x=pg.evaluate("[cfg().snaps,cfg().okxHole,net().st]");ok('06 a coin has lost its price: nothing is written down as real, and it says so',x[0].get('2026-12-26') is None and x[1]==['QQZ'] and 'QQZ' in x[2],x);cx.close()
    # 09 a year: only as far as trades are known
    cx,pg,er=fresh("D.older=[]");pg.evaluate("document.querySelector('[data-pnl-days=\"365\"]').click()");pg.wait_for_timeout(1500);x=pg.evaluate("[$('pnl-chart-start').textContent,net().note]");ok('09 a year: drawn from where trades are known',x[0].startswith('9/2') and '更早没有成交记录' in x[1],x);cx.close();ok('no errors   ',not er,er[:2])
    b.close()
finally:H.shutdown();print('bad',bad)
sys.exit(1 if bad else 0)
