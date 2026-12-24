// Leaderboard counting: files (plain and gz), days at Toronto midnight, no double counting, merged names, order-only rows left out.
const fs=require('fs'),os=require('os'),path=require('path'),zlib=require('zlib');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bd-')),H=3600000,ok=(n,c,x='')=>console.log(c?'PASS':'FAIL',n,x);
const f=new Intl.DateTimeFormat('en-US',{timeZone:'America/Toronto',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit'}),key=t=>f.format(t).slice(0,10);
const dayOf=t=>{let s=Math.floor(t/H)*H;while(key(s-H)===key(t))s-=H;let e=s+H;while(key(e)===key(t))e+=H;return{start:s,end:e}};
const now=Date.now(),D0=dayOf(now),D1=dayOf(D0.start-H),lines={};const w=(t,v,b,s,u,fl=0)=>{(lines[new Date(t).toISOString().slice(0,10)]||=[]).push(JSON.stringify([t,v,b+'USDT',b,s,1,1,u,fl]))};
let ref={};const R=(d,v,b,s,u)=>{const k=ref[d]||={l:0,s:0,n:0,max:0};k[s==='SELL'?'l':'s']+=u||0;k.n++;k.max=Math.max(k.max,u||0)};
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;const V=['Binance','Bybit','OKX','Gate'],B=['BTC','ETH','1000PEPE','PEPE','SHIB1000','SOL'];
lines[new Date(D1.start+9*H).toISOString().slice(0,10)]=[JSON.stringify({t:D1.start+9*H,start:14})];
for(let i=0;i<60000;i++){const t=Math.floor(D1.start+9*H+rnd()*(now-D1.start-9*H)),v=V[rnd()*4|0],b=B[rnd()*6|0],s=rnd()<.5?'SELL':'BUY',u=rnd()<.02?null:Math.round(100*Math.exp(rnd()*12))/100,fl=rnd()<.05?1:0;w(t,v,b,s,u,fl);if(!fl)R(t>=D0.start?0:1,v,b,s,u)}
for(const d in lines){const p=path.join(dir,d+'.jsonl'),x=lines[d].join('\n')+'\n';if(d<new Date(now).toISOString().slice(0,10))fs.writeFileSync(p+'.gz',zlib.gzipSync(x));else fs.writeFileSync(p,x)}
const bd=require('/home/claude/dk-quant/server/board.cjs')({dir,log:console.log,dayOf});const get=d=>{let r;bd.message({readyState:1,bufferedAmount:0,send:x=>r=JSON.parse(x)},{op:'board',d});return r};
(async()=>{const p=bd.load();ok('says it is not ready while reading',get(0).ready===false);
bd.add({t:now,venue:'OKX',base:'BTC',side:'BUY',amount:5e6});R(0,0,0,'BUY',5e6);fs.appendFileSync(path.join(dir,new Date(now).toISOString().slice(0,10)+'.jsonl'),JSON.stringify([now,'OKX','BTC','BTC','BUY',1,1,5e6,0])+'\n');
const t0=Date.now();await p;const near=(q,r)=>Math.abs(q.all[0]-r.l)<2&&Math.abs(q.all[1]-r.s)<2&&q.all[2]===r.n&&Math.abs(q.all[3]-r.max)<1;
const a=get(0),b=get(1),c=get(7);ok('today, with one arriving during the read counted once',near(a,ref[0]),a.all+' read in '+(Date.now()-t0)+' ms');ok('yesterday from compressed files',near(b,ref[1]),b.all);ok('seven days is their sum',c.all[2]===a.all[2]+b.all[2]&&Math.abs(c.all[0]-a.all[0]-b.all[0])<3);
const S=(q,k)=>q[k].reduce((n,x)=>n+x[1]+x[2],0);ok('coins and venues add up to the total',Math.abs(S(a,'c')-a.all[0]-a.all[1])<9&&Math.abs(S(a,'v')-a.all[0]-a.all[1])<9);ok('1000PEPE is PEPE, SHIB1000 is SHIB',a.c.map(x=>x[0]).sort().join()==='BTC,ETH,PEPE,SHIB,SOL');ok('largest first',a.top[0][3]===5e6&&a.top.every((x,i)=>!i||x[3]<=a.top[i-1][3])&&a.top.length===8);ok('start of the records',a.first===D1.start+9*H);ok('bad request answered as today',get('x').d===0);console.log(bd.status(),'answer bytes',JSON.stringify(c).length)})();
