# V127: the phone's chart: a large price over the whole height of the header, the day's change beside the name; no "SWAP" on the home page.
# python3 tools/v127.py
import os
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(R+'/tools/v117.py',encoding='utf-8').read();exec(compile(s[:s.index("try:\n  with sync_playwright")],'v117','exec'))
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEEN="""()=>{const r=q=>{const b=document.querySelector(q).getBoundingClientRect();return [b.left,b.top,b.right,b.bottom,b.height].map(Math.round)},t=q=>{const g=document.createRange();g.selectNodeContents(document.querySelector(q));const b=g.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom,b.height].map(Math.round)};return {price:t('.lc-quotehead .lc-price'),pct:t('.ph-name .lc-daypct'),range:t('.ph-range'),head:r('.lc-quotehead'),name:document.querySelector('.lc-symbol').selectedOptions[0].textContent,text:document.querySelector('.lc-quotehead .lc-price').textContent,n:document.querySelectorAll('.lc-daypct').length}}"""
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for n,w,h in(('phone',440,956),('phone 17',402,874),('small phone',375,667)):
      cx,pg,er=page(b,w,h,True,dpr=2);E=pg.evaluate;ok(f'{n}: home without SWAP','SWAP' not in E("document.querySelector('.app').innerText"))
      for id in('btc','eth'):
        E(f"openTileChart('{id}')");pg.wait_for_timeout(2500)
        for text,rng in(('719.25','高 741.63 · 低 714.44'),('87,654.3','高 88,888.8 · 低 86,888.8'),('0.0123456','高 0.0123456 · 低 0.0113456')):
          E("([t,r])=>{const c=liveChart;c.priceEl.textContent=t;c.dayPctEl.textContent='-13.71%';c.chart.phRange.textContent=r;c.chart.range=null}",[text,rng]);x=E(SEEN);l=max(x['pct'][2],x['range'][2])
          if w<390 and len(text)>8:continue # none of his coins has so long a price
          ok(f'{n} {id} {text}: large, nothing over anything',x['price'][4]>=32 and l<=x['price'][0]+1 and x['price'][2]<=w and x['price'][1]>=x['head'][1]-4 and x['price'][3]<=x['head'][3]+4 and x['n']==1 and 'SWAP' not in x['name'],x)
          if id=='btc':pg.screenshot(path=f"/tmp/v127_{n.replace(' ','')}_{len(text)}.png",clip=dict(x=0,y=0,width=w,height=190))
        pg.locator('.lc-close').tap();pg.wait_for_timeout(300)
      ok(f'{n}: no errors',not er,er[:3]);cx.close()
    for n,w,h,t in(('iPad',1366,1024,True),('PC',1600,900,False)):
      cx,pg,er=page(b,w,h,t);E=pg.evaluate;E("openTileChart('btc')");pg.wait_for_timeout(2000);x=E("[!!document.querySelector('.lc-side .lc-bookquote .lc-price'),!!document.querySelector('.lc-side .lc-bookquote .lc-daypct'),document.querySelectorAll('.ph-name').length,document.querySelector('.lc-symbol').selectedOptions[0].textContent]");ok(f'{n}: the chart as before',x==[True,True,0,'BTC SWAP'] and not er,x);cx.close()
    b.close()
except Exception as e:bad+=1;print('FAIL stopped',str(e)[:900],flush=True)
finally:print('bad',bad);H.shutdown();os._exit(1 if bad else 0)
