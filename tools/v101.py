# V101: errors without a place ("Script error."). An index quote that comes too late must not be one; a broken outside script runs in its own frame since V111 and does not reach the page.
# python3 tools/v101.py
import os,sys,time,threading,http.server,functools,urllib.parse as u
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));mode={'wait':.1,'tc':'var v_x="";'};bad=0
class E(http.server.BaseHTTPRequestHandler):
  def log_message(s,*a):pass
  def do_GET(s):
    cb=u.parse_qs(u.urlparse(s.path).query).get('cb');time.sleep(mode['wait'] if cb else 0)
    try:s.send_response(200);s.send_header('Content-Type','application/javascript');s.end_headers();s.wfile.write((cb[0]+'({"data":{"diff":[]}});' if cb else mode['tc']).encode())
    except OSError:pass
class F(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
A=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(F,directory=R));B=http.server.ThreadingHTTPServer(('127.0.0.1',0),E)
for x in(A,B):threading.Thread(target=x.serve_forever,daemon=True).start()
o=f'http://localhost:{B.server_port}';src=open(R+'/index.html',encoding='utf-8').read().replace('https://push2.eastmoney.com',o).replace('https://qt.gtimg.cn',o)
with sync_playwright() as p:
  b=p.webkit.launch()
  for n,w,tc,want in(('quick answers',.1,'var v_x="";',None),('answers after 6 s',6,'var v_x="";',None),('broken outside script: stays in its frame (V111)',.1,'nothere();',None)):
    mode.update(wait=w,tc=tc);pg=b.new_page();pg.add_init_script("window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}}");pg.route(lambda u:'127.0.0.1' not in u and 'localhost' not in u,lambda r:r.abort());pg.route('**/index.html',lambda r:r.fulfill(body=src,content_type='text/html; charset=utf-8'));pg.goto(f'http://127.0.0.1:{A.server_port}/index.html',wait_until='commit');pg.wait_for_timeout(20000)
    l=[x[1:3] for x in pg.evaluate('dkErr.take()') if 'access control' not in x[1]];g=l==[] if want is None else l==[['外部脚本报错，不是网页自己的代码',want]];bad+=not g;print('PASS' if g else 'FAIL',n,l,flush=True);pg.close()
  b.close()
print('bad',bad);sys.exit(bad>0)
