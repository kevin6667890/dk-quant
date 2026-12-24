# Dragging the side panel's width: where the line between book and tape sits, sizes, and nothing cut off.
import os,subprocess,tempfile,time
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
R='/home/claude/dk-quant';D=tempfile.mkdtemp()
for n,s in(('old',subprocess.run(['git','-C',R,'show','HEAD:index.html'],capture_output=True,text=True).stdout),('new',open(R+'/index.html',encoding='utf-8').read())):open(f'{D}/{n}.html','w',encoding='utf-8').write(s)
S=subprocess.Popen(['python3','-m','http.server','9188','--bind','127.0.0.1','-d',D],stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL);time.sleep(1)
WS="window.WebSocket=class extends EventTarget{constructor(u){super();this.url=u;this.readyState=0}send(){}close(){}};Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})"
FEED=open(R+'/tools/v81.py').read().split('FEED="""')[1].split('"""')[0]
try:
  with sync_playwright() as p:
    b=p.webkit.launch()
    for v in('old','new'):
      cx=b.new_context(viewport=dict(width=1366,height=1024),screen=dict(width=1024,height=1366),device_scale_factor=2,has_touch=True,is_mobile=True);cx.add_init_script(WS);cx.route('**/*',lambda r:r.continue_() if '127.0.0.1' in r.request.url else r.abort());pg=cx.new_page();pg.goto(f'http://127.0.0.1:9188/{v}.html');pg.wait_for_timeout(1000);pg.evaluate("openTileChart('btc')");pg.wait_for_timeout(700);x=1015
      for to in(1060,1043,1030,1015,1000,980,960,935,900):
        pg.mouse.move(x,300);pg.mouse.down();pg.mouse.move(to,300,steps=5);pg.mouse.up();pg.wait_for_timeout(200)
        f=pg.evaluate(FEED,[47000,622.14]);l=pg.evaluate(FEED,[0.00001234,123456789012]);q=pg.evaluate("()=>{const s=document.querySelector('.lc-side').getBoundingClientRect(),t=document.querySelector('.lc-tape').parentElement.getBoundingClientRect(),a=e=>document.querySelector(e)?.getBoundingClientRect().height.toFixed(1);return {side:Math.round(s.width),pct:+(s.width/13.66).toFixed(1),tapeTop:Math.round(t.top),quote:a('.lc-bookquote'),ratio:a('.lc-bookratio'),head:a('.lc-bookhead')}}");x=1366-q['side']-19
        print(v,q,f['fonts'],'CUT' if f['cut'] or l['cut'] else 'ok')
      cx.close()
    b.close()
finally:S.terminate()
