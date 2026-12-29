# V116: rewards at OKX are profit, deposits are not; what is left of a liquidated account is read again after five minutes; an account
# whose trades don't have the liquidation is not named. Invented exchanges. python3 tools/v116.py
import json,os,re,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(R+'/tools/v114.py',encoding='utf-8').read();exec(compile(src[:src.index('# 4,001 trades')],'v114','exec'))
FRESH=re.search(r'    def fresh\(setup\):\n(?:      .*\n)+',open(R+'/tools/v114.py',encoding='utf-8').read()).group(0)
try:
  with sync_playwright() as p:
    b=p.webkit.launch();exec(compile('if 1:\n'+FRESH,'fresh','exec'))
    N=lambda pg:pg.evaluate("num(net().day)");F=lambda pg:pg.evaluate("cfg().flows.map(f=>[f.id[0],Math.round(f.usd)])");go=lambda pg,s,js='1':(pg.evaluate(js),pg.evaluate(f'off+={s}*1e3'),pg.wait_for_timeout(150),pg.evaluate('again()'))
    bal=lambda v,c=0:"D.funding=[{ccy:'USDT',bal:'%s'},{ccy:'BTC',bal:'%s'}]"%(v,c);bill=lambda i,k,v,c='USDT':"(D.gifts||=[]).unshift({billId:'%s',type:'%s',ts:String(Date.now()),ccy:'%s',balChg:'%s',bal:'1'})"%(i,k,c,v)
    cx,pg,er=fresh(bal(10000)+";D.gifts=[];window.sentG=0;const S0=wire.send;wire.send=t=>{if(JSON.parse(t).p==='gifts')sentG++;return S0(t)};1");go(pg,60);go(pg,60);ok('nothing strange: the bills are not asked',N(pg)==0 and pg.evaluate('sentG')==0,[N(pg),pg.evaluate('sentG')])
    go(pg,60,bill(1,48,300)+';'+bal(10300))
    for _ in range(20): # a slow machine needs a moment more
      if N(pg)==300:break
      pg.wait_for_timeout(250)
    ok('an event reward of 300: profit',N(pg)==300 and not any(f[0]=='j' for f in F(pg)),[N(pg),F(pg)])
    go(pg,60,bill(2,150,40)+';'+bill(3,300,35)+';'+bal(10375));ok('two rebates between two looks: profit',N(pg)==375 and not any(f[0]=='j' for f in F(pg)),[N(pg),F(pg)])
    go(pg,60,bill(4,229,.01,'BTC')+';'+bal(10375,.01))
    if N(pg)!=825:go(pg,60) # now and then the bills are asked only with the next refresh, a minute later
    ok('an airdrop of a coin: profit',N(pg)==825,[N(pg),F(pg)])
    go(pg,60,"D.dep.push({depId:'d1',ts:String(Date.now()-3e4),ccy:'USDT',amt:'5000',state:'2'});"+bill(5,1,5000)+';'+bal(15375,.01));ok('a deposit: no profit',N(pg)==825 and ['d',5000] in F(pg),[N(pg),F(pg)])
    go(pg,60,bill(6,21,700)+';'+bal(16075,.01));ok('from a sub-account, no reward: as before, no profit',N(pg)==825 and ['j',700] in F(pg),[N(pg),F(pg)]);k=pg.evaluate('sentG')
    for i in range(8):go(pg,60)
    ok('looked up five times at most, not for ever',0<pg.evaluate('sentG')-k<=4 and ['j',700] in F(pg),[k,pg.evaluate('sentG')])
    go(pg,60,"D.dep.push({depId:'d2',ts:String(Date.now()-3e4),ccy:'USDT',amt:'2000',state:'2'});"+bill(7,48,150)+';'+bal(18225,.01));ok('a deposit and a reward at once: only the reward is profit',N(pg)==975,[N(pg),F(pg)])
    pg.evaluate("fail.gifts=1");go(pg,60,bill(8,48,90)+';'+bal(18315,.01));ok('bills not readable: as before, no error',N(pg)==975 and ['j',90] in F(pg),[N(pg),F(pg)]);pg.evaluate("delete fail.gifts");go(pg,60);ok('readable again: put right',N(pg)==1065,[N(pg),F(pg)]);ok('money: no errors',not er,er);cx.close()
    # the money that is left: the exchange's answer changes
    worth={'v':'15000','n':0}
    def hl(route):
      q=route.request
      if q.method!='OPTIONS' and json.loads(q.post_data)['type']=='clearinghouseState':
        j=json.loads(q.post_data);worth['n']+=1;return route.fulfill(status=200,headers={'access-control-allow-origin':'*','content-type':'application/json'},body=json.dumps(dict(marginSummary=dict(accountValue=worth['v'] if not j.get('dex') else '0'),assetPositions=[],time=0)))
      api(route)
    cx=b.new_context(viewport=dict(width=1366,height=1024),screen=dict(width=1366,height=1024),has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.add_init_script(CLOCK);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route('https://api.hyperliquid.xyz/**',hl);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;W=pg.wait_for_timeout
    E("()=>{const si=setInterval;window.setInterval=(f,ms)=>si(f,ms===3e4?300:ms)}");E(SETUP);E("setInterval(()=>{SV.ready=true;HOME.last=Date.now()},100)");pg.click('#board-open');W(200);pg.click('.lb-tabs [data-d=acc]');W(2500);L=lambda:E("document.querySelector('[data-left]').textContent")
    ok('what is left',L()=='$1.50万',L());n=worth['n'];worth['v']='900';E('off+=2*6e4');W(800);ok('two minutes later: nothing asked again',worth['n']==n and L()=='$1.50万',[n,worth['n'],L()])
    E('off+=4*6e4');W(2500);ok('after five minutes on the screen: the new amount, without a touch',L()=='$900' and 0<worth['n']-n<=4,[L(),worth['n']-n]);y=E("document.querySelector('#liq-board').scrollTop=200");E('off+=6*6e4');W(1500);ok('the place on the page is kept',E("document.querySelector('#liq-board').scrollTop")>0 or E("(()=>{const e=$('liq-board');return e.scrollHeight<=e.clientHeight+1})()"))
    m=worth['n'];E("document.querySelector('.lb-x').click()");E('off+=40*6e4');W(900);ok('closed: nothing is asked',worth['n']==m,[m,worth['n']]);ok('left: no errors',not er,er)
    # whose liquidation: the server names nobody, or somebody whose trades don't have it
    for name,x,many,want in (('two fit equally well','null',True,'认不准是谁的'),('his trades do not have it',"[Date.now()-36e5*50,'BTC','SELL',86300,2,'0x'+'ab'.repeat(20)]",False,'认不准是谁的')):
      E(SETUP);E("([x,many])=>{const f=SV.ws.send;SV.ws.send=m=>{const q=JSON.parse(m);if(q.op==='traders'&&q.a==='who'){window.whoQ=q;setTimeout(()=>dkTraders({k:'traders',a:'who',i:q.i,x:eval(x),many}),30);return}return f(m)}}",[x,many]);E("binanceFetch=async p=>{const u=new URL('http://x'+p),t=+u.searchParams.get('startTime');return Array.from({length:16},(_,i)=>[t+i*6e4,'100','101','99','100','5',0,'500',1,'2','250','0'])}")
      E("()=>{const b=document.createElement('div');b.id='tst';document.querySelector('.lb-body').replaceChildren(b);dkAcc.show(b,document.createElement('span'),{review:[Date.now()-36e5*50,'Hyperliquid','BTC',86300,1]})}");W(2500);t=E("$('tst').innerText");ok(name+': nobody is named',want in t and '看这个账户' not in t and E('whoQ.long')==1,t[-200:])
    ok('whose: no errors',not er,er);cx.close();b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
