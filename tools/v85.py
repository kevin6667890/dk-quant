# Alert sound rendered to samples, V84 against the working copy: peak (over 1 distorts), loudness of each strike, clicks.
import os,subprocess
os.environ['PLAYWRIGHT_BROWSERS_PATH']='/home/claude/work/pwwk'
from playwright.sync_api import sync_playwright
R='/home/claude/dk-quant';open('/tmp/old.html','w').write(subprocess.run(['git','-C',R,'show','3cd539f:index.html'],capture_output=True,text=True).stdout)
JS="""async ev=>{const rate=48000,len=Math.max(...ev.map(e=>e[0]))+1.6,o=new OfflineAudioContext(1,rate*len,rate);window.mlAudioReady=async()=>o;ML.playing=[];
 const by=new Map();for(const e of ev){const t=Math.max(128,Math.round(e[0]*rate/128)*128)/rate;(by.get(t)||(by.set(t,[]),by.get(t))).push(e)}
 for(const [t,l] of by)o.suspend(t).then(async()=>{for(const e of l)await mlPlay({tier:e[1],side:e[2]||'BUY',cascade:e[1]===9});o.resume()});
 const d=(await o.startRendering()).getChannelData(0);let peak=0,jump=0;const loud=[];for(let i=1;i<d.length;i++){peak=Math.max(peak,Math.abs(d[i]));jump=Math.max(jump,Math.abs(d[i]-2*(d[i-1])+(d[i-2]||0)))}
 for(const t of by.keys()){let m=0;const a=Math.round((t+.008)*rate);for(let i=a;i<a+rate*.05;i++)m=Math.max(m,Math.abs(d[i]||0));loud.push(+m.toFixed(2))}return {peak:+peak.toFixed(3),click:+jump.toFixed(3),loud}}"""
S={'one':[[.1,1]],'three close':[[.1,1],[.25,1,'SELL'],[.4,1]],'burst 40 in 2 s':[[.1+i*.05,1,'SELL' if i%3 else 'BUY'] for i in range(40)],'same moment x5':[[.1,1]]*5,'big, small after':[[.1,3],[.3,1],[.5,1]],'small, big after':[[.1,1],[.16,3]],'cascade over two':[[.1,2],[.2,9],[.5,1]],'mixed storm':[[.1+i*.031,(1,1,2,1,3,1,9,2)[i%8],'SELL' if i%2 else 'BUY'] for i in range(120)]}
with sync_playwright() as p:
  b=p.webkit.launch()
  for f,n in(('/tmp/old.html','old'),(R+'/index.html','new')):
    c=b.new_context();c.route('**/*',lambda r:r.continue_() if r.request.url.startswith('file:') else r.abort());g=c.new_page();g.goto('file://'+f);g.wait_for_timeout(1000)
    for k,e in S.items():
      q=g.evaluate(JS,e);print(n,'PASS' if q['peak']<1 else 'OVER',k,'peak',q['peak'],'click',q['click'],'strikes',q['loud'][:14])
    c.close()
  b.close()
