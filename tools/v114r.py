# V114, what the two reviews of 25 December found: payments that wait over a pause, over a price move, seen before they are listed, or
# called off; kept accounts of several devices; candles missed in the background; one box for a price that was passed; gold's hours.
# Invented exchanges. python3 tools/v114r.py [part ...]
import os,re,sys,json,time
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(R+'/tools/v114.py',encoding='utf-8').read();exec(compile(src[:src.index('# 4,001 trades')],'v114','exec'))
FRESH=re.search(r'    def fresh\(setup\):\n(?:      .*\n)+',open(R+'/tools/v114.py',encoding='utf-8').read()).group(0)
S9=open(R+'/tools/v109.py',encoding='utf-8').read();WS9=re.search(r'WS="""(.*?)"""',S9,re.S).group(1);JS9=re.search(r"JS=r'''(.*?)'''",S9,re.S).group(1)
def page9(b,w=1366,h=1024,touch=True):
  cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS9);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);pg.evaluate(JS9);return cx,pg,er
part=lambda k:len(sys.argv)<2 or k in sys.argv[1:]
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    if part('fund'):
      cx=b.new_context(viewport=dict(width=1366,height=1024),timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());asks=[]
      NOW=int(time.time()*1000);HR=36e5;pay=[(NOW-20*864e5+i*HR,c) for i in range(479) for c in 'ABCDEFG'];fl=[dict(coin='BTC',time=int(NOW-d*864e5),side=sd,sz='1',px='100',startPosition=st,closedPnl='0',fee='0',tid=int(d*10),dir='') for d,sd,st in((130,'B','0'),(120,'A','1'),(20,'B','0'),(.1,'A','1'))]
      def hl(route):
        q=route.request
        if q.method!='OPTIONS':
          j=json.loads(q.post_data);t=j['type'];x=None
          if t in('userFills','userFillsByTime'):x=[f for f in fl if f['time']>=j.get('startTime',0)];x=x[::-1] if t=='userFills' else x
          if t=='userFunding':x=[dict(time=int(t0),delta=dict(type='funding',coin=c,usdc='-1')) for t0,c in pay if t0>=j['startTime']][:500];asks.append(len(x))
          if x is not None:return route.fulfill(status=200,headers={'access-control-allow-origin':'*','content-type':'application/json'},body=json.dumps(x))
        api(route)
      cx.route('https://api.hyperliquid.xyz/**',hl);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;E(SETUP);E("window.paid=0;const P=Array.prototype.push;window.seenFund=[]");pg.click('#board-open');pg.wait_for_timeout(200);pg.click('.lb-tabs [data-d=acc]');pg.wait_for_timeout(1200);pg.locator('.ac-r').filter(visible=True).last.click();pg.wait_for_timeout(9000);t=E("document.querySelector('.lb-body').innerText")
      ok('funding in pages that end in the middle of a millisecond: read to the end',len(asks)==7 and asks[-1]<500 and '只读到' not in t,[asks,t[:400]]);ok('old rounds without funding: from which day it counts',bool(re.search(r'资金费从 \d+/\d+ 算起，更早的没扣',t)) and '和资金费' not in t,t[:900]);ok('fund: no errors',not er,er);cx.close()
    exec(compile('if 1:\n'+FRESH,'fresh','exec'))
    N=lambda pg:pg.evaluate("num(net().day)");F=lambda pg:pg.evaluate("cfg().flows.map(f=>[f.id[0],Math.round(f.usd),f.wait?1:0])");go=lambda pg,s,js='1':(pg.evaluate(js),pg.evaluate(f'off+={s}*1e3'),pg.wait_for_timeout(150),pg.evaluate('again()'))
    dep=lambda i,v,c='USDT':"D.dep.push({depId:'%s',ts:String(Date.now()-6e4),ccy:'%s',amt:'%s',state:'2'})"%(i,c,v);bal=lambda v,c=0:"D.funding=[{ccy:'USDT',bal:'%s'},{ccy:'BTC',bal:'%s'}]"%(v,c)
    if part('money'):
      # two listed coins on their way, the page asleep for ten minutes, the price 1% higher
      cx,pg,er=fresh(bal(10000));go(pg,60,dep(1,.5,'BTC'));a=N(pg);go(pg,600,bal(10000,.5)+';px=45450;quote()');ok('coins come in during a pause, the price has moved: no profit',a==0 and abs(N(pg))<=1 and not any(f[2] for f in F(pg)),[a,N(pg),F(pg)])
      # one is waiting, the page sleeps, another one comes with it
      go(pg,60,dep(2,5000));go(pg,600,bal(15700,.5)+';'+dep(3,700));go(pg,60);ok('one waiting, another one listed after the pause: no profit',abs(N(pg))<=1,[N(pg),F(pg)])
      # a withdrawal that is called off
      go(pg,60,"D.wd=[{wdId:'w1',ts:String(Date.now()-3e4),ccy:'USDT',amt:'5000',state:'0'}]");a=F(pg)[-1];go(pg,60,"D.wd[0].state='-2'");x=F(pg);go(pg,86400+900);go(pg,60);ok('a withdrawal called off: gone, no profit then or a day later',a==['w',-5000,1] and not any(f[0]=='w' for f in x) and not any(f[0]=='w' for f in F(pg)) and abs(N(pg))<=1,[a,x,N(pg),F(pg)]);ok('money: no errors',not er,er);cx.close()
      # contracts at OKX: the balance has it before the list does
      cx,pg,er=fresh("D.trading=[{upl:'-10',details:[{ccy:'USDT',eq:'10000',upl:'-10'}]}];D.bills=[{instType:'SWAP',ts:String(Date.now()),billId:'9'}]");go(pg,60);z=N(pg)
      go(pg,60,"D.funding=[{ccy:'USDT',bal:'5000'}]");a=N(pg);go(pg,60);go(pg,60,dep(9,5000));ok('with contracts, seen before it is listed: put right then',a==z+5000 and abs(N(pg)-z)<=1 and F(pg)[-1][2]==0,[z,a,N(pg),F(pg)]);ok('contracts: no errors',not er,er);cx.close()
    if part('base'):
      # away over midnight, no network at the first look: the day's gain comes a minute later by itself
      cx,pg,er=fresh(bal(1000,1));pg.evaluate("window.keepF=binanceFetch;window.tries=0;binanceFetch=async p=>{tries++;throw Error('off')};off+=30*36e5");pg.wait_for_timeout(1500);a=pg.evaluate('net()')
      pg.evaluate("binanceFetch=keepF;off+=2e4");pg.wait_for_timeout(700);c=pg.evaluate('net()');pg.evaluate("off+=5e4");pg.wait_for_timeout(1200);x=pg.evaluate('net()');ok('no start of the day at first: read again after a minute','缺失' in a['note'] and '缺失' in c['note'] and '缺失' not in x['note'] and x['day']!=a['day'],[a,c,x])
      pg.evaluate("binanceFetch=async p=>{tries++;throw Error('off')};off+=24*36e5;tries=0");
      for i in range(40):pg.evaluate("off+=3e5");pg.wait_for_timeout(120)
      n=pg.evaluate('tries');ok('without any answer it does not ask for ever',0<n<60,n);ok('base: no errors',not er,er);cx.close()
    if part('push'):
      # a price that rang is gone from the server's list; coins that change through another device must not send the old list
      cx,pg,er=page9(b);E=pg.evaluate;src=E("[...document.scripts].map(x=>x.textContent).find(t=>t.includes('dkPushCoins=()=>'))");i=src.index('dkPushCoins=()=>');f=src[i+len('dkPushCoins='):src.index('};',i)+2 if src[src.index('};',i)-1]!='}' else src.index('};',i)+1]
      x=E("f=>{let sent=[];const sub={},set={own:0},send=()=>sent.push('old list'),post=o=>sent.push(o.a);let resent=true;eval('('+f+')')();return [sent,resent]}",f);ok('coins changed elsewhere: the server is asked first',x==[['key'],False],[x,f]);ok('push: no errors',not er,er);cx.close()
    if part('gap'):
      # every minute +20; away for 20 minutes, 3 hours and 9 hours (over midnight), at first with 500 candles on the page
      cx,pg,er=page9(b);E=pg.evaluate;E("coinIv.btc='1m';openTileChart('btc')");pg.wait_for_timeout(900)
      look="(()=>{const c=livePanels[0],l=c.bars,i=indicatorsCached(c).cvd,t=l.at(-1).t;return {n:l.length,holes:l.filter((b,k)=>k&&b.t-l[k-1].t!==6e4).length,late:Math.round((Date.now()-t)/6e4),cvd:Math.round(i.at(-1)),should:Math.round((t+6e4-cvdDay(t))/6e4*20)}})()"
      for m in(20,180,540):
        E(f'off+={m}*6e4');E('fillLive(livePanels[0])');pg.wait_for_timeout(900);x=E(look);ok(f'{m} minutes in the background: no hole, the right CVD',x['holes']==0 and x['late']<=1 and abs(x['cvd']-x['should'])<=20 and x['n']<=600,x)
      E("livePanels[0].bars=livePanels[0].bars.filter((b,i,l)=>i<l.length-300||i>l.length-200)");E('fillLive(livePanels[0])');pg.wait_for_timeout(700);x=E(look);ok('a hole further back is filled too',x['holes']==0 and x['cvd']==x['should'],x);ok('gap: no errors',not er,er);cx.close()
    if part('box'):
      # the owner's picture of 25 December: 42 liquidated, 34 closed and 30 unknown at one price, another price with one of 71, one with
      # some still there. One box and one number for each price, box and rest side by side
      CH=re.search(r"CH=r'''(.*?)'''",open(R+'/tools/v105.py',encoding='utf-8').read(),re.S).group(1)
      for n,w,h in(('ipad13',1366,1024),('phone',440,956),('pc',1600,900)):
        cx,pg,er=page9(b,w,h,n!='pc');E=pg.evaluate;E(CH);pg.wait_for_timeout(700);E('setup()')
        E("(()=>{const P=CanvasRenderingContext2D.prototype,f=P.strokeRect;P.strokeRect=function(x,y,w,h){if(this.getLineDash().length)boxes.push([Math.round(x),Math.round(y),Math.round(w)]);return f.call(this,x,y,w,h)}})()")
        x=E("(markMessage({k:'whales',s:'BTC',px:49340,liq:[[S(49440),0,300],[S(49100),2000,0],[S(48900),900,0]],stops:[],done:[[49242,'l',42],[49242,'g',34],[49242,'u',30],[49217,'u',71],[49440,'g',250],[49390,'g',400],[49390,'u',500],[49290,'l',420],[49290,'g',60]].map(x=>[Date.now(),S(x[0]),...x.slice(1)])}),words=[],window.boxes=[],drawLive(c),{boxes,words:words.filter(w=>/万|千|亿/.test(w))})")
        ys=[q[1] for q in x['boxes']];gap=min([abs(a-c) for i,a in enumerate(ys) for c in ys[:i]] or [99]);ok(f'{n}: one box for each price, none over another',len(ys)==5 and gap>=8,x)
        t=' | '.join(x['words']);ok(f'{n}: the words','仓位没了 90万' in t and '已爆仓 42万' in t and '还剩 30万' in t and (n=='phone' or '10.6万' in x['words'] or '11万' in x['words']) and '4.2万' not in t and '3.4万' not in t,t);pg.screenshot(path=f'/tmp/v114r_{n}_box.png');ok(f'{n}: box, no errors',not er,er);cx.close()
    if part('gold'):
      for n,w,h in(('ipad13',1366,1024),('phone',440,956)):
        cx,pg,er=page9(b,w,h);E=pg.evaluate
        # New York time -> what it should say; October 27 and March 16: London and New York change their clocks on different days
        want={'2026-12-25T09:00-05:00':'shut','2026-12-25T19:00-05:00':'shut','2026-12-24T13:40-05:00':'post','2026-12-24T13:45-05:00':'shut','2026-12-24T19:00-05:00':'shut','2026-12-27T17:55-05:00':'shut','2026-12-27T18:00-05:00':'pre','2026-12-28T09:00-05:00':'post','2026-12-29T08:15-05:00':'pre','2026-12-29T08:20-05:00':'day','2026-12-29T11:55-05:00':'day','2026-12-29T12:00-05:00':'post','2026-12-29T17:00-05:00':'shut','2026-12-29T18:00-05:00':'pre','2026-12-30T02:00-05:00':'pre','2027-01-01T10:00-05:00':'shut','2027-01-09T10:00-05:00':'shut','2027-01-08T17:00-05:00':'shut','2027-01-18T10:00-05:00':'post','2027-01-18T14:30-05:00':'shut','2027-01-18T18:00-05:00':'pre','2027-03-16T12:30-04:00':'day','2027-03-16T13:00-04:00':'post','2027-03-25T19:00-04:00':'shut','2027-03-26T10:00-04:00':'shut','2027-06-15T11:55-04:00':'day','2027-06-15T12:00-04:00':'post','2027-11-02T12:30-04:00':'day'}
        got=E("l=>l.map(t=>session('gold',Date.parse(t)))",list(want));wrong=[(t,v,g) for (t,v),g in zip(want.items(),got) if v!=g];ok(f'{n}: gold, {len(want)} moments',not wrong,wrong)
        x=E("(sesPaint(),[$('tile-xau').querySelector('.ses')?.title,$('tile-xau').dataset.dim,$('tile-btc').querySelector('.ses')?.title??null])");ok(f'{n}: Christmas: the card says closed, bitcoin has no mark',x==['休市','2',None],x);pg.screenshot(path=f'/tmp/v114r_{n}_gold.png')
        E("coinIv.xau='15m';off+=5*864e5;openTileChart('xau')");pg.wait_for_timeout(1200);x=E("(()=>{words=[];drawLive(livePanels[0]);return words.filter(w=>/盘|休市/.test(w)).join()})()");ok(f'{n}: chart: its parts by name',(n=='phone' or '盘中' in x) and '盘后' in x and '美股' not in x,x);pg.screenshot(path=f'/tmp/v114r_{n}_goldchart.png');ok(f'{n}: gold, no errors',not er,er);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
