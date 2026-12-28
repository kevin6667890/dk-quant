import os,sys
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))+'/'
def f(r):
  n=r.request.url.split('/dk-quant/')[1].split('?')[0] or 'index.html'
  if os.path.exists(R+n):r.fulfill(path=R+n,content_type='text/html; charset=utf-8' if n.endswith('html') else 'application/javascript; charset=utf-8')
  else:r.abort()
with sync_playwright() as p:
  px=os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy');b=p.webkit.launch(proxy={'server':px} if px else None)
  for n,w,h in(('iPad',1366,1024),('phone',440,956)):
    cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),has_touch=True,is_mobile=True,device_scale_factor=2,timezone_id='America/Toronto',ignore_https_errors=True);cx.route('https://kevin6667890.github.io/dk-quant/**',f);pg=cx.new_page();er=[];pg.on('pageerror',lambda e:er.append(str(e)));pg.goto('https://kevin6667890.github.io/dk-quant/');pg.wait_for_timeout(7000)
    print(n,'linked',pg.evaluate("homeLinked()"),pg.title()[:5])
    if n=='phone':pg.click('.phone-nav [data-tab=liq]')
    pg.click('#board-open');pg.wait_for_timeout(500);pg.click('.lb-tabs [data-d=arb]');pg.wait_for_timeout(5000);print(pg.evaluate("document.querySelector('.lb-body').innerText")[:420].replace('\n',' | '));pg.screenshot(path=f'/tmp/e2e_{n}.png');print([e for e in er if 'access control' not in e][:3]);cx.close()
  b.close()
