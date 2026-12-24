# Alert sounds: which events ring, by coin and size.
import os
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
  b=p.webkit.launch();c=b.new_context(viewport=dict(width=1366,height=1024));c.add_init_script("window.WebSocket=class extends EventTarget{constructor(){super();this.readyState=0}send(){}close(){}};Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})");c.route('**/*',lambda r:r.continue_() if r.request.url.startswith('file:') else r.abort());g=c.new_page();er=[];g.on('pageerror',lambda e:er.append(str(e)));g.goto('file:///home/claude/dk-quant/index.html');g.wait_for_timeout(1500)
  got=g.evaluate("""()=>{const out=[];window.mlPlay=q=>out.push(q.cascade?'cascade':q.tier);ML.active=true;ML.sound=true;ML.start=Date.now()-1000;let n=0;const t=(s,a,v='Binance',side='SELL')=>{const k=out.length;mlEvent({venue:v,symbol:s+'USDT',base:s,side,t:Date.now(),price:1,amount:a,qty:a,id:'t'+n++});return out.slice(k).join('+')||'-'};
  return {doge9999:t('DOGE',9999),doge10000:t('DOGE',10000),btc7000:t('BTC',7000),btc12000:t('BTC',12000),sol249999:t('SOL',249999),sol250000:t('SOL',250000,'Binance','BUY'),ant1m:t('ANT',1e6),xrpA:t('XRP',6e5),xrpB:t('XRP',5e5,'OKX')}}""")
  want=dict(doge9999='-',doge10000='1',btc7000='-',btc12000='1',sol249999='1',sol250000='2',ant1m='3',xrpA='2',xrpB='2+cascade');print('PASS' if {k:sorted(v.split('+')) for k,v in got.items()}=={k:sorted(v.split('+')) for k,v in want.items()} else 'FAIL',got,er);b.close()
