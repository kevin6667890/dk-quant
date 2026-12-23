# Fake exchange. SPEED multiplies feed rates; the page's poll timers are divided by it.
import asyncio,json,random,time,sys,re
from aiohttp import web,WSMsgType
SPEED=float(sys.argv[1]);PORT=int(sys.argv[2]);SRC=sys.argv[3]
P={'BTCUSDT':47251.85,'ETHUSDT':3000.};st=time.time();ID=[10**9]
now=lambda:int(time.time()*1000)
px=lambda s:P.get(s,100.)*(1+random.uniform(-.0004,.0004))
def page(patches):
  s=open(SRC,encoding='utf-8').read();b=f'127.0.0.1:{PORT}/x/'
  s=re.sub(r'wss://',f'ws://{b}',s);s=re.sub(r'https://(fapi\.|www\.okx|api\.|push2|qt\.)',lambda m:f'http://{b}'+m[1],s)
  s=s.replace('TAPE_POLL_MS=500',f'TAPE_POLL_MS={500/SPEED}').replace('Math.max(pause,200,',f'Math.max(pause,{200/SPEED},')
  for a,c in patches:
    assert a in s,a
    s=s.replace(a,c)
  return s
PATCH={'none':[],'lim200':[("&limit=1000',2500)","&limit=200',2500)")],'single':[], 'notrades':[('async function poll(){','async function poll(){return;')],
 'nobook':[(' connect()\n}\n// Additional','\n}\n// Additional')],'nomulti':[('startMultiVenue(c);c.panelTimer','c.panelTimer')],
 'nodraw':[('function drawLive(c){if(!chartAlive(c))return;','function drawLive(c){return;')],'notape':[('function paintTape(c,added){','function paintTape(c,added){return;')],
 'nosignal':[("const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),timeout);try{const r=await fetch('http://","const ctrl={abort(){}},timer=0;try{const r=await fetch('http://")]}
async def index(r):return web.Response(text=page([x for k in r.query.get('p','none').split(',') for x in PATCH[k]]),content_type='text/html',headers={'Cache-Control':'no-store'})
C={'Access-Control-Allow-Origin':'*'}
STAT={'trades':0,'ws':0,'tb':0}
async def rest(r):
  u=r.path;s=r.query.get('symbol','BTCUSDT')
  if 'fapi/v1/trades' in u:
    ID[0]+=random.randint(20,80);n=now();o=[{"id":ID[0]-999+i,"price":f"{px(s):.2f}","qty":f"{random.random():.3f}","quoteQty":f"{random.random()*9000:.2f}","time":n-(999-i)*3,"isBuyerMaker":random.random()<.5} for i in range(1000)][-int(r.query.get('limit',1000)):]
    STAT['trades']+=1
  elif 'depth' in u:
    p=P.get(s,100.);t=p/90000*.5;o={"lastUpdateId":LAST[0],"bids":[[f"{p-i*t-t:.2f}",f"{random.random()*3:.3f}"] for i in range(1000)],"asks":[[f"{p+i*t+t:.2f}",f"{random.random()*3:.3f}"] for i in range(1000)]}
  elif 'klines' in u:
    ms={'1m':60,'15m':900,'1h':3600}.get(r.query.get('interval'),60)*1000;L=int(r.query.get('limit',500));n=now()//ms*ms
    o=[[n-(L-1-i)*ms,*[f"{px(s):.2f}"]*4,"10",n-(L-1-i)*ms+ms-1,"900000",50,"5","450000","0"] for i in range(L)]
  elif 'instId' in r.query:o={"data":[{"instId":r.query['instId'],"state":"live","ctType":"linear","settleCcy":"USDT","ctValCcy":r.query['instId'].split('-')[0],"ctVal":"0.01","ctMult":"1"}]}
  elif 'openInterestHist' in u:n=now();o=[{"timestamp":n-(499-i)*300000,"sumOpenInterest":str(1000+i)} for i in range(int(r.query.get('limit',5)))]
  else:return web.Response(status=404,headers=C)
  t=json.dumps(o);STAT['tb']+=len(t) if 'trades' in u else 0;return web.Response(text=t,content_type='application/json',headers=C)
LAST=[1000]
def lv(s,side,n):
  p=P.get(s,100.);t=p/90000*.5;return [[f"{p+(1 if side else -1)*(random.randint(1,1000)*t):.2f}",f"{random.random()*3:.3f}" if random.random()<.8 else "0"] for _ in range(n)]
