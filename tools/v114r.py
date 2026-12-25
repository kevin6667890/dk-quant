# V114, what the two reviews of 25 December found: payments that wait over a pause, over a price move, seen before they are listed, or
# called off; kept accounts of several devices; candles missed in the background; one box for a price that was passed; gold's hours.
# Invented exchanges. python3 tools/v114r.py [part ...]
import os,re,sys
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
    if part('gap'):
      # every minute +20; away for 20 minutes, 3 hours and 9 hours (over midnight), at first with 500 candles on the page
      cx,pg,er=page9(b);E=pg.evaluate;E("coinIv.btc='1m';openTileChart('btc')");pg.wait_for_timeout(900)
      look="(()=>{const c=livePanels[0],l=c.bars,i=indicatorsCached(c).cvd,t=l.at(-1).t;return {n:l.length,holes:l.filter((b,k)=>k&&b.t-l[k-1].t!==6e4).length,late:Math.round((Date.now()-t)/6e4),cvd:Math.round(i.at(-1)),should:Math.round((t+6e4-cvdDay(t))/6e4*20)}})()"
      for m in(20,180,540):
        E(f'off+={m}*6e4');E('fillLive(livePanels[0])');pg.wait_for_timeout(900);x=E(look);ok(f'{m} minutes in the background: no hole, the right CVD',x['holes']==0 and x['late']<=1 and abs(x['cvd']-x['should'])<=20 and x['n']<=600,x)
      E("livePanels[0].bars=livePanels[0].bars.filter((b,i,l)=>i<l.length-300||i>l.length-200)");E('fillLive(livePanels[0])');pg.wait_for_timeout(700);x=E(look);ok('a hole further back is filled too',x['holes']==0 and x['cvd']==x['should'],x);ok('gap: no errors',not er,er);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
