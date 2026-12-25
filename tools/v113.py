# V113: on a phone the board keeps its place while another page is looked at, and a finger on a line shows time and amount.
# Invented exchange, server and account, taken from accounts.py and v108.py. python3 tools/v113.py
import os,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(R+'/tools/accounts.py',encoding='utf-8').read();exec(compile(src[:src.index('try:\n  with sync')].replace('os.path.abspath(__file__)',repr(R+'/tools/x.py')),'accounts','exec'))
import re
v108=open(R+'/tools/v108.py',encoding='utf-8').read();CLOCK=re.search(r'WS="""(.*?)"""',v108,re.S).group(1);JS=re.search(r"JS=r'''(.*?)'''",v108,re.S).group(1)
EV="([s,k,fx,fy,type])=>{const e=document.querySelector(s),r=e.getBoundingClientRect();(e.querySelector('svg')||e).dispatchEvent(new PointerEvent(k,{bubbles:true,cancelable:true,pointerId:7,pointerType:type,clientX:r.left+r.width*fx,clientY:r.top+r.height*fy}))}"
GOT="(()=>{window.texts=[];const P=CanvasRenderingContext2D.prototype,f=P.fillText;P.fillText=function(t){if(this.canvas.id==='pnl-canvas')texts.push(t);return f.apply(this,arguments)}})()"
LONG=BOARD.replace('d:0,','d:7,').replace("c:[['BTC',3e6,1e6,9]]","c:Array.from({length:12},(_,i)=>['C'+i,9e6-i*1e5,0,9,1e5])")
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h,touch in (('phone',440,956,1),('small phone',375,812,1),('iPad 13',1366,1024,1),('iPad 11',1194,834,1),('PC',1920,1080,0)):
      ph='phone' in n;cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=bool(touch),is_mobile=bool(touch),device_scale_factor=2 if touch else 1,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route('https://api.hyperliquid.xyz/**',api);cx.route('**/fapi/v1/klines*',kl)
      pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);E=pg.evaluate;W=pg.wait_for_timeout;T=lambda:E("document.querySelector('.lb-body').innerText");top=lambda:E("$('liq-board').scrollTop");tab=lambda t:(pg.click(f'.phone-nav [data-tab={t}]'),W(400))
      E(SETUP);E("window.boards=0;(()=>{const f=SV.ws.send;SV.ws.send=x=>{if(JSON.parse(x).op==='board')boards++;f(x)}})()")
      if ph:tab('liq')
      pg.click('#board-open');W(200);E(BOARD);W(200)
      if ph:
        pg.click('.lb-tabs [data-d="7"]');W(200);E(LONG);W(200);E("$('liq-board').scrollTop=300");a=(T(),top());tab('home');c=E('boards');ok(f'{n}: other page: the board is out of sight',E("$('liq-board').hidden") and E("$('grid').offsetHeight")>200);W(5600);ok(f'{n}: and nothing is asked for it',E('boards')==c,[c,E('boards')]);tab('pnl');tab('set');E("$('settings').classList.remove('visible')");W(300);tab('liq');ok(f'{n}: back at 7 days, same place',(T(),top())==a and a[1]>0 and E("document.querySelector('.lb-tabs [aria-pressed=true]').dataset.d")=='7',[a[1],top()]);ok(f'{n}: and asked for again',E('boards')>c);E(LONG.replace('9e6','8e6'));W(300);ok(f'{n}: new numbers, same place',abs(top()-a[1])<2 and '$800万' in T(),[top(),a[1]])
        tab('liq');ok(f'{n}: the button once more: the list',E("$('liq-board').hidden") and E("$('market-liq').offsetHeight")>200);tab('home');tab('liq');ok(f'{n}: closed stays closed',E("$('liq-board').hidden"));pg.click('#board-open');W(200);E(BOARD)
      pg.click('.lb-tabs [data-d=acc]');W(1200)
      if ph:
        pg.click('[data-part=lose]');W(300);pg.locator('.ac-cols [data-w=day]').click();W(300);E("$('liq-board').scrollTop=500");a=top();tab('home');tab('liq');ok(f'{n}: the losers, 24 hours, same place',abs(top()-a)<2 and a>300 and '−$1,800万' in T(),[a,top()]);pg.locator('[data-part=win]').first.click();W(300)
      pg.locator('.ac-r').filter(visible=True).last.click();W(1800);pg.locator('.ac-o').nth(1).click();W(150)
      if ph:
        E("$('liq-board').scrollTop=700");a=(T(),top());tab('home');W(300);tab('liq');ok(f'{n}: an account with a round opened, same place',(T(),top())==a and a[1]>300 and E("!!document.querySelector('.ac-s')"),[a[1],top()])
        k=len(asked);E("(()=>{const D=Date.now;window.undo=()=>Date.now=D;Date.now=()=>D()+9e4})()");tab('home');tab('liq');W(900);ok(f'{n}: after a minute and a half newer numbers, same place',asked[k:].count('portfolio')==1 and 'userFills' not in asked[k:] and abs(top()-a[1])<2 and E("!!document.querySelector('.ac-s')"),[asked[k:],top()]);E('undo()')
      # the finger
      E("$('liq-board').scrollTop=0");kind='touch' if touch else 'mouse';S=lambda k,x,y=.5:pg.evaluate(EV,['.ac-c',k,x,y,kind]);lab=lambda:E("(e=>e.hidden?'':e.innerText.replace(/\\n/g,' '))(document.querySelector('.ac-c span'))");fits=lambda:E("(()=>{const c=document.querySelector('.ac-c').getBoundingClientRect(),s=document.querySelector('.ac-c span').getBoundingClientRect(),u=document.querySelector('.ac-c u').getBoundingClientRect();return s.left>=c.left-1&&s.right<=c.right+1&&s.top>=c.top-1&&s.bottom<=c.bottom+1&&!(u.left<s.right&&u.right>s.left&&u.top<s.bottom&&u.bottom>s.top)})()")
      ok(f'{n}: no label before',lab()=='')
      if touch:S('pointerdown',.1)
      S('pointermove',.1);x=lab();f1=fits();S('pointermove',.999);y=lab();f2=fits();S('pointermove',.55);z=lab();f3=fits();pg.screenshot(path=f"/tmp/v113_{n.replace(' ','')}_acc.png");ok(f'{n}: first, last, middle point',x.endswith('$2.00万') and y.endswith('$1.50万') and re.fullmatch(r'\d+/\d+ \d\d:\d\d \$1\.7\d万',z),[x,y,z]);ok(f'{n}: label inside, not on the point',f1 and f2 and f3,[f1,f2,f3]);v=E("plotCheck=null,document.querySelector('.ac-c').getBoundingClientRect().width");ok(f'{n}: page not wider',E("(()=>{const e=$('liq-board');return e.scrollWidth-e.clientWidth})()")<=0)
      S('pointerup' if touch else 'pointerleave',.5);E("document.querySelector('.lb-body').dispatchEvent(new PointerEvent('pointerleave',{pointerId:7}))");ok(f'{n}: gone when let go',lab()=='')
      pg.click('[data-span=allTime]');W(100)
      if touch:S('pointerdown',.5)
      S('pointermove',.5);ok(f'{n}: all time: with the year',re.match(r'20\d\d/\d+/\d+ \$',lab()),lab());S('pointercancel',.5);pg.click('[data-span=day]');W(100)
      if touch:S('pointerdown',.5)
      S('pointermove',.5);ok(f'{n}: one day: the time alone',re.match(r'\d\d:\d\d \$',lab()),lab());S('pointercancel',.5);E("document.querySelector('.lb-body').dispatchEvent(new PointerEvent('pointerleave',{pointerId:7}))");ok(f'{n}: buttons still work, scrolling left to the page',E("getComputedStyle(document.querySelector('.ac-c')).touchAction")=='pan-y')
      pg.click('.lb-x');W(200);ok(f'{n}: no errors',not er,er);cx.close()
      # P&L
      cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=bool(touch),is_mobile=bool(touch),timezone_id='America/Toronto');cx.add_init_script(CLOCK);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1300);E=pg.evaluate;W=pg.wait_for_timeout
      E(JS);E(GOT);E("D.trading=[{details:[{ccy:'BTC',eq:'1'}]}]");(pg.click('.phone-nav [data-tab=pnl]') if ph else E("dkPnl.page(true)"));E("$('settings-open').click()");W(200)
      for k in('key','secret','pass'):pg.locator(f'#okx-box [data-k={k}]').fill('abc')
      E("document.querySelector('#okx-box form').requestSubmit()");W(1800);E("$('settings').classList.remove('visible')");W(1500)
      if ph:pg.click('.phone-nav [data-tab=pnl]');W(900)
      S=lambda k,x:(pg.evaluate(EV,['#pnl-canvas',k,x,.5,kind]),W(160),E('texts.length=0'),W(1150));t=lambda:E('texts.slice(-2)')
      if touch:S('pointerdown',.002)
      S('pointermove',.002);x=t();S('pointermove',.35);y=t();pg.screenshot(path=f"/tmp/v113_{n.replace(' ','')}_pnl.png");S('pointermove',.999);z=t();ok(f'{n}: P&L: midnight, morning (estimated), now',x==['$43,000.00 估','00:00'] or (x[0].endswith(' 估') and x[1]=='00:00'),x);ok(f'{n}: P&L: the price of the day, marked as estimate',y[0]=='$45,000.00 估' and re.fullmatch(r'\d\d:\d\d',y[1]),y);ok(f'{n}: P&L: now is no estimate',z==['$45,000.00','现在'],z)
      E("document.querySelector('[data-pnl-days=\"7\"]').click()");W(1200);S('pointermove',.999);S('pointermove',.95);q=t();ok(f'{n}: P&L: a week: with the date',re.fullmatch(r'12/2\d \d\d:\d\d',q[1]) or q[1]=='现在',q)
      S('pointercancel' if touch else 'pointerleave',.5);ok(f'{n}: P&L: gone when let go','现在' not in E('texts') and not any(re.fullmatch(r'12/2\d \d\d:\d\d',q) for q in E('texts')),E('texts'));ok(f'{n}: P&L no errors',not er,er);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