async def ws(r):
  w=web.WebSocketResponse();await w.prepare(r);u=r.path;send=lambda o:w.send_str(json.dumps(o))
  async def pump(gap,fn):
    try:
      while not w.closed:
        await send(fn());STAT['ws']+=1;await asyncio.sleep(gap/SPEED)
    except Exception:pass
  T=[]
  go=lambda g,f:T.append(asyncio.create_task(pump(g,f)))
  if '@depth' in u:
    s=u.split('/')[-1].split('@')[0].upper();q=[LAST[0]]
    def f():
      a=q[0];q[0]+=10;LAST[0]=q[0];return {"e":"depthUpdate","E":now(),"s":s,"U":a+1,"u":q[0],"pu":a,"b":lv(s,0,40),"a":lv(s,1,40)}
    go(.1,f)
  elif '@kline' in u:
    s,i=u.split('/')[-1].split('@');s=s.upper();ms={'1m':60,'15m':900,'1h':3600}[i.split('_')[1]]*1000
    go(.25,lambda:{"e":"kline","E":now(),"s":s,"k":{"t":now()//ms*ms,"o":"%.2f"%P[s],"h":"%.2f"%(P[s]*1.001),"l":"%.2f"%(P[s]*.999),"c":f"{px(s):.2f}","v":"10","q":"900000","Q":"450000","x":False,"L":now()}})
  elif 'stream' in u and 'streams' in r.query:
    names=[x.split('@')[0].upper() for x in r.query['streams'].split('/') if 'aggTrade' in x] or ['BTCUSDT']
    def f():
      s=random.choice(names+['BTCUSDT','ETHUSDT']*6);p=f"{px(s):.2f}";ID[0]+=1;return {"data":{"e":"aggTrade","s":s,"p":p,"q":"0.1","T":now(),"E":now(),"a":ID[0],"l":ID[0]}}
    go(.02,f)
  elif 'forceOrder' in u and 'binance' in u:
    def f():
      s=random.choice(['BTCUSDT','ETHUSDT','SOLUSDT']);p=f"{px(s):.2f}";return {"e":"forceOrder","E":now(),"o":{"s":s,"S":random.choice(['BUY','SELL']),"p":p,"ap":p,"q":"1","l":"1","z":"1","X":"FILLED","T":now()}}
    go(1,f)
  async for m in w:
    if m.type!=WSMsgType.TEXT or m.data=='ping':
      continue
    try:q=json.loads(m.data)
    except Exception:continue
    for a in q.get('args',[]) or []:
      sn=[0]
      if isinstance(a,str) and a.startswith('publicTrade.'):
        s=a.split('.')[1]
        def f(s=s,a=a):ID[0]+=1;return {"topic":a,"data":[{"i":str(ID[0]),"s":s,"p":f"{px(s):.2f}","v":"0.05","T":now(),"S":random.choice(["Buy","Sell"])}]}
        go(.08,f)
      elif isinstance(a,str) and a.startswith('orderbook.'):
        s=a.split('.')[-1]
        def f(s=s,a=a,sn=sn):sn[0]+=1;k=sn[0]==1;return {"topic":a,"type":"snapshot" if k else "delta","data":{"s":s,"u":sn[0]+1,"b":lv(s,0,1000 if k else 30),"a":lv(s,1,1000 if k else 30)}}
        go(.1,f)
      elif isinstance(a,dict) and a.get('topic') in('publicTrade','books'):
        s=a['symbol'];bk=a['topic']=='books'
        def f(s=s,a=a,sn=sn,bk=bk):
          sn[0]+=1;ID[0]+=1
          return {"arg":a,"action":"snapshot" if sn[0]==1 else "update","data":[{"seq":sn[0],"pseq":sn[0]-1,"b":lv(s,0,400 if sn[0]==1 else 25),"a":lv(s,1,400 if sn[0]==1 else 25)}] if bk else [{"i":str(ID[0]),"p":f"{px(s):.2f}","v":"0.05","T":now(),"S":"buy"}]}
        go(.15,f)
      elif isinstance(a,dict) and a.get('channel') in('books','trades-all'):
        s=a['instId'].split('-')[0]+'USDT';bk=a['channel']=='books'
        def f(s=s,a=a,sn=sn,bk=bk):
          sn[0]+=1;ID[0]+=1
          return {"arg":a,"action":"snapshot" if sn[0]==1 else "update","data":[{"seqId":sn[0],"prevSeqId":sn[0]-1,"bids":lv(s,0,400 if sn[0]==1 else 25),"asks":lv(s,1,400 if sn[0]==1 else 25)} if bk else {"tradeId":str(ID[0]),"px":f"{px(s):.2f}","sz":"3","ts":str(now()),"side":"sell"}]}
        go(.1,f)
  for t in T:t.cancel()
  return w
async def x(r):
  if r.headers.get('Upgrade','').lower()=='websocket':return await ws(r)
  return await rest(r)
async def stat(r):return web.json_response(STAT)
app=web.Application();app.router.add_get('/',index);app.router.add_get('/stat',stat);app.router.add_get('/x/{t:.*}',x)
web.run_app(app,host='127.0.0.1',port=PORT,print=None,access_log=None)
