# "盯他" and paper copying in the account page, with an invented exchange and server (out of accounts.py). python3 tools/follow.py
import os,re
R=os.path.dirname(os.path.abspath(__file__));s=open(R+'/accounts.py').read();head=s.split("try:\n  with sync_playwright()")[0].replace('__file__',repr(R+'/accounts.py'));exec(head)
MORE="""()=>{const old=SV.ws.send,u='0x'+'ab'.repeat(20),n=Date.now();let users=[];window.sent=[];const step=(m,act,long,v,p,pnl,c='BTC',liq=0)=>[n-m*6e4,u,c,act,long,v,p,0,pnl,liq];
 SV.ws.send=x=>{old(x);const q=JSON.parse(x);if(q.op!=='follow')return;sent.push(q);if(q.a==='set')users=q.users;setTimeout(()=>dkFollow({k:'w',mine:true,users:users.map(x=>({name:'',...x})),steps:users.length?[step(190,'开',1,1.2e6,49210,-420),step(95,'加',1,6e5,49380,0),step(40,'减',1,9e5,49720,8200),step(12,'开',0,3.4e5,152.2,0,'xyz:NVDA'),step(3,'平',1,9.1e5,49810,11350)]:[],books:users.filter(x=>x.paper).map(x=>({u:x.u,since:n-2*864e5,worth:10134.2,gain:.01342,trades:14,costs:21,positions:[],over:false}))}),30);};}"""
with sync_playwright() as p:
  b=p.webkit.launch()
  for n,w,h,touch in (('iPad 13',1366,1024,1),('iPad upright',834,1194,1),('PC',1920,1080,0),('phone',440,956,1),('small phone',375,812,1)):
    cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=bool(touch),is_mobile=bool(touch),timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());cx.route('https://api.hyperliquid.xyz/**',api);cx.route('**/fapi/v1/klines*',kl)
    pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.wait_for_timeout(1500);E=pg.evaluate;E(SETUP);E(MORE);W=pg.wait_for_timeout;T=lambda:E("document.querySelector('.lb-body').innerText");over=lambda:E("(()=>{const e=$('liq-board');return e.scrollWidth-e.clientWidth})()")
    if 'phone' in n:pg.click('.phone-nav [data-tab=liq]');W(200)
    pg.click('#board-open');W(200);E(BOARD);W(200);pg.click('.lb-tabs [data-d=acc]');W(1200);phone=E("getComputedStyle(document.querySelector('.ac-phone')).display!=='none'")
    if phone:pg.click('[data-part=bust]');W(300)
    pg.locator('.ac-r:has([data-left])').filter(visible=True).first.click();W(1800);ok(f'{n}: not watched yet: only the button',pg.locator('.ac-fw').count()==0 and pg.locator('[data-follow]').inner_text()=='盯他')
    pg.click('[data-follow]');W(200);t=T();ok(f'{n}: watched: the steps',all(x in t for x in ('盯着','平多 BTC $91.0万','开空 NVDA','+$1.14万','只记账，不下单')) and over()<=0,t[:900])
    pg.click('[data-least="1000000"]');W(150);pg.click('[data-paper]');W(150);t=T();ok(f'{n}: from 1 million, paper on',E("sent.at(-1).users[0].least===1e6&&sent.at(-1).users[0].paper===true") and all(x in t for x in ('$10,134','+1.34%','14 次','−$21')) and over()<=0,t[:900]);pg.screenshot(path=f'/tmp/follow_{n.replace(" ","_")}.png')
    pg.click('[data-fav]');W(100);pg.click('[data-back]');W(400);pg.locator('[data-part=fav]').filter(visible=True).click();W(700);t=T();ok(f'{n}: the kept ones with their news on top','盯着的 1 个' in t and '0xabab…abab 平多 BTC' in t.replace('\n',' ') and over()<=0,t[:500]);pg.screenshot(path=f'/tmp/follow_{n.replace(" ","_")}_list.png')
    pg.locator('.ac-r').filter(visible=True).last.click();W(1500);pg.click('[data-follow]');W(200);ok(f'{n}: off again',pg.locator('.ac-fw').count()==0 and E("sent.at(-1).users.length")==0);ok(f'{n}: no errors',not er,er);cx.close()
  b.close()
print('bad',bad);raise SystemExit(bool(bad))
