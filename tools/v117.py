# V117: the phone's chart has no order book and no trades, the whole height is the chart's; every device keeps its own intervals, the other
# settings still go from one to the other; iPads and computers are laid out as before.
# python3 tools/v117.py [old index.html, to compare iPads and computers with]
import json,os,re,shutil,sys
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v109.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")],'v109','exec'))
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY='a'*43
def page(b,w,h,touch,f='index.html',dpr=1):
  cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=dpr,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS);cx.add_init_script("try{if(!localStorage.dk_ph_part){localStorage.dk_ph_part='book';localStorage.dk_sync=JSON.stringify({key:'%s',known:{},n:2})}}catch{}"%KEY);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();er=[];pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.goto(f'http://127.0.0.1:{H.server_port}/{f}');pg.wait_for_timeout(1300);pg.evaluate(JS);pg.evaluate("()=>{window.said=[];const s=wire.send;wire.send=t=>{const q=JSON.parse(t);if(q.op==='sync')said.push(q);s.call(wire,t);};}");return cx,pg,er
# where everything of the page and of an open chart stands
SEE="()=>{const o=[];for(const e of document.querySelectorAll('body *')){if(e.closest('script,style,.phone-nav,[data-taperate],.lc-tape,svg')||!e.offsetParent)continue;const r=e.getBoundingClientRect();o.push([e.tagName+'.'+String(e.className).slice(0,30),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)].join());}return o;}"
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('phone',440,956),('phone 17',402,874),('small phone',375,667)):
      cx,pg,er=page(b,w,h,True,dpr=2);E=pg.evaluate;E("coinIv.btc='1m';openTileChart('btc')");pg.wait_for_timeout(2500)
      x=E("(()=>{const q=s=>document.querySelector(s),c=q('.lc-canvas').getBoundingClientRect(),d=q('.chart-dialog').getBoundingClientRect(),i=livePanels[0].ind;return {tabs:document.querySelectorAll('.ph-tabs').length,side:q('.lc-side').getBoundingClientRect().height,gap:Math.round(d.bottom-c.bottom),h:Math.round(c.height),ind:[i.stoch,i.oi,i.cvd],price:/\\d/.test(q('.lc-quotehead .lc-price').textContent),over:q('.lc-work').scrollHeight-q('.lc-work').clientHeight,sideways:document.documentElement.scrollWidth-innerWidth}})()")
      ok(f'{n}: no order book, no trades, no buttons for them',x['tabs']==0 and x['side']==0,x);ok(f'{n}: the chart reaches the bottom',0<=x['gap']<=8 and x['h']>h*.75 and x['over']<=1 and x['sideways']<=0);ok(f'{n}: all three indicators',x['ind']==[True]*3 and all(E("w=>words.some(x=>x.includes(w))",k) for k in('StochRSI','OI','CVD')));pg.screenshot(path=f"/tmp/v117_{n.replace(' ','')}.png")
      pg.locator('.ph-tf [data-k="4h"]').tap();pg.wait_for_timeout(1200);ok(f'{n}: 4h by the row',E("livePanels[0].interval+document.querySelector('.ph-tf [aria-pressed=true]').textContent")=='4h4h')
      E("()=>{const s=document.querySelector('[data-chart-symbol]');s.value='eth';s.onchange({target:s})}");pg.wait_for_timeout(1500);ok(f'{n}: another coin: the same',E("livePanels[0].ind.cvd&&document.querySelector('.lc-side').getBoundingClientRect().height===0&&livePanels[0].sym==='ETHUSDT'"))
      pg.locator('.lc-close').tap();pg.wait_for_timeout(300);ok(f'{n}: no errors',not er,er[:3]);cx.close()
    for n,w,h,t in(('phone',440,956,True),('iPad',1366,1024,True),('PC',1600,900,False)):
      cx,pg,er=page(b,w,h,t);E=pg.evaluate;E("dkSyncLink()");pg.wait_for_timeout(200);first=E("said.find(q=>q.a==='hello')");ok(f'{n}: tells the others no interval',first and not set(first['set'])&{'period','iv','liqw'} and 'symbols' in first['set'],first)
      E("coinIv.btc='15m';$('period').value='15';$('period').onchange();mlSetWindow($('market-liq'),60);dkSync({k:'y',ok:true,n:2,set:{period:'240',iv:{btc:'4h',eth:'1d'},liqw:'day',move:.7}})");pg.wait_for_timeout(300);x=E("[$('period').value,coinIv.btc,String(mlWindow),alertSettings.move]");ok(f'{n}: another device on 4h: this one stays, the alert setting comes along',x==['15','15m','60',.7],x)
      E("openTileChart('btc')");pg.wait_for_timeout(1200);E("said.length=0;dkSync({k:'y',set:{iv:{btc:'1w'}}});loadLive(livePanels[0],'5m');$('period').value='1440';$('period').onchange()");pg.wait_for_timeout(5500);x=E("[livePanels[0].interval,said.filter(q=>q.set&&(q.set.period||q.set.iv||q.set.liqw)).length]");ok(f'{n}: an open chart stays, a change here is not sent',x==['5m',0],x);E("alertSettings.move=config.move=.9");pg.wait_for_timeout(5500);ok(f'{n}: other settings are still sent',E("said.some(q=>q.set?.move===.9)"));ok(f'{n}: no errors',not er,er[:3]);cx.close()
    if len(sys.argv)>1:
      shutil.copy(sys.argv[1],R+'/old_v117.html')
      try:
        for n,w,h,t in(('iPad 13',1366,1024,True),('iPad upright',834,1194,True),('PC',1920,1080,False),('phone home',440,956,True)):
          l=[]
          for f in('old_v117.html','index.html'):
            cx,pg,er=page(b,w,h,t,f);a=pg.evaluate(SEE);
            if 'phone' not in n:pg.evaluate("coinIv.btc='1m';openTileChart('btc')");pg.wait_for_timeout(2500);a+=pg.evaluate(SEE)
            l.append(a);cx.close()
          ok(f'{n}: every part where it was ({len(l[0])})',l[0]==l[1] and len(l[0])>100,[x for x in zip(*l) if x[0]!=x[1]][:5])
      finally:os.remove(R+'/old_v117.html')
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
