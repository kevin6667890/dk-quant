# V120: midnight's net worth goes from the device that was open then to one that was not. Two or three pages with an invented OKX (from
# v108.py), joined by the server's own sync.cjs. python3 tools/v120.py
import os,sys,re,json,time,tempfile,subprocess,http.server,threading,functools
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));bad=0
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a):pass
H=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=R));threading.Thread(target=H.serve_forever,daemon=True).start()
def ok(n,c,x=''):
  global bad;bad+=not c;print('PASS' if c else 'FAIL',n,x,flush=True)
src=open(R+'/tools/v108.py',encoding='utf-8').read()
WS=re.search(r'WS="""(.*?)"""',src,re.S)[1].replace('window.off=0','window.off=0;try{off=+(localStorage.tOff||0)}catch{}');JS=re.search(r"JS=r'''(.*?)'''",src,re.S)[1]
JS=JS.replace("if(q.op==='okx'){asksOf","if(q.op==='sync'){out.push(t);return;}if(q.op==='okx'){asksOf").replace("window.MID=","window.out=window.out||[];window.uid='u1';window.MID=")
DISK=os.path.join(tempfile.mkdtemp(),'s.json')
N=subprocess.Popen(['node','-e',"""const c=new Map(),s=require('./server/sync.cjs')({file:process.argv[1],log(){},sendTo:(w,m)=>w.out.push(m)});require('readline').createInterface({input:process.stdin}).on('line',l=>{const [n,m]=JSON.parse(l);if(m==='gone'){s.closed(c.get(n));c.delete(n)}else if(m==='save')s.save();else if(m!=='look'){const w=c.get(n)||c.set(n,{out:[]}).get(n);s.message(w,JSON.parse(m))}const o=[];for(const [k,w] of c)for(const x of w.out.splice(0))o.push([k,x]);console.log(JSON.stringify(o))})""",DISK],cwd=R,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
pages={};sends={}
def node(n,m):
  N.stdin.write(json.dumps([n,m])+'\n');N.stdin.flush()
  for k,x in json.loads(N.stdout.readline()):
    if k in pages:pages[k].evaluate('m=>dkSync(JSON.parse(m))',x)
def run(sec):
  end=time.time()+sec
  while time.time()<end:
    for n,p in list(pages.items()):
      for m in p.evaluate('out.splice(0)'):sends[n]=sends.get(n,0)+1;node(n,m)
    list(pages.values())[0].wait_for_timeout(120)
try:
  with sync_playwright() as p:
    b=p.webkit.launch();er=[]
    def dev(n,w,h,setup,off=0,uid='u1'):
      touch=n!='pc';cx=b.new_context(viewport=dict(width=w,height=h),screen=dict(width=w,height=h),device_scale_factor=2,has_touch=touch,is_mobile=touch,timezone_id='America/Toronto');cx.add_init_script(WS);cx.route(lambda u:'127.0.0.1' not in u,lambda r:r.abort());pg=cx.new_page();pg.on('pageerror',lambda e:'access control' in str(e) or er.append(str(e)));pg.on('dialog',lambda d:d.accept())
      pg.goto(f'http://127.0.0.1:{H.server_port}/index.html');pg.evaluate("o=>localStorage.tOff=o",off);load(pg,setup+f";D.config[0].uid='{uid}'")
      for k in('key','secret','pass'):pg.locator(f'#okx-box [data-k={k}]').fill('abc')
      pg.evaluate("document.querySelector('#okx-box form').requestSubmit()");pg.wait_for_timeout(1800);pg.evaluate("$('settings').classList.remove('visible')");pg.wait_for_timeout(1000);pages[n]=pg;return pg
    def load(pg,setup):
      pg.reload();pg.wait_for_timeout(1300);pg.evaluate(JS);pg.evaluate(setup);pg.evaluate("dkPnl.page(true)");pg.evaluate("$('settings-open').click()");pg.wait_for_timeout(200)
    def jump(pg,ms):pg.evaluate("m=>{off+=m;localStorage.tOff=off}",ms);pg.wait_for_timeout(400);pg.evaluate('again()');pg.wait_for_timeout(1200)
    def click(pg,s):pg.evaluate("s=>document.querySelector('#sync-box [data-s='+s+']').click()",s)
    def join(a,c):
      click(a,'code');run(.6);code=a.evaluate("$('sync-box').textContent.match(/(\\d{3}) (\\d{3})/).slice(1).join('')");click(c,'type');c.evaluate("v=>{document.querySelector('#sync-box input').value=v}",code);click(c,'join');run(3)
    V=lambda pg:pg.evaluate('net()');D=lambda pg:pg.evaluate('num(net().day)')
    BASE="D.trading=[{details:[{ccy:'BTC',eq:'1'}]}]"
    pad=dev('pad',1366,1024,BASE);jump(pad,10*36e5-pad.evaluate("Date.now()%36e5")+2000);x=V(pad);ok('iPad open at midnight: real',x['est']=='' and pad.evaluate("cfg().snaps['2026-12-26'].v")==45000,x)
    click(pad,'start');run(3)
    # In the day on the iPad: 400 paid in and listed, 800 that no list has, price up 500.
    jump(pad,9*36e5);LATER="px=45500;quote();D.trading=[{details:[{ccy:'BTC',eq:'1'},{ccy:'USDT',eq:'1200'}]}];D.dep=[{depId:'20',ts:String(Date.parse('2026-12-26T13:00:00Z')),ccy:'USDT',amt:'400',state:'2'}]"
    pad.evaluate("D.trading=[{details:[{ccy:'BTC',eq:'1'},{ccy:'USDT',eq:'400'}]}];D.dep=[{depId:'20',ts:String(Date.now()-6e4),ccy:'USDT',amt:'400',state:'2'}]");pad.evaluate('again()');run(1);pad.evaluate(LATER);pad.evaluate('again()');run(3);x=V(pad);ok('iPad: only the price counts',abs(D(pad)-500)<1 and x['est']=='',x)
    off=pad.evaluate('off');ph=dev('phone',440,956,BASE+';'+LATER,off);x=V(ph);ok('phone alone: an estimate',x['est']=='估算',x)
    join(pad,ph);x=V(ph);y=V(pad);ok('paired: the phone has the same figure, no longer an estimate',x['est']=='' and abs(D(ph)-D(pad))<1 and x['eq']==y['eq'],[x,y['day']]);ph.screenshot(path='/tmp/v120_phone.png')
    node('pad','save');t=open(DISK).read();z=[g['set'].get('zero') for g in json.loads(t).values()];ok('on the disk of the server only letters',len(z)==1 and len(z[0])>80 and not re.search(r'45000|46200|4[56]\d{3}\.|u1|2026-12',t),z)
    load(ph,BASE+';'+LATER+";D.config[0].uid='u1'");ph.evaluate("$('settings').classList.remove('visible')");run(4);x=V(ph);ok('after a reload too',x['est']=='' and abs(D(ph)-D(pad))<1,x)
    sends.clear();run(6);ok('nothing is sent when nothing changes',not sends,sends)
    # A PC with its own, later record must not take turns with the iPad; the iPad stays the source.
    pc=dev('pc',1600,900,BASE+';'+LATER,off);pc.evaluate("window.dkPnl.zero=(f=>()=>{const x=f();return x||{k:'2026-12-26',t:Date.parse('2026-12-26T05:01:30Z'),n:1,l:[],p:[],a:'x'}})(dkPnl.zero)");join(pad,pc);sends.clear();run(5);ok('two sources: the first stays, no ping-pong',sum(sends.values())==0 and abs(D(ph)-D(pad))<1,sends);node('pc','gone');pages.pop('pc').context.close()
    # The iPad is off; 250 more comes in, only the phone sees it. Then the price moves.
    node('pad','gone');pd=pages.pop('pad');jump(ph,36e5);ph.evaluate("D.dep=[...D.dep,{depId:'21',ts:String(Date.now()-3e4),ccy:'USDT',amt:'250',state:'2'}];D.trading=[{details:[{ccy:'BTC',eq:'1'},{ccy:'USDT',eq:'1450'}]}]");ph.evaluate('again()');run(1.5);x=V(ph);ok('paid in while the iPad is off: no profit, and it says so',abs(D(ph)-500)<1 and x['est']=='' and '转入 $1,450.00' in x['src'],x)
    ph.evaluate("px=45600;quote()");run(1.5);ok('and it moves with the price',abs(D(ph)-600)<1,V(ph))
    # Next day, nobody was open at midnight: an estimate again, no old figure.
    jump(ph,20*36e5);run(1.5);x=V(ph);ok('next day without a record: an estimate again',x['est']=='估算',x)
    # The iPad comes back over that midnight and is the source again.
    pages['pad']=pd;pd.evaluate("D.dep=[...D.dep,{depId:'21',ts:String(Date.parse('2026-12-26T20:00:00Z')),ccy:'USDT',amt:'250',state:'2'}];D.trading=[{details:[{ccy:'BTC',eq:'1'},{ccy:'USDT',eq:'1450'}]}];px=45600;quote()");jump(pd,24*36e5-pd.evaluate("(Date.now()-Date.parse('2026-12-26T05:00:00Z'))")+3000);run(1);pd.evaluate("dkSync({again:true})");run(5);x=V(ph);y=V(pd);ok('the iPad wrote the new midnight down: the phone follows',x['est']=='' and y['est']=='' and abs(D(ph)-D(pd))<1,[x,y])
    # Another account on the phone: not used.
    ph.evaluate("dkPnl.who('okx','u2')");run(2.5);x=V(ph);ok('another account: an estimate',x['est']=='估算',x);ph.evaluate("dkPnl.who('okx','u1')");run(2.5);ok('the same one again',V(ph)['est']=='')
    ph.evaluate("$('settings-open').click()");click(ph,'leave');run(2.5);ok('left the group: an estimate',V(ph)['est']=='估算');ok('no errors',not er,er[:4]);b.close()
finally:H.shutdown();N.kill();print('bad',bad)
sys.exit(1 if bad else 0)
