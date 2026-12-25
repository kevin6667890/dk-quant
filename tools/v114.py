# V114, the reviewer's list of 25 December: the last loan paid back, listed payments that have not come in (large, small, slow), an
# account whose trades and funding come in pages, position and steps in one. Invented exchanges. python3 tools/v114.py
import os,re
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(R+'/tools/accounts.py',encoding='utf-8').read();exec(compile(src[:src.index('try:\n  with sync')].replace('os.path.abspath(__file__)',repr(R+'/tools/x.py')),'accounts','exec'))
v108=open(R+'/tools/v108.py',encoding='utf-8').read();CLOCK=re.search(r'WS="""(.*?)"""',v108,re.S).group(1);JS=re.search(r"JS=r'''(.*?)'''",v108,re.S).group(1)
# 4,001 trades: 2,000 rounds of a minute each and one still open; one page of trades holds 2,000, one of funding 500
T0=int(now-20*D);LONG=[dict(coin='BTC',time=T0+i*6e4*7,side='AB'[i%2==0],sz='1',px=str(100 if i%2==0 else 101),startPosition=str(i%2),closedPnl=str(i%2),fee='0',tid=i,dir='') for i in range(4001)];pages=[];mode={'fund':'all'}
def big(route):
  q=route.request
  if q.method!='OPTIONS':
    b=json.loads(q.post_data);t=b['type'];x=None
    if t=='userFills':x=LONG[-2000:][::-1]
    elif t=='userFillsByTime':x=[f for f in LONG if b['startTime']<=f['time']<=b['endTime']][:2000];pages.append(len(x))
    elif t=='userFunding':
      if mode['fund']=='fail':return route.fulfill(status=500,headers={'access-control-allow-origin':'*'},body='')
      x=[dict(time=int(b['startTime']+i*36e5/ (20 if mode['fund']=='many' else .02)),delta=dict(type='funding',coin='BTC',usdc='0')) for i in range(500)];x=[f for f in x if f['time']<now]
    if x is not None:return route.fulfill(status=200,headers={'access-control-allow-origin':'*','content-type':'application/json'},body=json.dumps(x))
  api(route)
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    def fresh(setup):
      cx=b.new_context(viewport=dict(width=1366,height=1024),screen=dict(width=1366,height=1024),has_touch=True,is_mobile=True,timezone_id='America/Toronto');cx.add_init_script(CLOCK);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)))
      pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;E(JS);E("D.config=[{perm:'read_only',ip:'52.196.236.117',uid:'111'}];D.bills=[]");E(setup);E("dkPnl.page(true)");E("$('settings-open').click()");pg.wait_for_timeout(200)
      for x in('key','secret','pass'):pg.locator(f'#okx-box [data-k={x}]').fill('abc')
      E("document.querySelector('#okx-box form').requestSubmit()");pg.wait_for_timeout(1800);E("$('settings').classList.remove('visible')");pg.wait_for_timeout(1300);E("off+=(()=>{const n=Date.now(),d=Date.parse('2026-12-26T05:00:00Z');return d>n?d-n+1500:d+864e5-n+1500})()");pg.wait_for_timeout(300);E('again()');pg.wait_for_timeout(1200);E('off+=9*36e5');pg.wait_for_timeout(200);E('again()');E('again()');return cx,pg,er
    N=lambda pg:pg.evaluate("num(net().day)");F=lambda pg:pg.evaluate("cfg().flows.map(f=>[f.id[0],Math.round(f.usd),f.wait?1:0])");go=lambda pg,s,js='1':(pg.evaluate(js),pg.evaluate(f'off+={s}*1e3'),pg.wait_for_timeout(150),pg.evaluate('again()'))
    dep=lambda i,v:"D.dep.push({depId:'%s',ts:String(Date.now()-6e4),ccy:'USDT',amt:'%s',state:'2'})"%(i,v);bal=lambda v:"D.funding=[{ccy:'USDT',bal:'%s'}]"%v
    cx,pg,er=fresh("D.funding=[{ccy:'USDT',bal:'10000'}]");go(pg,60,dep(1,500));l=[N(pg)]
    for i in range(8):go(pg,170)
    l.append(N(pg));go(pg,3600);l.append(N(pg));ok('02 listed, not come in: 23 minutes and after a pause of an hour, no loss',l==[0,0,0],[l,F(pg)]);go(pg,60);go(pg,60,bal(10500));ok('02 come in: no gain',N(pg)==0 and F(pg)==[['d',500,0]] and '转入 $500.00' in pg.evaluate('net().src'),[N(pg),F(pg)])
    go(pg,60,dep(2,10));a=N(pg);go(pg,60);x=N(pg);go(pg,60,bal(10510));ok('03 ten dollars, listed first: nothing, before and after',[a,x,N(pg)]==[0,0,0] and F(pg)[-1]==['d',10,0],[a,x,N(pg),F(pg)])
    go(pg,60,bal(10522));a=N(pg);go(pg,60);go(pg,60,dep(3,12));ok('03 twelve dollars, seen before it is listed: put right then',a==12 and N(pg)==0 and F(pg)[-1]==['d',12,0],[a,N(pg),F(pg)])
    go(pg,60,dep(4,300)+';'+dep(5,15));go(pg,60,bal(10537));a=(N(pg),F(pg)[-2:]);go(pg,60,bal(10837));ok('two are waiting, the small one comes first',a==(0,[['d',300,1],['d',15,0]]) and N(pg)==0 and F(pg)[-2:]==[['d',300,0],['d',15,0]],[a,N(pg),F(pg)])
    go(pg,60,dep(6,80));go(pg,86400+600);go(pg,60);ok('a day later it counts as come in',F(pg)[-1][2]==0,F(pg));ok('no errors',not er,er);cx.close()
    # 01: 2,000 borrowed against 1 BTC, all paid back; every quarter minute only the loan is asked
    cx,pg,er=fresh("D.funding=[{ccy:'USDT',bal:'5000'}];D.loan=[{collateralData:[{ccy:'BTC',amt:'1'}],loanData:[{ccy:'USDT',amt:'2000'}],collateralNotionalUsd:'45000',loanNotionalUsd:'2000',curLTV:'.05',marginCallLTV:'.7',liqLTV:'.8'}]");a=pg.evaluate("[net().eq,num(net().day)]")
    pg.evaluate("window.low=[];setInterval(()=>low.push(net().eq),40)");pg.evaluate("D.loan=[];D.funding=[{ccy:'USDT',bal:'3000'},{ccy:'BTC',bal:'1'}]");
    for i in range(30):pg.evaluate("off+=3000");pg.wait_for_timeout(120)
    x=pg.evaluate("[net().eq,num(net().day),[...new Set(low)]]");ok('01 the last loan paid back: the same worth all the way, no invented payment',a[0]=='$48,000.00' and x[0]=='$48,000.00' and x[1]==a[1] and x[2]==['$48,000.00'] and not any(f[0]=='j' for f in F(pg)),[a,x,F(pg)]);ok('01 no errors',not er,er);cx.close()
    # 06, 07 and the position with its steps
    for n,w,h in (('phone',440,956),('iPad 13',1366,1024),('iPad 11',1194,834)):
      for m in ('all','many','fail'):
        if m!='all' and n!='phone':continue
        mode['fund']=m;pages.clear();cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=True,is_mobile=True,device_scale_factor=2,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route('https://api.hyperliquid.xyz/**',big);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);E=pg.evaluate;W=pg.wait_for_timeout;E(SETUP)
        if n=='phone':pg.click('.phone-nav [data-tab=liq]');W(200)
        pg.click('#board-open');W(200);pg.click('.lb-tabs [data-d=acc]');W(1200);pg.locator('.ac-r').filter(visible=True).last.click();W(3500 if m!='many' else 14000);t=E("document.querySelector('.lb-body').innerText")
        if m=='all':
          ok(f'{n}: 06 trades in pages: every round whole, each once',pages==[2000,3] and '100%2000 轮' in t and '共 2000 轮' in t and '开头' not in t,[pages,t[:500]]);ok(f'{n}: 07 funding whole: it says so','已扣手续费和资金费' in t and '没扣' not in t,t[:700]);ok(f'{n}: one place for positions, new name','持仓中' not in t and '去掉赚最多那轮，剩' in t and '加减仓 1 步' in t)
          pg.locator('button.ac-p').first.click();W(200);u=E("document.querySelector('.ac-p+.ac-s').innerText").replace('\n',' ');ok(f'{n}: a tap shows its steps','开多 1' in u and '已经落袋' in u and E("(()=>{const e=$('liq-board');return e.scrollWidth-e.clientWidth})()")<=0,u);cut=E("[...document.querySelectorAll('.ac-k small')].filter(e=>e.scrollWidth>e.clientWidth).map(e=>e.textContent)");ok(f'{n}: no name cut off',cut==[],cut);pg.screenshot(path=f"/tmp/v114_{n.replace(' ','')}.png");E("document.querySelector('.ac-p').scrollIntoView({block:'center'})");pg.screenshot(path=f"/tmp/v114_{n.replace(' ','')}_pos.png");pg.locator('button.ac-p').first.click();W(150);ok(f'{n}: and hides them',not E("!!document.querySelector('.ac-p+.ac-s')"))
        elif m=='many':ok('07 more funding than is read: up to which day',re.search(r'资金费只读到 \d+/\d+，之后的没扣',t) and '和资金费' not in t,t[:700]);pg.locator('.ac-o').first.click();W(150);ok('07 and in the round itself','没读全' in E("document.querySelector('.ac-s').innerText"))
        else:ok('07 funding refused: rounds stay, not called paid','资金费没读到，没扣' in t and '和资金费' not in t and '共 2000 轮' in t,t[:700])
        ok(f'{n} {m}: no errors',not er,er);cx.close()
    # the ones just liquidated: money lost; kept accounts; what the other devices get
    for n,w,h in (('phone',440,956),('small phone',375,812),('iPad 13',1366,1024),('iPad 11',1194,834),('PC',1920,1080)):
      ph='phone' in n;to=n!='PC';mode['fund']='all';cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=to,is_mobile=to,device_scale_factor=2 if to else 1,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route('https://api.hyperliquid.xyz/**',api);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));U=f'http://127.0.0.1:{H.server_port}/index.html';pg.goto(U);pg.wait_for_timeout(1200);E=pg.evaluate;W=pg.wait_for_timeout
      if n=='phone':E("localStorage.setItem('dk_sync',JSON.stringify({key:'k'.repeat(43),known:{},n:2}))");pg.reload();W(1500)
      start="()=>{(%s)();const f=SV.ws.send;window.syncs=[];SV.ws.send=x=>{const q=JSON.parse(x);if(q.op==='sync')syncs.push(q);f(x)}}"%SETUP;E(start);seg=lambda k:(pg.locator(f'[data-part={k}]').filter(visible=True).click(),W(500));T=lambda:E("document.querySelector('.lb-body').innerText")
      if n=='phone':E("dkSyncLink();dkSync({k:'y',ok:true,n:2,set:{},got:Object.keys(syncs.at(-1).set)})");ok('nothing kept: nothing told to the others','fav' not in E('syncs.at(-1).set') and 'marks' not in E('syncs.at(-1).set'),E('syncs'))
      if ph:pg.click('.phone-nav [data-tab=liq]');W(200)
      pg.click('#board-open');W(200);pg.click('.lb-tabs [data-d=acc]');W(1200);over=lambda:E("(()=>{const e=$('liq-board');return e.scrollWidth-e.clientWidth})()")
      if ph:seg('bust')
      t=[pg.locator('.ac-r:has([data-left])').filter(visible=True).nth(i).inner_text().replace('\n',' ') for i in (0,1)];ok(f'{n}: just liquidated: what was lost, the size small',('−$4.00万' in t[0]) and '仓位 $85.0万' in t[0] and '剩 $1.50万' in t[0] and '分 3 次' in t[0] and '还在算' in t[1],t);cut=E("[...document.querySelectorAll('.ac-r small,.ac-r .m')].filter(e=>e.offsetParent&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent).slice(0,3)");ok(f'{n}: nothing cut off, page not wider',cut==[] and over()<=0,[cut,over()]);pg.screenshot(path=f"/tmp/v114_{n.replace(' ','')}_bust.png")
      seg('fav');ok(f'{n}: nothing kept yet: it says how','还没有收藏' in T(),T()[:300]);seg('win');u=pg.locator('.ac-r').filter(visible=True).last.get_attribute('data-u');pg.locator('.ac-r').filter(visible=True).last.click();W(1500);ok(f'{n}: button beside the address, on one line',E("(()=>{const a=document.querySelector('.ac-h b').getBoundingClientRect(),c=document.querySelector('.ac-f').getBoundingClientRect();return c.left>=a.right&&c.right<=innerWidth&&c.height===44})()"));pg.click('.ac-f');W(150);ok(f'{n}: kept','★ 已收藏' in T() and E("dkFav.get()")==[u]);pg.click('[data-back]');W(400);seg('fav');W(500);t=T();ok(f'{n}: in the list with worth, gain and position',t.count('0x')>=1 and '净值 $1.50万' in t and '−$5,000' in t and 'BTC 多 $2.20万' in t and over()<=0,t[-300:]);pg.screenshot(path=f"/tmp/v114_{n.replace(' ','')}_fav.png")
      if n=='phone':
        W(1500);ok('told to the other devices',any(q.get('a')=='set' and q['set'].get('fav')==[u] for q in E('syncs')),E('syncs'));v='0x'+'cd'*20;E("dkSync({k:'y',got:['fav']})");E("v=>dkSync({k:'y',set:{fav:[v]}})",v);W(700);ok('one kept elsewhere appears here',E("dkFav.get()")==[v] and '0xcdcd' in T(),T()[-200:]);E("dkSync({k:'y',set:{fav:['javascript:1','0x12']}})");W(200);ok('rubbish is not taken',E("dkFav.get()")==[],E("dkFav.get()"));E("([u])=>dkFav.put([u])",[u]);W(300)
        E("dkFav.put(Array.from({length:40},(_,i)=>'0x'+String(i).padStart(40,'0')))");ok('30 at most, short enough to be shared',E("dkFav.get().length")==30 and E("JSON.stringify(dkFav.get()).length")<=1500 and E("dkFav.flip('0x'+'ef'.repeat(20))")==False);E("([u])=>dkFav.put([u])",[u])
      pg.reload();W(1500);ok(f'{n}: still kept after a new start',E("dkFav.get()")==[u]);E(SETUP)
      if ph:pg.click('.phone-nav [data-tab=liq]');W(200)
      pg.click('#board-open');W(200);pg.click('.lb-tabs [data-d=acc]');W(1200);seg('fav');W(500);pg.locator(f'.ac-r[data-u="{u}"]').filter(visible=True).last.click();W(1500);pg.click('.ac-f');W(150);pg.click('[data-back]');W(400);ok(f'{n}: taken off again','还没有收藏' in T(),T()[-200:]);ok(f'{n}: no errors',not er,er);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
