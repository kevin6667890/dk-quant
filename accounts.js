/* V110: the "账户" tab of the liquidation board: who earned and lost most on Hyperliquid, who was just liquidated, one account in
   detail, and what happened around a large liquidation. Loaded the first time it is needed. The lists come from the server
   (traders.cjs); everything about one account is asked by this device itself, straight from the exchange, only while it is looked at.
   All of it is public there; addresses are shown shortened and nobody is named. */
(root=>{
'use strict';
const DAY=864e5,MIN=6e4,perp=c=>!/^[@#]|\//.test(c);
// One round: from the moment a position leaves zero until it is back at zero, however often it is added to or reduced. A trade that
// turns a position round ends one and begins the next. closedPnl is the price difference alone (checked: 209 of 209), so fees come off
// here; funding is what was paid or received while it was open. part: it was open already where the list of trades begins; its entry is not
// known (0) until a part of it is closed, whose profit tells it.
function rounds(fills,funding=[]){
 const by=new Map(),out=[],open=[];for(const f of fills){if(!perp(f.coin))continue;let l=by.get(f.coin);if(!l)by.set(f.coin,l=[]);l.push({t:f.time,s:f.side==='B'?1:-1,z:+f.sz,p:+f.px,from:+f.startPosition,pnl:+f.closedPnl||0,fee:+f.fee||0,liq:f.liquidation&&(!f.user||f.liquidation.liquidatedUser?.toLowerCase()===f.user)?1:0});}
 const near=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
 for(const [coin,l] of by){
  l.sort((a,b)=>a.t-b.t);let z=null,r=null;
  const begin=(t,long,part)=>({coin,long,t0:t,t1:0,part:part?1:0,peak:0,top:0,in:0,inUSD:0,entry:0,gross:0,fee:0,fund:0,adds:0,down:0,liq:0,steps:[]});
  const step=(f,act,q,left)=>{const x=r.steps.at(-1);if(x&&x.act===act&&f.t-x.t1<MIN&&x.liq===f.liq){x.p=(x.p*x.z+f.p*q)/(x.z+q);x.z+=q;x.left=left;x.t1=f.t;}else r.steps.push({act,t:f.t,t1:f.t,z:q,p:f.p,left,liq:f.liq});};
  while(l.length){
   let k=0;if(z!==null&&!near(l[0].from,z)){const t=l[0].t;for(let i=1;i<l.length&&l[i].t===t;i++)if(near(l[i].from,z)){k=i;break;}}const f=l.splice(k,1)[0];
   if(z===null||!near(f.from,z)){if(r){r.part=1;r.cut=1;r=null;}z=f.from;if(!near(z,0)){r=begin(f.t,z>0,true);r.peak=Math.abs(z);r.top=Math.abs(z)*f.p;}}
   let q=f.z;const closing=!near(z,0)&&Math.sign(z)!==f.s,c=closing?Math.min(q,Math.abs(z)):0;
   if(c>0){
    if(!r)r=begin(f.t,z>0,true);if(!r.entry)r.entry=f.p-f.pnl/(c*(r.long?1:-1));r.gross+=f.pnl;r.fee+=f.fee*c/q;if(f.liq)r.liq=1;z=near(c,Math.abs(z))?0:z+f.s*c;step(f,z?'减':'平',c,Math.abs(z));q-=c;
    if(!z){r.t1=f.t;out.push(r);r=null;}
   }
   if(q>1e-12){
    const first=!r,under=!first&&r.entry&&(r.long?f.p<r.entry*.999:f.p>r.entry*1.001);if(first)r=begin(f.t,f.s>0,false);
    const held=Math.abs(z);r.entry=!held?f.p:r.entry?(r.entry*held+f.p*q)/(held+q):0;r.in+=q;r.inUSD+=q*f.p;r.fee+=f.fee*q/f.z;z+=f.s*q;if(near(z,0))z=0;const s=r.steps.at(-1),starting=first||s?.act==='开'&&f.t-s.t<MIN/* the first minute, not as long as it goes on */;if(!starting&&!(s?.act==='加'&&f.t-s.t1<MIN))r.adds++;step(f,starting?'开':'加',q,Math.abs(z));{const x=r.steps.at(-1);if(under&&!starting&&!x.under){x.under=1;r.down++;}}r.peak=Math.max(r.peak,Math.abs(z));r.top=Math.max(r.top,Math.abs(z)*f.p);
   }
  }
  if(r&&z){r.now=z;open.push(r);}
 }
 const all=[...out,...open];for(const x of funding){const d=x.delta;if(!d||d.type!=='funding')continue;const r=all.find(r=>r.coin===d.coin&&x.time>=r.t0&&x.time<=(r.t1||Infinity));if(r)r.fund+=+d.usdc;}
 for(const r of all)r.net=r.gross-r.fee+r.fund;return {done:out.sort((a,b)=>b.t1-a.t1),open};
}
// Only whole rounds count: those whose beginning is not known are shown but judged by nothing.
function judge(done,from,open=[]){
 const l=done.filter(r=>!r.part&&r.t1>=from),win=l.filter(r=>r.net>0),lost=l.filter(r=>r.net<0),sum=l.reduce((n,r)=>n+r.net,0),best=win.reduce((m,r)=>Math.max(m,r.net),0),hold=l.map(r=>r.t1-r.t0).sort((a,b)=>a-b);
 return {n:l.length,win:win.length,sum,best,rest:sum-best,hold:hold.length?hold[hold.length>>1]:null,lost:lost.length,down:lost.filter(r=>r.down).length,liq:[...done,...open].filter(r=>r.steps.some(s=>s.liq&&s.t>=from)).length,part:done.filter(r=>r.part&&r.t1>=from).length};
}
// The curve in pieces, so that money paid in or taken out is neither gain nor fall (the same as measure in traders.cjs).
function fall(q,all){
 const v=(all?.accountValueHistory||[]).map(x=>[x[0],+x[1]]);let index=1,high=1,deep=0,known=false,before=null;(q?.pnlHistory||[]).forEach(([t,x],i)=>{x=+x;const worth=v[i]?.[0]===t?v[i][1]:v.filter(y=>y[0]<=t).at(-1)?.[1]??v[0]?.[1]??0;if(before){const d=x-before[0],base=Math.max(before[1],worth-d);if(base>=100){known=true;index*=Math.max(0,1+d/base);high=Math.max(high,index);deep=Math.max(deep,1-index/high);}}before=[x,worth];});return known?{deep,made:index-1}:null;
}
// Around a liquidation, by Binance's one-minute candles [time, open, high, low, close, dollars, dollars bought by takers].
function around(k,t,long,usd,now=Infinity){ // a candle that is not over yet says nothing about its close
 const m=Math.floor(t/MIN)*MIN,i=k.findIndex(x=>x[0]===m);if(i<1)return null;k=k.filter((x,j)=>j<=i||x[0]+MIN<=now);const b=k.slice(Math.max(0,i-10),i),c=k[i],q=b.reduce((n,x)=>n+x[5],0),buy=b.reduce((n,x)=>n+x[6],0),run=(c[1]/b[0][1]-1)*100;let big=b[0];for(const x of b)if(Math.abs(x[4]/x[1]-1)>Math.abs(big[4]/big[1]-1))big=x;
 const edge=long?c[3]:c[2],back=n=>k[i+n]?(k[i+n][4]/edge-1)*100:null,later=k.slice(i+1,i+6),far=later.length===5?(long?Math.min(...later.map(x=>x[3])):Math.max(...later.map(x=>x[2]))):null;
 return {run,sold:q?100*(1-buy/q):null,big:(big[4]/big[1]-1)*100,bigAt:big[0],share:c[5]?100*usd/c[5]:null,edge,price:c[5]&&c[7]?c[5]/c[7]:(c[2]+c[3]+c[4])/3,one:back(1),five:back(5),beyond:far===null?null:(long?Math.min(0,(far/edge-1)*100):Math.max(0,(far/edge-1)*100))};
}
const guess=(p,long)=>[20,50,75].map(l=>[l,long?p/(1-1/l+.005):p/(1+1/l-.005)]);
const pure={rounds,judge,fall,around,guess};if(typeof module!=='undefined'&&module.exports){module.exports=pure;return;}

// ---- the page ----
const UP='var(--up,#f0485a)',DN='var(--down,#1fb26f)',W=[['day','24 小时'],['week','7 天'],['month','30 天']];let box=null,note=null,view={v:'list'},want={w:'month',lose:false,part:'win'},got={},seen=new Map(),LEFT=3e5,turn=0,waits=new Map(),ids=0;
const cut=v=>v>=1000?Math.round(v).toLocaleString('en-US'):v>=100?v.toFixed(0):v>=10?v.toFixed(1):v.toFixed(2),usd=v=>{v=Math.abs(v);return '$'+(v>=99995000?cut(v/1e8)+'亿':v>=9999.5?cut(v/1e4)+'万':Math.round(v).toLocaleString('en-US'));},pn=v=>`<span style="color:${v>=0?UP:DN}">${v>=0?'+':'−'}${usd(v)}</span>`,ad=a=>a.slice(0,6)+'…'+a.slice(-4),px=p=>p>=1000?p.toLocaleString('en-US',{maximumFractionDigits:1}):p>=1?p.toFixed(p>=100?2:3):p.toPrecision(4),nm=c=>esc(c.replace(/^xyz:/,'').replace(/^k(?=[A-Z])/,'')),pct=(v,d=1)=>(v>=0?'+':'−')+Math.abs(v).toFixed(d)+'%';
const two=n=>String(n).padStart(2,'0'),when=(t,sec)=>{const d=new Date(t),s=new Date();return (d.toDateString()===s.toDateString()?'':(d.getMonth()+1)+'/'+d.getDate()+' ')+two(d.getHours())+':'+two(d.getMinutes())+(sec?':'+two(d.getSeconds()):'');},span=m=>m<MIN?'不到 1 分钟':m<36e5?Math.round(m/MIN)+' 分钟':m<DAY?Math.floor(m/36e5)+' 小时'+(Math.round(m%36e5/MIN)?' '+Math.round(m%36e5/MIN)+' 分':''):(m/DAY).toFixed(1)+' 天';
const css=document.createElement('style');css.textContent=`
.ac-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 26px;margin-top:14px;align-items:start}.ac-t{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;margin:0 0 6px}.ac-t h3{margin:0;font-size:18px;white-space:nowrap}.ac-t h3 em,.ac-t>span{font-style:normal;font-weight:400;font-size:13px;color:#8a8a8a}.ac-t h3 em{margin-left:8px}
.ac-sg{display:flex;border:1px solid #333;border-radius:7px;overflow:hidden}.ac-sg button{border:0;background:none;color:#9a9a9a;font:inherit;font-size:14px;height:34px;padding:0 12px;white-space:nowrap}.ac-sg button[aria-pressed=true]{background:#2a2a2a;color:#fff}.ac-phone{display:none;margin-top:12px}
.ac-r{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,.95fr) auto;gap:2px 10px;align-items:center;width:100%;border:0;border-top:1px solid #1d1d1d;background:none;color:#eee;font:inherit;text-align:left;padding:9px 2px;min-height:58px}.ac-r b{font-size:16px;font-family:ui-monospace,Menlo,monospace;font-weight:600}.ac-r small{display:block;color:#8a8a8a;font-size:13px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ac-r .m{font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ac-r .n{text-align:right;font-size:17px;font-weight:700;white-space:nowrap}.ac-r .n i{font-style:normal;color:#666;font-size:20px;margin-left:8px;font-weight:400}
.ac-g{display:inline-block;background:#2a2a2a;color:#bbb;border-radius:4px;padding:1px 6px;font:500 12px system-ui;margin-left:7px;vertical-align:1px}.ac-g.q{background:#3a2408;color:#ffbe3c}
.ac-h{display:flex;align-items:center;gap:14px;margin-top:14px}.ac-h button{width:44px;height:44px;border:1px solid #333;border-radius:8px;background:none;font-size:24px;color:#ccc;flex:none}.ac-h b{font:600 21px ui-monospace,Menlo,monospace}.ac-h .ac-f{width:auto;margin-left:auto;padding:0 14px;font:inherit;font-size:15px;white-space:nowrap}.ac-h .ac-f[aria-pressed=true]{color:#e9c883;border-color:#7a643f}.ac-h.w b{font-family:inherit}.ac-h span{display:block;color:#8a8a8a;font-size:14px;margin-top:2px}
.ac-k{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid #262626;border-radius:8px;margin:14px 0;overflow:hidden}.ac-k div{padding:10px 13px;border-left:1px solid #262626;border-top:1px solid #262626;margin:-1px 0 0 -1px;min-width:0}.ac-k small{display:block;color:#999;font-size:13px;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ac-k b{font-size:20px;white-space:nowrap}.ac-k em{font-style:normal;font-size:13px;color:#8a8a8a;margin-left:6px;font-weight:400}
.ac-m{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:22px;margin-bottom:16px}.ac-p{border:1px solid #262626;border-radius:8px;padding:10px 13px;margin-bottom:9px}button.ac-p{display:block;width:100%;background:none;color:inherit;font:inherit;text-align:left}.ac-p+.ac-s{margin-top:-4px}.ac-m>div{min-width:0}.ac-p div{display:flex;justify-content:space-between;gap:8px;font-size:16px}.ac-p div+div{color:#9a9a9a;font-size:13.5px;margin-top:5px}.ac-n{color:#8a8a8a;font-size:14px;line-height:1.6;margin:8px 0}
.ac-o{display:grid;grid-template-columns:92px minmax(0,1fr) minmax(0,1.1fr) 96px;gap:8px;align-items:center;width:100%;border:0;border-top:1px solid #1d1d1d;background:none;color:#eee;font:inherit;font-size:15.5px;text-align:left;padding:10px 0;min-height:46px}.ac-o span{color:#8a8a8a;font-size:14px}.ac-o .ac-g{margin:0 7px 0 0;color:#bbb}.ac-o .ac-g.q{color:#ffbe3c}.ac-o .r{text-align:right;font-weight:650;font-size:16px;color:#eee}.ac-s{background:#101010;border-radius:8px;padding:10px 14px;margin:0 0 10px}.ac-s div{display:grid;grid-template-columns:92px minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr);gap:8px;font-size:14.5px;padding:5px 0;color:#ddd}.ac-s div span:first-child{color:#8a8a8a}.ac-s p{margin:8px 0 0;color:#9a9a9a;font-size:13.5px;line-height:1.6}
.ac-more{width:100%;height:44px;margin-top:8px;border:1px solid #2c2c2c;border-radius:8px;background:none;color:#bbb;font:inherit;font-size:15px}.ac-w{font-size:16px;line-height:1.75;margin:0;padding:0;list-style:none}.ac-w li{border-top:1px solid #1d1d1d;padding:11px 0}.ac-w li small{display:block;color:#8a8a8a;font-size:13.5px}.lb-row.t[data-i]{cursor:pointer}
@container (max-width:700px){.ac-cols,.ac-m{grid-template-columns:minmax(0,1fr)}.ac-phone{display:flex}.ac-phone button{flex:1;height:42px;font-size:16px}.ac-cols>div:not(.on){display:none}.ac-side{display:none}.ac-k{grid-template-columns:repeat(2,minmax(0,1fr))}.ac-o{grid-template-columns:78px minmax(0,1.15fr) minmax(0,1fr) 78px;font-size:14.5px}.ac-o span{font-size:13px}.ac-s{padding:8px 10px}.ac-s div{grid-template-columns:78px minmax(0,1.2fr) minmax(0,1fr) minmax(0,.9fr);font-size:13px}}`;document.head.append(css);
css.textContent+='.ac-c{position:relative;touch-action:pan-y;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.ac-c i,.ac-c u,.ac-c span{position:absolute;pointer-events:none}.ac-c i{width:1px;background:#8a8a8a;top:0}.ac-c u{width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#fff}.ac-c span{background:#232323;border-radius:6px;padding:5px 10px;color:#aaa;font-size:14px;line-height:1.4;white-space:nowrap}.ac-c span b{display:block;color:#fff;font-size:18px}.ac-c [hidden]{display:none}';
const API='https://api.hyperliquid.xyz/info',rest=ms=>new Promise(r=>setTimeout(r,ms));
async function ask(body){for(let k=0;;k++){const a=new AbortController(),t=setTimeout(()=>a.abort(),20000);try{const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:a.signal});if(r.ok)return await r.json();if(r.status!==429||k>2)throw Error(r.status===429?'问得太快，交易所要我们等一分钟':'交易所返回 '+r.status);}finally{clearTimeout(t);}await rest(6000*(k+1));}}
// Through the server's line; answers come back by dkTraders.
function server(q){return new Promise((ok,no)=>{if(!homeLinked())return no(Error('还没连上服务器'));const k=q.a+(q.a==='list'?q.w+!!q.lose:q.a==='who'?(q.i=++ids):''),t=setTimeout(()=>{waits.delete(k);no(Error('服务器没有回应'));},9000);waits.set(k,x=>{clearTimeout(t);waits.delete(k);ok(x);});try{SV.ws.send(JSON.stringify({op:'traders',...q}));}catch(e){no(e);}});}
root.dkTraders=q=>waits.get(q.a+(q.a==='list'?q.w+q.lose:q.a==='who'?q.i:''))?.(q);
const seg=(l,on,k)=>`<div class="ac-sg">${l.map(([v,n])=>`<button type="button" data-${k}="${v}" aria-pressed="${v===on}">${n}</button>`).join('')}</div>`;
// Drawn anew at the same place: Safari's engine goes to the top when the content of a page just shown again is replaced.
function fill(h){const e=box.closest('#liq-board'),y=e?.scrollTop;box.innerHTML=h;if(y&&e.scrollTop!==y)e.scrollTop=y;}
// ---- lists ----
// One line of the lists: [address, worth, gain, fall, volume, , coin, long, dollars]
const line=([u,v,p,d,vol,,c,long,z])=>`<button type="button" class="ac-r" data-u="${u}"><span><b>${ad(u)}</b>${v>0&&vol/v>100?'<i class="ac-g">高频</i>':''}<small>净值 ${usd(v)}${d===null?'':' · 回撤 '+Math.round(d*100)+'%'}</small></span><span>${c?`<small style="margin:0 0 2px">最大仓位</small><span class="m">${nm(c)} ${long?'多':'空'} ${usd(z)}</span>`:'<small>现在没看到仓位</small>'}</span><span class="n">${pn(p)}<i>›</i></span></button>`;
// The kept ones are asked by this device itself, one after another.
const kept=new Map();
const compactPhone=()=>matchMedia('(max-width:600px) and (max-device-width:600px)').matches;
function favs(){
 const l=dkFav.get()||[];if(!l.length)return '<p class="ac-n">还没有收藏。点进一个账户，按右上角的“收藏”。</p>';
 return l.map(u=>{const x=kept.get(u);if(!x)return `<button type="button" class="ac-r" data-u="${u}"><span><b>${ad(u)}</b><small>读取中…</small></span><span></span><span class="n"><i>›</i></span></button>`;if(x.error)return `<button type="button" class="ac-r" data-u="${u}"><span><b>${ad(u)}</b><small>没读到</small></span><span></span><span class="n"><i>›</i></span></button>`;
  const q=x.p[{day:'perpDay',week:'perpWeek',month:'perpMonth'}[want.w]],h=q?.pnlHistory||[],f=fall(q,x.p[want.w]),big=x.pos[0];if(compactPhone()){
   const loss=f?f.deep:null,delta=h.length?h.at(-1)[1]-h[0][1]:0;
   return `<button type="button" class="ac-r ph-account" data-u="${u}">
    <span><b>${big?nm(big.coin)+(+big.szi>0?' 多':' 空'):'无持仓'}</b><small>${ad(u)}</small></span>
    <span>${big?usd(+big.positionValue):'—'}<small>${loss==null?'':'回撤 '+Math.round(loss*100)+'%'}</small></span>
    <span class="n">${usd(x.v)}<small>${h.length?pn(delta):'—'}</small></span></button>`;
  }
  return line([u,x.v,h.length?h.at(-1)[1]-h[0][1]:0,f?f.deep:null,+q?.vlm||0,0,...(big?[big.coin,+big.szi>0,+big.positionValue]:[])]);}).join('');
}
async function readKept(g){
 for(const u of dkFav.get()||[]){if(kept.get(u)?.at>Date.now()-3e5)continue;if(g!==turn||view.v!=='list'||want.part!=='fav'&&!root.dkOff)return;
  try{const d={u};(await facts(d))();kept.set(u,{at:Date.now(),p:d.p,pos:d.pos.sort((a,b)=>b.positionValue-a.positionValue),v:d.total});}catch{if(!kept.has(u))kept.set(u,{error:1,at:0});}
  if(g===turn&&view.v==='list'&&box)list();await rest(dkFav.get().length>10?1000:300);}
}
function winners(){const q=got[want.w+want.lose];if(!q)return '<p class="ac-n">读取中…</p>';if(q.error)return `<p class="ac-n">${esc(q.error)}</p>`;if(!q.x.length)return `<p class="ac-n">${q.all?'服务器正在一个个核对，已核 '+q.done+' / '+q.all+'，过几分钟再看':'服务器还在读官方榜，过几分钟再看'}</p>`;
 return q.x.map(line).join('');}
// What is left of an account, asked again after five minutes while it is on the screen; half an hour old: not shown any more.
const left=u=>{const x=seen.get(u);return x&&Date.now()-x[1]<18e5?usd(x[0]):'…';};
function busts(){const q=got.busts;if(!q)return '<p class="ac-n">读取中…</p>';if(q.error)return `<p class="ac-n">${esc(q.error)}</p>`;if(!q.x.length)return '<p class="ac-n">近 24 小时还没有</p>';
 return q.x.slice(0,view.more?40:20).map(([t,,c,s,v,u,n,lost=null])=>compactPhone()?`<button type="button" class="ac-r ph-account" data-u="${u}">
  <span><b>${nm(c)} ${s==='SELL'?'多单':'空单'}</b>${n>1?' <small style="display:inline">分'+n+'次</small>':''}<small>${ad(u)}</small></span>
  <span>${usd(v)}<small data-left="${u}">${left(u)}</small></span>
  <span class="n">${lost===null?'<small>计算中</small>':pn(-lost)}<small>${when(t)}</small></span></button>`:`<button type="button" class="ac-r" data-u="${u}"><span><b>${ad(u)}</b><small style="white-space:normal">${when(t)} · ${nm(c)} ${s==='SELL'?'多单':'空单'}${n>1?' · 分 '+n+' 次':''}</small></span><span><small style="margin:0 0 2px">仓位 ${usd(v)}</small><span class="m">剩 <span data-left="${u}">${left(u)}</span></span></span><span class="n">${lost===null?'<span style="color:var(--dk-muted,#8a8a8a);font-size:14px;font-weight:400">亏损还在算</span>':pn(-lost)}<i>›</i></span></button>`).join('')+(q.x.length>20&&!view.more?'<button type="button" class="ac-more" data-more>再看 20 个</button>':'');}
function list(){
 const off=!!root.dkOff;if(off&&(want.part==='win'||want.part==='lose'))want.part='bust';const q=got[want.w+want.lose];note.textContent=off?(compactPhone()?'Hyperliquid · 每小时更新，延迟 1–2 小时':'Hyperliquid 每小时的完整记录，晚一两个小时'):want.part==='fav'?'你收藏的，最多 30 个':q?.at?'Hyperliquid 永续合约 · '+when(q.at)+' 起核对，已核 '+q.done+' / '+q.all:'Hyperliquid 永续合约';
 fill(`<div class="ac-phone ac-sg">${(off?[]:[['win','赚钱的'],['lose','亏钱的']]).concat([['bust','刚爆的'],['fav','已收藏']]).map(([v,n])=>`<button type="button" data-part="${v}" aria-pressed="${want.part===v}">${n}</button>`).join('')}</div><div class="ac-cols"><div class="${want.part==='bust'?'on':''}">${compactPhone()?'<div class="ac-label"><span>合约 / 地址</span><span>仓位 / 剩余</span><span>24h 亏损 ↓ / 时间</span></div>':'<div class="ac-t"><h3>刚爆的<em>近 24 小时，按亏的钱排</em></h3></div>'}${busts()}</div><div class="${want.part==='bust'?'':'on'}"><div class="ac-t">${off?(compactPhone()?'':'<h3>已收藏</h3>'):`<span class="ac-side">${seg([['win','赚钱的'],['lose','亏钱的'],['fav','已收藏']],want.part==='fav'?'fav':want.lose?'lose':'win','part')}</span>${seg(W,want.w,'w')}`}</div>${off||want.part==='fav'?news()+(compactPhone()?`<div class="ac-label"><span>最大仓位 / 地址</span><span>金额 / 回撤</span><span>净值 / ${W.find(r=>r[0]===want.w)?.[1]}盈亏</span></div>`:'')+favs():winners()}</div></div>`);
}
let listed=0;
// The iPad shows this page all day: read again every five minutes while it can be seen.
setInterval(()=>{if(box?.offsetParent&&!document.hidden&&view.v==='list'&&Date.now()-listed>LEFT)load();},3e4);
async function load(){
 listed=Date.now();if(want.part==='fav')tell({a:'get'});
 const g=++turn,key=want.w+want.lose,show=()=>{if(g===turn&&view.v==='list'&&box)list();};list();if(want.part==='fav'||root.dkOff)readKept(g);
 await Promise.all([root.dkOff?0:server({a:'list',w:want.w,lose:want.lose}).catch(e=>({error:e.message})).then(q=>{if(!q.error||!got[key]?.x)got[key]=q;show();}),got.busts&&Date.now()-got.busts.got<6e4?0:server({a:'busts'}).catch(e=>({error:e.message})).then(q=>{q.got=Date.now();if(!q.error||!got.busts?.x)got.busts=q;show();})]);
 await money(g);
}
let moneyOf=0;
async function money(g){
 if(moneyOf===g)return;moneyOf=g;/* one round at a time; it goes on to 40 when more are opened */
 try{for(let i=0;i<(view.more?40:20);i++){const u=got.busts?.x?.[i]?.[5];if(!u)return;if(Date.now()-(seen.get(u)?.[1]||0)<LEFT)continue;if(g!==turn||view.v!=='list')return;try{const [a,b]=await Promise.all([ask({type:'clearinghouseState',user:u}),ask({type:'clearinghouseState',user:u,dex:'xyz'})]);seen.set(u,[(+a.marginSummary?.accountValue||0)+(+b.marginSummary?.accountValue||0),Date.now()]);}catch{return;}for(const e of box?.querySelectorAll(`[data-left="${u}"]`)||[])e.textContent=left(u);await rest(250);}}finally{if(moneyOf===g)moneyOf=0;}
}
// ---- one account ----
async function trades(u,g,first2000){ // the last 2,000, and further back to 30 days where four more pages are enough
 // Pages meet at one moment, so the trades of that moment come twice, one of them perhaps cut short: each is kept once, the longer one.
 const all=new Map(),add=l=>{for(const f of l){const k=f.coin+'|'+f.tid+'|'+f.time+'|'+f.startPosition,o=all.get(k);if(!o||+f.sz>+o.sz)all.set(k,{...f,user:u});}},last=(await ask({type:'userFills',user:u,aggregateByTime:true})).reverse(),from=Date.now()-30*DAY,mine=l=>l.map(f=>({...f,user:u}));
 if(last.length<2000||last[0].time<=from)return {l:mine(last),from:last.length<2000?0:last[0].time};first2000?.({l:mine(last),from:last[0].time});
 const first=last[0].time;let at=from;for(let k=0;k<4;k++){if(g!==turn)return null;const p=await ask({type:'userFillsByTime',user:u,startTime:at,endTime:first,aggregateByTime:true});add(p);if(p.length<2000){add(last);return {l:[...all.values()].sort((a,b)=>a.time-b.time),from};}at=p.at(-1).time;await rest(400);}
 return {l:mine(last),from:first};
}
async function facts(d){
 const [p,a,b]=await Promise.all([ask({type:'portfolio',user:d.u}),ask({type:'clearinghouseState',user:d.u}),ask({type:'clearinghouseState',user:d.u,dex:'xyz'})]);return ()=>{d.p=Object.fromEntries(p);d.pos=[...(a.assetPositions||[]),...(b.assetPositions||[])].map(x=>x.position).filter(x=>+x.szi);d.worth=(+a.marginSummary?.accountValue||0)+(+b.marginSummary?.accountValue||0);d.total=+d.p.day?.accountValueHistory?.at(-1)?.[1]||d.worth;d.at=Date.now();};
}
async function head(d,on){const put=await facts(d);if(!on())return false;put();one();return true;}
async function account(u,back){
 const g=++turn,d=view={v:'one',u,back:back||{v:'list'},span:'month',sort:'new',open:new Set(),n:25},on=()=>g===turn&&view===d&&box;tell({a:'get'});one();box.closest('#liq-board')?.scrollTo?.(0,0);
 try{
  if(!await head(d,on))return;
  const take=t=>{if(!on())return;d.from=t.from;d.fills=t.l;d.r=rounds(t.l);one();};d.more=true;const t=await trades(u,g,take);if(!t||!on())return;d.more=false;take(t);
  // Funding from the beginning of the oldest round that counts (90 days at most), as far as 16 pages go. How far that was is said.
  const month=Date.now()-30*DAY,begin=Math.min(Date.now(),...[...d.r.done.filter(r=>r.t1>=month),...d.r.open].map(r=>r.t0)),a=Math.max(begin,Date.now()-90*DAY),fund=[],had=new Set();let at=a,b=a;
  try{for(let k=0;k<16;k++){const l=await ask({type:'userFunding',user:u,startTime:at});if(!on())return;for(const x of l){const id=x.time+x.delta?.coin;if(!had.has(id)){had.add(id);fund.push(x);}}if(l.length<500){b=Infinity;break;}b=l.at(-1).time;at=l[0].time<b?b:b+1;/* all coins are paid in one millisecond: a page may end in the middle of it */await rest(500);}}catch{if(!on())return;}
  d.r=rounds(d.fills,fund);d.fills=null;d.fund={a,b};one();

 }catch(e){if(on()){d.error=e.name==='AbortError'?'交易所没有回应，点返回再进来一次':e.message;one();}}
}
// V113: a finger or the mouse on the curve shows the nearest recorded point; nothing is made up between two of them.
let plot=null,finger=null;
function tip(){
 const c=box?.querySelector('.ac-c');if(!c||!plot)return;const [i,u,s]=c.querySelectorAll('i,u,span');i.hidden=u.hidden=s.hidden=finger===null;if(finger===null)return;
 const r=c.getBoundingClientRect(),k=r.width/plot.w,x=(finger-r.left)/k;let p=plot.v[0];for(const q of plot.v)if(Math.abs(plot.X(q[0])-x)<Math.abs(plot.X(p[0])-x))p=q;
 const px=plot.X(p[0])*k,py=plot.Y(p[1])*k,t=new Date(p[0]),h=two(t.getHours())+':'+two(t.getMinutes()),md=t.getMonth()+1+'/'+t.getDate();i.style.left=px+'px';i.style.height=(plot.h-22)*k+'px';u.style.left=px+'px';u.style.top=py+'px';
 s.innerHTML=(plot.span==='day'?h:plot.span==='allTime'?t.getFullYear()+'/'+md:md+' '+h)+'<b>'+usd(p[1])+'</b>';const left=px<r.width/2,w=s.offsetWidth;s.style.left=Math.max(0,Math.min(r.width-w,left?px+12:px-12-w))+'px';s.style.top=(py<r.height/2?(plot.h-22)*k-s.offsetHeight-6:4)+'px';
}
function touch(b){
 if(b.dkTip)return;b.dkTip=true;const on=e=>e.target.closest?.('.ac-c'),off=()=>{if(finger!==null){finger=null;tip();}};let held=null;
 // The box keeps the finger: the page below it is drawn anew while an account is still being read.
 b.addEventListener('pointerdown',e=>{if(!on(e))return;held=e.pointerId;finger=e.clientX;try{b.setPointerCapture(e.pointerId);}catch{}tip();});
 b.addEventListener('pointermove',e=>{if(held===e.pointerId||held===null&&e.pointerType==='mouse'&&on(e)){finger=e.clientX;tip();}else if(held===null)off();});
 for(const k of ['pointerup','pointercancel','pointerleave'])b.addEventListener(k,e=>{if(held!==null&&held!==e.pointerId)return;held=null;off();});
}
function curve(d){
 const q=d.p[d.span],v=(q?.accountValueHistory||[]).map(x=>[x[0],+x[1]]);if(v.length<2)return '<p class="ac-n">这段时间没有记录</p>';const w=600,h=230,a=v[0][0],b=v.at(-1)[0],top=Math.max(...v.map(x=>x[1]),1)*1.08,X=t=>58+(t-a)/(b-a||1)*(w-62),Y=y=>h-22-y/top*(h-34),pts=v.map(x=>X(x[0]).toFixed(1)+','+Y(x[1]).toFixed(1)).join(' ');let s='';
 for(const k of [0,.5,1]){const y=Y(top/1.08*k);s+=`<line x1="58" x2="${w}" y1="${y}" y2="${y}" stroke="var(--dk-grid,#1d1d1d)"/><text x="0" y="${y+4}" fill="var(--dk-muted,#8a8a8a)" font-size="13">${k?usd(top/1.08*k):'0'}</text>`;}
 for(const k of [0,.33,.66,.92]){const t=new Date(a+(b-a)*k);s+=`<text x="${X(+t)}" y="${h-4}" fill="var(--dk-muted,#8a8a8a)" font-size="13">${d.span==='day'?two(t.getHours())+':'+two(t.getMinutes()):d.span==='allTime'?t.getFullYear()+'/'+(t.getMonth()+1):t.getMonth()+1+'/'+t.getDate()}</text>`;}
 for(const r of d.r?.done||[])for(const x of r.steps)if(x.liq&&x.t>a&&x.t<b)s+=`<line x1="${X(x.t)}" x2="${X(x.t)}" y1="${h-30}" y2="${h-22}" stroke="var(--dk-gold,#ffbe3c)" stroke-width="2"/>`;
 plot={v,X,Y,w,h,span:d.span};
 return `<div class="ac-c"><svg viewBox="0 0 ${w} ${h}" width="100%" style="display:block" role="img" aria-label="账户净值">${s}<polygon points="58,${h-22} ${pts} ${X(b)},${h-22}" fill="rgba(200,210,235,.10)"/><polyline points="${pts}" fill="none" stroke="var(--dk-ink,#d5dcf2)" stroke-width="1.8"/></svg><i hidden></i><u hidden></u><span hidden></span></div>${(d.r?.done||[]).some(r=>r.liq)?'<p class="ac-n" style="margin:2px 0 0"><span style="color:var(--dk-gold,#ffbe3c)">▎</span>被强平的时间</p>':''}`;
}
const whole=(r,d)=>d.fund&&r.t0>=d.fund.a&&(r.t1||0)<=d.fund.b&&(r.t1||d.fund.b===Infinity),paidUp=d=>!d.fund?'资金费'+(d.error?'没读到':'读取中'):d.fund.b===Infinity?d.r.done.some(r=>r.t0<d.fund.a&&!r.part)?'资金费从 '+(t=>t.getMonth()+1+'/'+t.getDate())(new Date(d.fund.a))+' 算起，更早的没扣':'':d.fund.b<=d.fund.a?'资金费没读到，没扣':'资金费只读到 '+(t=>t.getMonth()+1+'/'+t.getDate())(new Date(d.fund.b))+'，之后的没扣';
const marks=r=>(r.steps.some(s=>s.liq)?'<i class="ac-g q">强平</i>':'')+(r.down?`<i class="ac-g">${r.long?'越跌越加':'越涨越加'} ${r.down} 次</i>`:'')+(r.part?'<i class="ac-g">开头不全</i>':'');
// Step by step, and what has been earned or lost by it so far.
function story(r,d,open){
 const worth=(d.p.month?.accountValueHistory||[]).filter(x=>x[0]<=r.t0).at(-1)?.[1];
 return `<div class="ac-s">${(r.steps.length>30?[...r.steps.slice(0,15),null,...r.steps.slice(-10)]:r.steps).map(x=>!x?`<p style="margin:4px 0">中间还有 ${r.steps.length-25} 步</p>`:`<div><span>${when(x.t)}</span><span>${x.act==='开'||x.act==='加'?(x.act==='开'?'开':'加')+(r.long?'多':'空'):x.act+'仓'} ${+x.z.toPrecision(5)}${x.liq?'<i class="ac-g q">强平</i>':''}</span><span>${px(x.p)}</span><span>剩 ${+x.left.toPrecision(5)}</span></div>`).join('')}<p>${open?'已经落袋 '+pn(r.net)+'：':''}价差 ${pn(r.gross)} · 手续费 −$${r.fee.toFixed(r.fee<100?2:0)} · 资金费 ${d.fund?(r.fund>=0?'+':'−')+'$'+Math.abs(r.fund).toFixed(Math.abs(r.fund)<100?2:0)+(whole(r,d)?'':'（没读全）'):'读取中'}${r.in&&!r.part?' · 平均开仓价 '+px(r.inUSD/r.in):''}${worth>0&&!r.part?' · 占开仓前净值 '+pct(100*r.net/worth):''}</p></div>`;
}
function row(r,i,d){
 const id=r.coin+r.t0+r.t1,tags=marks(r);
 return `<button type="button" class="ac-o" data-r="${esc(id)}" aria-expanded="${d.open.has(id)}"><span>${when(r.t1||r.t0)}</span><b>${nm(r.coin)} <span style="color:${r.long?UP:DN};font-size:inherit">${r.long?'多':'空'}</span></b><span>最大 ${usd(r.top)} · ${span(r.t1-r.t0)}</span><span class="r">${pn(r.net)}</span>${tags?`<span style="grid-column:2/-1;margin-top:-4px">${tags}</span>`:''}</button>`+(d.open.has(id)?story(r,d):'');
}
function one(){
 const d=view,p=d.p;note.textContent='公开的匿名地址，数据直接来自交易所';let h=`<div class="ac-h"><button type="button" data-back aria-label="返回">‹</button><div><b data-wallet="${esc(d.u)}">${ad(d.u)}</b><span>${p?.allTime?.accountValueHistory?.length?(t=>t.getFullYear()+' 年 '+(t.getMonth()+1)+' 月开始')(new Date(p.allTime.accountValueHistory[0][0])):'&nbsp;'}</span></div><button type="button" class="ac-f" data-fav aria-pressed="${dkFav.has(d.u)}">${dkFav.has(d.u)?'★ 已收藏':'☆ 收藏'}</button>${FW.taken||root.dkOff?'':`<button type="button" class="ac-f" data-follow aria-pressed="${!!follows(d.u)}">${follows(d.u)?'盯着':'盯他'}</button>`}</div>`;
 if(!p){box.innerHTML=h+`<p class="ac-n">${d.error?esc(d.error):'读取中…'}</p>`;return;}
 const m=p.perpMonth?.pnlHistory||[],made=m.length?+m.at(-1)[1]-m[0][1]:0,f=fall(p.perpMonth,p.month),j=d.r&&judge(d.r.done,Date.now()-30*DAY,d.r.open),short=d.from&&d.from>Date.now()-30*DAY+6e4?`只读到最近 ${((Date.now()-d.from)/DAY).toFixed(1)} 天的成交`:'',wait=d.error?'—':'…',k=[['账户净值',usd(d.total)],['30 天盈亏',pn(made)],['30 天最大回撤',f?(f.deep*100).toFixed(0)+'%':'—'],['胜率',j?j.n?Math.round(100*j.win/j.n)+`%<em>${j.n} 轮</em>`:'—':wait],['去掉赚最多那轮，剩',j?j.n?pn(j.rest):'—':wait],['一轮一般拿',j?j.hold===null?'—':span(j.hold):wait],['亏的单里逆势加过仓',j?j.lost?Math.round(100*j.down/j.lost)+`%<em>${j.down} / ${j.lost}</em>`:'—':wait],['被强平',j?j.liq+' 轮':wait]];
 h+=`<div class="ac-k">${k.map(([n,v])=>`<div><small>${n}</small><b>${v}</b></div>`).join('')}</div>`+followed(d.u);if(d.error)h+=`<p class="ac-n" style="color:var(--dk-gold,#e9a23b)">${esc(d.error)}</p>`;if(short||j?.part||d.fund&&paidUp(d))h+=`<p class="ac-n">${[short&&'成交太多，'+short+'，上面几项也只按这段算'+(d.more?'，正在往前读':''),j?.part?j.part+' 轮的开头没读到，列出来但不算进胜率':'',d.fund&&paidUp(d)].filter(Boolean).join('；')}。</p>`;
 h+=`<div class="ac-m"><div><div class="ac-t"><h3>净值</h3>${seg([['day','一天'],['week','一周'],['month','一月'],['allTime','全部']],d.span,'span')}</div>${curve(d)}</div><div><div class="ac-t"><h3>现在的仓位</h3><span>${d.pos.length&&d.worth>0?(d.pos.reduce((n,x)=>n+ +x.positionValue,0)/d.worth).toFixed(1)+' 倍':''}</span></div>${d.pos.length?d.pos.sort((a,b)=>b.positionValue-a.positionValue).slice(0,d.every?99:6).map(x=>{const r=d.r?.open.find(r=>r.coin===x.coin&&r.now>0===+x.szi>0),id=r&&r.coin+r.t0+r.t1,seen=r&&d.open.has(id),long=+x.szi>0,mark=x.positionValue/Math.abs(x.szi),liq=+x.liquidationPx,far=liq>0?Math.abs(liq/mark-1)*100:null;return `<${r?'button type="button" data-r="'+esc(id)+'" aria-expanded="'+seen+'"':'div'} class="ac-p"><div><b>${nm(x.coin)} <span style="color:${long?UP:DN}">${long?'多':'空'}</span></b><b>${usd(x.positionValue)}</b></div><div><span>开仓 ${px(+x.entryPx)}</span><span>浮盈亏 ${pn(+x.unrealizedPnl)}</span></div><div><span>${liq>0?'爆仓价 '+px(liq):'暂时没有爆仓价'}</span>${far===null?'':`<span${far<5?' style="color:var(--dk-gold,#ffbe3c)"':''}>再${long?'跌':'涨'} ${far.toFixed(1)}% 就爆</span>`}</div>${r?`<div><span>加减仓 ${r.steps.length} 步${marks(r)}</span><span>${seen?'收起':'展开'}</span></div>`:''}</${r?'button':'div'}>${seen?story(r,d,true):''}`;}).join('')+(d.pos.length>6&&!d.every?`<button type="button" class="ac-more" data-every>还有 ${d.pos.length-6} 个小的</button>`:''):'<p class="ac-n">现在空仓</p>'}</div></div>`;
 if(d.r){const l=d.r.done.slice();if(d.sort==='win')l.sort((a,b)=>b.net-a.net);else if(d.sort==='lose')l.sort((a,b)=>a.net-b.net);
  h+=`<div class="ac-t"><h3>每一轮<em>从开仓到平完算一轮，已扣手续费${paidUp(d)?'；'+paidUp(d):'和资金费'}</em></h3>${seg([['new','最近'],['win','赚最多'],['lose','亏最多']],d.sort,'sort')}</div>${l.length?l.slice(0,d.n).map((r,i)=>row(r,i,d)).join(''):'<p class="ac-n">没有平完的</p>'}${l.length>d.n?`<button type="button" class="ac-more" data-more>再看 25 轮（共 ${l.length} 轮）</button>`:''}`;}
 else if(!d.error)h+='<p class="ac-n">正在读成交记录…</p>';
 h+='<p class="ac-n">胜率和每一轮只算 Hyperliquid 的永续合约，他在别处可能有对冲，这里看不到。</p>';
 fill(h);tip();
}
// ---- around one liquidation ----
async function review(x,back){ // [time, venue, coin, dollars, long]
 const g=++turn,d=view={v:'review',x,back:back||{v:'list'}},on=()=>g===turn&&view===d&&box,[t,venue,c,v,long]=x;event();box.closest('#liq-board')?.scrollTo?.(0,0);
 if(venue==='Hyperliquid')server({a:'who',t,usd:v,c:x[5]||c,long:long?1:0}).then(q=>{if(!on())return;d.who=q.x?.[5]||null;d.many=!!q.many;d.asked=true;event();if(d.who)trades(d.who,g).then(r=>{if(!on()||!r)return;const l=rounds(r.l);const y=[...l.done,...l.open].find(y=>y.coin===q.x[1]&&y.long===!!long&&y.steps.some(s=>s.liq&&t>s.t-12e4&&t<s.t1+12e4));if(!y){/* all his trades of that time are here and none is this liquidation: not his */if(r.from<t-12e4){d.who=null;d.many=true;}d.lost=true;event();return;}return ask({type:'userFunding',user:d.who,startTime:y.t0,endTime:y.t1||Date.now()}).then(p=>{if(p.length>=500){y.bare=true;return;}for(const x of p)if(x.delta?.coin===y.coin){y.fund+=+x.delta.usdc;y.net+=+x.delta.usdc;}},()=>{y.bare=true;}).then(()=>{if(on()){d.round=y;event();}});}).catch(()=>{if(on()){d.lost=true;event();}});}).catch(()=>{if(on()){d.asked=true;event();}});
 for(const s of [c+'USDT','1000'+c+'USDT','1000000'+c+'USDT'])try{const m=Math.floor(t/MIN)*MIN,l=await binanceFetch('/fapi/v1/klines?symbol='+encodeURIComponent(s)+'&interval=1m&startTime='+(m-10*MIN)+'&endTime='+(m+5*MIN)+'&limit=16',8000);if(!on())return;if(!Array.isArray(l)||!l.length)continue;d.k=l.map(k=>[+k[0],+k[1],+k[2],+k[3],+k[4],+k[7],+k[10],+k[5]]);d.a=around(d.k,t,long,v,Date.now());break;}catch{}
 if(on()){d.done=true;event();}
}
function event(){
 const d=view,[t,venue,c,v,long]=d.x,a=d.a;note.textContent='爆仓复盘';let h=`<div class="ac-h w"><button type="button" data-back aria-label="返回">‹</button><div><b>${esc(c)} <span style="display:inline;font-size:inherit;color:${long?DN:UP}">${long?'多':'空'}单</span> ${usd(v)}</b><span>${when(t,true)} · ${esc(venue)}</span></div></div>`;
 if(a){const l=d.k,w=600,H=170,lo=Math.min(...l.map(x=>x[3])),hi=Math.max(...l.map(x=>x[2])),X=i=>20+i*(w-40)/Math.max(1,l.length-1),Y=p=>12+(hi-p)/(hi-lo||1)*(H-40),m=Math.floor(t/MIN)*MIN;let s='';l.forEach((x,i)=>{const col=x[4]>=x[1]?UP:DN;s+=(x[0]===m?`<rect x="${X(i)-14}" y="4" width="28" height="${H-28}" fill="rgba(255,190,60,.13)"/><text x="${X(i)}" y="${H-6}" text-anchor="middle" fill="var(--dk-gold,#ffbe3c)" font-size="13">爆仓</text>`:'')+`<line x1="${X(i)}" x2="${X(i)}" y1="${Y(x[2])}" y2="${Y(x[3])}" stroke="${col}"/><rect x="${X(i)-9}" y="${Math.min(Y(x[1]),Y(x[4]))}" width="18" height="${Math.max(1.5,Math.abs(Y(x[1])-Y(x[4])))}" fill="${col}"/>`;});
  const by=a.sold===null?'':a.sold>=55?'主动卖的占 '+a.sold.toFixed(0)+'%，是砸下来的':a.sold<=45?'主动买的占 '+(100-a.sold).toFixed(0)+'%，是买上去的':'主动买卖差不多，没有哪边特别猛';
  const e=venue==='Hyperliquid'?d.round?`进场均价 <b>${d.round.part?d.round.entry?px(d.round.entry):'未知':px(d.round.inUSD/d.round.in)}</b>，这一轮 ${pn(d.round.net)}<small>真实成交，已扣手续费${d.round.bare?'':'和资金费'}${d.round.down?'；中间逆势加过 '+d.round.down+' 次仓':''}${d.round.part?'；开头没读全'+(d.round.entry?'，均价是按平仓盈亏倒推的':''):''}</small>`:d.many?'同一时间有差不多的几笔，认不准是谁的，就不标了':d.lost?'他的成交太多或没读到，这一轮找不出来，点下面看账户':d.who?'正在读他的成交…':d.asked?Date.now()-t<3*36e5?'是谁还不知道：完整记录晚一两个小时到，到时再点一次':Date.now()-t<48*36e5?'是谁还没对上：服务器正在补这两天的记录，晚点再点一次':'这一笔没有记下是谁':'正在找是哪个账户…':`进场价大概：${guess(a.price,long).map(([l,p])=>l+' 倍 <b>'+px(p)+'</b>').join('，')}<small>按爆仓那一分钟的均价粗估，${esc(venue)} 不公开真实的</small>`;
  h+=`<div style="margin:14px 0 6px"><svg viewBox="0 0 ${w} ${H}" width="100%" style="display:block;max-width:900px" role="img" aria-label="爆仓前 10 分钟和后 5 分钟">${s}</svg></div><ul class="ac-w"><li>爆之前 10 分钟：价格 <b>${pct(a.run,2)}</b>，${by}<small>动得最大的一分钟是 ${when(a.bigAt)}，${pct(a.big,2)}</small></li><li>这一单相当于币安那一分钟成交的 <b>${a.share===null?'—':a.share>=10?a.share.toFixed(0):a.share.toFixed(1)}%</b></li><li>那一分钟${long?'最低':'最高'} ${px(a.edge)}。下一分钟收盘 <b>${a.one===null?'还没到':pct(a.one,2)}</b>，再往后第 5 分钟收盘 <b>${a.five===null?'还没到':pct(a.five,2)}</b><small>${a.beyond===null?'':Math.abs(a.beyond)<.005?'后面 5 分钟没有再创新'+(long?'低':'高'):'后面 5 分钟又'+(long?'往下 ':'往上 ')+Math.abs(a.beyond).toFixed(2)+'%'}</small></li><li>${e}</li></ul>`;}
 else h+=`<p class="ac-n">${d.done?'币安没有这个币的报价，看不了前后的走势':'读取中…'}</p>`;
 if(d.who)h+=`<button type="button" class="ac-more" data-u="${d.who}">看这个账户 ${ad(d.who)} ›</button>`;box.innerHTML=h;
}
// ---- accounts he wants to be told about (server/follow.cjs) ----
let FW={users:[],steps:[],books:[],mine:null};
const follows=u=>FW.users.find(x=>x.u===u),tell=q=>{if(!homeLinked()){note.textContent='还没连上服务器';return;}try{SV.ws.send(JSON.stringify({op:'follow',...q}));}catch{}};
root.dkFollow=q=>{if(root.dkOff)return;if(q.step)FW.steps.push(q.step);else if(q.err&&!q.users){if(note)note.textContent=q.err;return;}else{FW={users:[],steps:[],books:[],...q};}if(box&&(view.v==='one'||view.v==='list'&&want.part==='fav'))paint();if(q.err&&note)note.textContent=q.err;};
function setFollow(u,change){if(FW.mine===null){note.textContent='名单还没读到，稍等一下再点';tell({a:'get'});return;}const l=FW.users.map(({u,name,least,paper})=>({u,name,least,paper})),i=l.findIndex(x=>x.u===u);if(!change){if(i>=0)l.splice(i,1);else if(l.length>=10){note.textContent='最多盯 10 个，先去掉一个';return;}else l.push({u,least:5e4,paper:false});}else if(i>=0)Object.assign(l[i],change);tell({a:'set',users:l});}
const did=([t,u,c,act,long,v,p,,pnl,liq],who)=>`<div class="ac-fs"><span>${when(t)}</span><span>${who?`<b>${ad(u)}</b> `:''}${liq?'被强平':act==='反手'?'反手做'+(long?'多':'空'):act+(long?'多':'空')} ${nm(c)} ${usd(v)}</span><span>${px(p)}</span><span>${act==='平'||act==='减'||act==='反手'||liq?pn(pnl):''}</span></div>`;
function followed(u){const x=follows(u);if(!x)return '';const b=FW.books.find(b=>b.u===u),s=FW.steps.filter(s=>s[1]===u).slice(-6).reverse();
 return `<div class="ac-p ac-fw"><div><b>盯着</b><span class="ac-sg">${[[5e4,'5万'],[2e5,'20万'],[1e6,'100万']].map(([v,n])=>`<button type="button" data-least="${v}" aria-pressed="${x.least===v}">${n}</button>`).join('')}</span></div><div><span>一次动作到这个金额，手机弹通知</span></div><div style="align-items:center"><span>模拟跟单${b?`：1 万本金，${when(b.since)} 起，成交 ${b.trades} 次，费用 −$${b.costs}`:'：只记账，不下单'}</span>${b?`<b style="color:var(--dk-ink,#eee);font-size:17px;margin-left:auto;white-space:nowrap">$${Math.round(b.worth).toLocaleString('en-US')} <span style="color:${b.gain>=0?UP:DN};font-size:14px">${pct(100*b.gain,2)}</span></b>`:''}<button type="button" class="ac-pb" data-paper aria-pressed="${!!x.paper}">${x.paper?'停掉':'开始'}</button></div>${b?.over?'<div><span style="color:var(--dk-gold,#e9a23b)">模拟账户亏光了</span></div>':''}${s.length?s.map(s=>did(s)).join(''):'<div><span>还没有动作</span></div>'}</div>`;}
function news(){if(!FW.users.length)return '';const s=FW.steps.slice(-6).reverse();return `<div class="ac-p ac-fw"><div><b>盯着的 ${FW.users.length} 个</b></div>${s.length?s.map(s=>did(s,true)).join(''):'<div><span>还没有动作</span></div>'}</div>`;}
css.textContent+='.ac-fw{margin:14px 0}.ac-fw .ac-sg button{height:30px;font-size:13.5px}.ac-fw .ac-pb{border:1px solid #333;border-radius:7px;background:none;color:#ccc;font:inherit;font-size:13.5px;height:30px;padding:0 12px;white-space:nowrap;flex:none}.ac-p .ac-fs{display:grid;grid-template-columns:86px minmax(0,1fr) auto minmax(70px,auto);gap:8px;border-top:1px solid #1d1d1d;padding-top:7px;color:#ddd;font-size:14.5px}.ac-fs span:first-child{color:#8a8a8a}.ac-fs span:last-child{text-align:right}.ac-fs b{font:600 14px ui-monospace,Menlo,monospace}.ac-h .ac-f+.ac-f{margin-left:0}';
globalThis.DKPhoneThemeAPI?.style(css);
const paint=()=>{if(view.v==='list')list();else if(view.v==='one')one();else event();};
root.dkAcc={
 show(b,n,what){box=b;note=n;touch(b);if(what?.review)review(what.review,what.back);else if(what?.u)account(what.u,what.back);else{view={v:'list'};load();}},
 // The kept accounts changed, here or on another device.
 kept(){if(!box)return;if(view.v==='one')one();else if(view.v==='list'&&want.part==='fav')load();},
 // Seen again after another page: newer numbers, the same place.
 back(){const d=view;if(!box)return;if(d.v==='list'){if(Date.now()-listed>6e4)load();}else if(d.v==='one'&&d.fund&&Date.now()-d.at>6e4){d.at=Date.now();head(d,()=>view===d&&box).catch(()=>{});}},
 close(){turn++;box=null;finger=null;view={v:'list'};},
 click(e){
  const q=e.target.closest('button');if(!q||!box)return false;const s=q.dataset;
  if('back' in s){const b=view.back;turn++;if(b.v==='board'){root.dkAcc.leave?.(b.d);return true;}if(b.v==='one'){view=b;one();return true;}if(b.v==='review'){const g=b.x;review(g,b.back);return true;}view={v:'list'};load();return true;}
  if(s.u){account(s.u,view.v==='review'?view:{v:'list'});return true;}
  if(s.w){want.w=s.w;load();return true;}if(s.part){want.part=s.part;if(s.part==='win'||s.part==='lose')want.lose=s.part==='lose';load();return true;}
  if(s.span){view.span=s.span;one();return true;}if(s.sort){view.sort=s.sort;view.n=25;one();return true;}
  if('follow' in s){setFollow(view.u);return true;}if(s.least){setFollow(view.u,{least:+s.least});return true;}if('paper' in s){setFollow(view.u,{paper:!follows(view.u)?.paper});return true;}
  if('fav' in s){if(!dkFav.flip(view.u))note.textContent='最多收藏 30 个，先去掉几个';return true;}if('every' in s){view.every=true;one();return true;}if('more' in s){if(view.v==='one')view.n+=25;else view.more=true;paint();if(view.v==='list')money(turn);return true;}
  if(s.r){view.open.has(s.r)?view.open.delete(s.r):view.open.add(s.r);one();return true;}return false;
 },
};
})(typeof window!=='undefined'?window:globalThis);
