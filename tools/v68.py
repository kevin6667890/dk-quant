import os,subprocess,time,json,tempfile,sys
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
W='/home/claude/work/srv';R='/home/claude/dk-quant';D=tempfile.mkdtemp(prefix='st-',dir=W)
open(D+'/s.cjs','w').write(r"""
const http=require('http'),fs=require('fs'),c=require('crypto');let perm='read_only',seen=[],deny='',eth=0.5;
const K='11111111-2222-3333-4444-555555555555',S='22582BD0CFF14C41EDBF1AB98506286D',P='Pass!word1';
const now=()=>Date.now(),D={config:()=>[{perm,ip:'52.196.236.117',uid:'1'}],
'flexible-loan/loan-info':()=>[{ordId:'1',collateralData:[{ccy:'BTC',amt:'0.12'},{ccy:'ETH',amt:'3.2'}],collateralNotionalUsd:'10400',loanNotionalUsd:'3000',curLTV:'0.2885',marginCallLTV:'0.7374',liqLTV:'0.8374',loanData:[{ccy:'USDT',amt:'3000'}]}],
'interest-accrued':()=>Array.from({length:30},(_,i)=>({ccy:'USDT',interest:'0.021',interestRate:'0.061',loan:'3000',ts:String(now()-i*36e5)})),
'asset/balances':()=>[{ccy:'USDT',bal:'25'},{ccy:'BETH',bal:'0.1'},{ccy:'ZZZQ',bal:'5'},{ccy:'XNVDA',bal:'0.5'},{ccy:'RLUSD',bal:'3'}],'account/balance':()=>[{details:[]}],'savings/balance':()=>[{ccy:'ETH',amt:String(eth)},{ccy:'BTC',amt:'0.01'}],'orders-active':()=>[],
'asset-valuation':()=>[{totalBal:'11900',details:{funding:'178',trading:'0',earn:'1235'}}]};

let ro=1,byseen=[],F=[],C=[],T0=Date.now();const add=(id,side,sz,px,fee,ccy,inst='ETH-USDT',t=now(),idx='')=>F.unshift({instId:inst,tradeId:id,billId:String(F.length+1),side,fillSz:String(sz),fillPx:String(px),fee:String(fee),feeCcy:ccy,ts:String(t),fillTime:String(t),fillIdxPx:String(idx)});add('old','buy',5,999,0,'ETH','ETH-USDT',T0-6e5);
D['trade/fills']=()=>F;D['trade/fills-history']=()=>F;D['convert/history']=()=>C;
const BK='AbCdEfGh1234567890',BS='bybitSecretXYZ0987654321';
const BY={'query-api':()=>({readOnly:ro,ips:['52.196.236.117'],deadlineDay:-2}),'wallet-balance':()=>({list:[{totalEquity:String(640+0.47*25),accountMMRate:'0.0123',coin:[{coin:'USDC',equity:String(640+0.47*25),usdValue:'651',walletBalance:'640',unrealisedPnl:String(0.47*25)}]}]}),
'query-account-coins-balance':()=>({balance:[{coin:'USDT',walletBalance:'12.5'},{coin:'BTC',walletBalance:'0'}]}),'position/list':u=>({list:u.includes('USDC')?[{symbol:'ETHPERP',side:'Buy',size:'0.47',avgPrice:'2010.5',sessionAvgPrice:'1500',markPrice:'1525',unrealisedPnl:String(0.47*25),leverage:'2',liqPrice:'589.3'}]:[]})};
http.createServer((q,r)=>{const u=q.url;if(u.startsWith('/v5/')){byseen.push(q.method+' '+u);const h=q.headers,ok=(c,m,res={})=>r.end(JSON.stringify({retCode:c,retMsg:m,result:res})),t=+h['x-bapi-timestamp'];if(h['x-bapi-api-key']!==BK)return ok(10003,'x');if(t>now()+1000||t<now()-1e4)return ok(10002,'x');if(c.createHmac('sha256',BS).update(t+BK+'10000'+(u.split('?')[1]||'')).digest('hex')!==h['x-bapi-sign'])return ok(10004,'x');const k=Object.keys(BY).find(k=>u.split('?')[0].endsWith(k));return ok(0,'OK',BY[k](u))}if(u==='/byseen')return r.end(JSON.stringify(byseen));if(u.startsWith('/api/v5/')){const h=q.headers,ok=(code,msg,data=[])=>r.end(JSON.stringify({code,msg,data}));seen.push(q.method+' '+u);
 if(h['ok-access-key']!==K)return ok('50111','Invalid');if(h['ok-access-passphrase']!==P)return ok('50105','x');if(Math.abs(Date.parse(h['ok-access-timestamp'])-now())>3e4)return ok('50102','x');
 if(c.createHmac('sha256',S).update(h['ok-access-timestamp']+q.method+u).digest('base64')!==h['ok-access-sign'])return ok('50113','x');
 const k=Object.keys(D).find(k=>u.split('?')[0].endsWith(k));if(k===deny)return ok('50120','x');return k?ok('0','',D[k]()):ok('404','x')}
if(u.startsWith('/set?')){const x=new URLSearchParams(u.slice(5));if(x.has('buy'))add('n1','buy',1,1500,-0.001,'ETH'),D['flexible-loan/loan-info']=(o=>()=>{const r=o();r[0].collateralData[1].amt='4.199';return r})(D['flexible-loan/loan-info']);if(x.has('conv'))C.unshift({tradeId:'c1',side:'buy',baseCcy:'BTC',quoteCcy:'USDT',fillBaseSz:'0.02',fillQuoteSz:'940',fillPx:'47000',state:'fullyFilled',ts:String(now())}),D['asset/balances']=()=>[{ccy:'BTC',bal:'0.02'}];if(x.has('dep'))D['asset/balances']=()=>[{ccy:'BTC',bal:'0.07'}];if(x.has('sell'))add('n2','sell',0.5,1600,-0.8,'USDT'),eth=0;if(x.has('ro'))ro=+x.get('ro');if(x.has('perm'))perm=x.get('perm');if(x.has('deny'))deny=x.get('deny');if(x.has('eth'))eth=+x.get('eth');return r.end('ok')}if(u==='/seen')return r.end(JSON.stringify(seen));
const f=u.split('?')[0]==='/'?'index.html':u.slice(1).split('?')[0];try{let t=fs.readFileSync('%s/'+f);if(f==='index.html')t=String(t).replace('wss://52-196-236-117.sslip.io/liq','ws://127.0.0.1:8794/liq');r.setHeader('Content-Type',{html:'text/html',js:'text/javascript',json:'application/json',png:'image/png'}[f.split('.').pop()]);r.end(t)}catch{r.writeHead(404).end()}}).listen(9473);
"""%R)
A=subprocess.Popen(['node',D+'/s.cjs']);X=subprocess.Popen(['python3','/home/claude/tools/soaksrv2.py','1','9133',R+'/index.html'],stderr=subprocess.DEVNULL)
srv=lambda:subprocess.Popen(['node',R+'/server/liq.cjs'],env=dict(os.environ,NODE_PATH=W+'/node_modules',PORT='8794',STATE_DIRECTORY=D,ORIGINS='http://127.0.0.1:9473',OKX_REST='http://127.0.0.1:9473',BYBIT_REST='http://127.0.0.1:9473',BINANCE_REST='http://127.0.0.1:9133/x/fapi.binance.com'),stdout=open(D+'/log','a'))
S=srv();time.sleep(4)
from playwright.sync_api import sync_playwright
G="()=>{const c=JSON.parse(localStorage.dk_quant_personal_pnl_v1);return {auto:c.auto,rows:c.rows,debt:c.debt,eq:$('pm-eq').textContent,ltv:$('pm-ltv').textContent}}"
try:
  with sync_playwright() as p:
    b=p.webkit.launch();cx=b.new_context(viewport={'width':1180,'height':820},device_scale_factor=2,has_touch=True,is_mobile=True);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)))
    pg.goto('http://127.0.0.1:9473/');pg.evaluate("localStorage.dk_quant_personal_pnl_v1=JSON.stringify({rows:[{s:'BTC',q:0.13,c:60000},{s:'ETH',q:3.8,c:2000}],debt:2900,fx:7,ccy:'USD',since:Date.now()-864e5*3,archive:{}})");pg.reload();pg.wait_for_timeout(5000)
    pg.evaluate("$('pnl-open').click()");pg.wait_for_timeout(1200)
    V="()=>{const c=JSON.parse(localStorage.dk_quant_personal_pnl_v1),e=s=>dkPnl.price(s);return {eth:e('ETH'),eq:$('pm-eq').textContent,rows:c.rows.map(r=>[r.s,r.perp?'perp':'',+r.q.toFixed(4),r.c]),debt:c.debt}}"
    def go(box,vals):
      for n,v in vals:pg.locator(f'#{box} [data-k={n}]').fill(v)
      pg.locator(f'#{box} button.primary').tap();pg.wait_for_timeout(2500);l=pg.locator(f'#{box} [data-msg]');return pg.inner_text(f'#{box} [data-msg]') if l.count() else pg.inner_text(f'#{box}').replace('\n',' ')
    pg.evaluate("$('settings-open').click()");pg.wait_for_timeout(300)
    go('okx-box',[('key','11111111-2222-3333-4444-555555555555'),('secret','22582BD0CFF14C41EDBF1AB98506286D'),('pass','Pass!word1')]);pg.wait_for_timeout(2500);a=pg.evaluate(V);print('OKX only',a)
    go('bybit-box',[('key','AbCdEfGh1234567890'),('secret','bybitSecretXYZ0987654321')]);pg.wait_for_timeout(2500)
    C="()=>{const c=JSON.parse(localStorage.dk_quant_personal_pnl_v1);return {rows:c.rows.map(r=>[r.s,+r.q.toFixed(4),+r.c.toFixed(3)]),cost:c.cost,last:c.costLast}}"
    now=lambda:(pg.locator('#okx-box [data-now]').tap(),pg.wait_for_timeout(4000))
    now();print('start',pg.evaluate(C)['rows'],pg.inner_text('#okx-box').replace('\n',' ')[-150:])
    pg.request.get('http://127.0.0.1:9473/set?buy=1');now();r=pg.evaluate(C);print('bought 1 ETH @1500, fee .001 -> want',round((3.8*2000+1500)/(3.8+.999),3),[x for x in r['rows'] if x[0]=='ETH']);now();print('again, not counted twice',[x for x in pg.evaluate(C)['rows'] if x[0]=='ETH'])
    pg.request.get('http://127.0.0.1:9473/set?conv=1');now();print('converted .02 BTC for 940 -> want',round((.13*60000+940)/.15,3),[x for x in pg.evaluate(C)['rows'] if x[0]=='BTC'])
    pg.request.get('http://127.0.0.1:9473/set?sell=1');now();print('sold .5 ETH, cost stays',[x for x in pg.evaluate(C)['rows'] if x[0]=='ETH'],pg.inner_text('#okx-box').replace('\n',' ')[-140:])
    pg.request.get('http://127.0.0.1:9473/set?dep=1');now();pg.evaluate("$('settings-close').click()");pg.evaluate("$('pm-expand').click()");pg.wait_for_timeout(1500);print('.05 BTC deposited:',pg.inner_text('#pnl-holdings').replace('\n',' ')[:60])
    pg.evaluate("$('pnl-edit').click()");pg.locator('[data-pnl-symbol=BTC] input').nth(1).fill('55000');pg.evaluate("$('pnl-save').click()");pg.wait_for_timeout(800);print('typed 55000:',pg.inner_text('#pnl-holdings').replace('\n',' ')[:60],pg.evaluate(C)['cost']['ETH'])
    pg.evaluate("$('pnl-loan').scrollIntoView()");pg.wait_for_timeout(300);pg.screenshot(path=W+'/cost.png');pg.reload();pg.wait_for_timeout(9000);print('reload',pg.evaluate(C)['rows'],er);b.close()
finally:
  for q in(A,X,S):q.terminate()
