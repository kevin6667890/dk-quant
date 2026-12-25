# V111, the second reviewer's list: profit and loss with contracts at OKX, quotes of other sites run where they can't reach the page,
# TradingView without its script, coverage in the menu, labels. python3 tools/v111.py
import os,re,sys,json,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0;src=open(R+'/tools/v108.py',encoding='utf-8').read();WS=re.search(r'WS="""(.*?)"""',src,re.S).group(1);JS=re.search(r"JS=r'''(.*?)'''",src,re.S).group(1)
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,'' if c else x,flush=True)
SPY="try{parent.stolen=parent.localStorage.length}catch(e){};try{parent.document.title='x'}catch(e){};try{top.stolen=1}catch(e){};try{window.own=localStorage.length}catch(e){};"
def outside(route):
  u=route.request.url;seen.append((u,route.request.frame.parent_frame is not None))
  if 'gtimg' in u:
    names=re.search(r'q=([\w,]+)',u).group(1).split(',');b=SPY+''.join('v_%s="1~x~%s~%s~3500.00~0~0'%(n,n,'7.12' if n=='whUSDCNY' else '3558.12')+('~20261225155900' if n=='whUSDCNY' else '~-0.72'+'~0'*24+'~20261225150000')+'";' for n in names);return route.fulfill(status=200,content_type='text/javascript',body=b)
  cb=re.search(r'cb=(\w+)',u).group(1)
  if 'ulist' in u:d={'data':{'diff':[{'f2':39000.5,'f3':.5,'f12':i.split('.')[1],'f13':int(i.split('.')[0]),'f124':1766690000} for i in re.search(r'secids=([^&]+)',u).group(1).split(',')]}}
  else:d={'data':None}
  route.fulfill(status=200,content_type='text/javascript',body=SPY+cb+'('+json.dumps(d)+')')
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    def fresh(setup='1',keys=True,**k):
      cx=b.new_context(**{**dict(viewport=dict(width=1366,height=1024),screen=dict(width=1366,height=1024),has_touch=True,is_mobile=True,timezone_id='America/Toronto'),**k});cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route(re.compile('gtimg|eastmoney'),outside)
      pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(2500);E=pg.evaluate
      if keys:
        E(JS);E("D.config=[{perm:'read_only',ip:'52.196.236.117',uid:'111'}];D.bills=[]");E(setup);E("dkPnl.page(true)");E("$('settings-open').click()");pg.wait_for_timeout(200)
        for x in('key','secret','pass'):pg.locator(f'#okx-box [data-k={x}]').fill('abc')
        E("document.querySelector('#okx-box form').requestSubmit()");pg.wait_for_timeout(1800);E("$('settings').classList.remove('visible')");pg.wait_for_timeout(1300);E("off+=(()=>{const n=Date.now(),d=Date.parse('2026-12-26T05:00:00Z');return d>n?d-n+1500:d+864e5-n+1500})()");pg.wait_for_timeout(300);E('again()');pg.wait_for_timeout(1200)
      return cx,pg,er
    seen=[];N=lambda pg:pg.evaluate("num(net().day)");go=lambda pg,h:(pg.evaluate(f'off+={h}*36e5'),pg.wait_for_timeout(200),pg.evaluate('again()'),pg.evaluate('again()'))
    T="D.trading=[{upl:'%s',details:[{ccy:'USDT',eq:'%s',upl:'%s'}]}]"
    cx,pg,er=fresh(T%('0','10000','0'));go(pg,9);ok('nothing happened',N(pg)==0,N(pg))
    pg.evaluate(T%('-400','9600','-400'));pg.evaluate('again()');a=N(pg);pg.evaluate(T%('-1000','9000','-1000'));pg.evaluate('again()');x=pg.evaluate('net()');ok('a contract that loses 1,000 is a loss of 1,000',a==-400 and N(pg)==-1000 and '转出' not in x['src'],[a,x])
    pg.evaluate("D.bills=[{instType:'SWAP',ts:String(Date.now()),billId:'9'}]");pg.evaluate(T%('0','8950','0'));pg.evaluate('again()');x=pg.evaluate('net()');ok('closed: still a loss',N(pg)==-1050 and '转出' not in x['src'],x)
    pg.evaluate('off+=6e5');pg.evaluate('again()');pg.evaluate('again()');pg.evaluate("D.bills.unshift({instType:'SWAP',ts:String(Date.now()),billId:'10'})");pg.evaluate(T%('0','9250','0'));pg.evaluate('again()');ok('opened and closed between two looks: a gain of 300',N(pg)==-750,pg.evaluate('net()'))
    pg.evaluate(T%('-100','9150','-100'));pg.evaluate('again()');pg.evaluate("D.funding=[{ccy:'USDT',bal:'500'}];D.dep=[{depId:'1',ts:String(Date.now()-3e4),ccy:'USDT',amt:'500',state:'2'}]");pg.evaluate('again()');x=pg.evaluate('net()');ok('a listed deposit next to an open contract is no gain',N(pg)==-850 and '转入 $500.00' in x['src'],x)
    pg.evaluate('off+=6e5');pg.evaluate(T%('0','9150','0'));pg.evaluate('D.bills=[]');pg.evaluate('again()');pg.evaluate('again()');pg.evaluate("D.funding=[{ccy:'USDT',bal:'100'}]");pg.evaluate('again()');x=pg.evaluate('net()');ok('without contracts money that leaves unlisted is still no loss',N(pg)==-850,x);ok('no errors',not er,er);cx.close()
    for n,w,h in(('iPad',1366,1024),('phone',440,956)):
      seen.clear();cx,pg,er=fresh(keys=False,viewport=dict(width=w,height=h),screen=dict(width=w,height=h));pg.wait_for_timeout(5500);E=pg.evaluate
      ok(f'{n}: quotes arrive',E("state.sh?.price??Object.values(state).find(s=>s.provider?.startsWith('腾讯'))?.price")==3558.12 or E("Object.values(state).some(s=>s.provider?.startsWith('腾讯'))"),E("JSON.stringify(Object.values(state).map(s=>[s.provider,s.price]))"));ok(f'{n}: indices and the dollar',E("IDX.filter(x=>x.em).every(x=>idxState[x.k].p>0)") and E("cfg?.fx" if False else "document.getElementById('pnl-fx-input')?.value")=='7.12',E("JSON.stringify(idxState)"))
      ok(f'{n}: every outside script ran in the frame, none in the page',seen and all(f for _,f in seen),seen[:3]);ok(f'{n}: and found no way out of it',E("window.stolen===undefined&&document.title.startsWith('V')"));ok(f'{n}: frame takes no room, nothing left in it',E("OUT.frame.getBoundingClientRect().width")==0 and E("OUT.jobs.size")<=1);ok(f'{n}: no errors',not er,er)
      if n=='iPad':
        E("openTradingChart(assets.find(a=>a.type==='stock').id)");pg.wait_for_timeout(300);u=E("document.querySelector('#tv-chart-host iframe').src");ok('TradingView: its frame, no script',u.startswith('https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=zh_CN#%7B') and E("!document.querySelector('#tv-chart-host script')"),u);E("closeTradingChart()")
        E("openTileChart(assets.find(a=>a.type==='perp').id)");pg.wait_for_timeout(1500);E("markMessage({s:markCoin(livePanels[0]),px:5e4,cover:{n:1,long:45.3,short:48.8},liq:[],stops:[],done:[]})");pg.click('[data-mk=st]');pg.wait_for_timeout(200);t=E("document.querySelector('.mk-menu p').innerText");ok('coverage in the menu','45%' in t and '49%' in t,t);pg.locator('.mk-menu').screenshot(path='/tmp/v111_menu.png')
      cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:700])
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
