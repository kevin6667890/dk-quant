/* V121: the "套利" tab of the liquidation board: the arbitrage simulation that runs on the server (server/arb-engine.cjs). Only shows
   what the server sends every two seconds while the tab is open; decides nothing and places nothing. */
(()=>{
'use strict';
const arbInk=globalThis.DKPhoneThemeAPI?.ink||((v)=>v);
addEventListener('dk-theme',()=>{if(body&&d)chart()});
const css=document.createElement('style');css.textContent=`
.ar-top{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0 0}
.ar-top button{border:1px solid #262626;border-radius:9px;background:none;color:#eee;font:inherit;text-align:left;padding:11px 13px;min-width:0;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start}.ar-top button[aria-pressed=true]{border-color:#7a643f;background:#1a1610}
.ar-top small{display:flex;align-items:center;gap:7px;color:#bbb;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ar-top i{flex:none;width:10px;height:3px;border-radius:2px}.ar-top b{display:block;font-size:25px;margin:5px 0 3px;white-space:nowrap}.ar-top span{display:block;color:#999;font-size:13.5px;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ar-line{color:#999;font-size:14px;line-height:1.55;margin:10px 0 0}.ar-line b{color:#ffbe3c;font-weight:600}.ar-cv{position:relative;height:150px;margin:12px 0 4px;border:1px solid #262626;border-radius:9px}.ar-cv canvas{position:absolute;inset:0;width:100%;height:100%}
.ar-r{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1.2fr) 112px;gap:2px 12px;align-items:center;border-top:1px solid #1d1d1d;padding:9px 2px;min-height:58px;width:100%}.ar-r[role=button]{cursor:pointer}.ar-r b{font-size:17px;overflow-wrap:anywhere}.ar-r b em{display:inline-block}.ar-r b em{font-style:normal;font-weight:500;font-size:12px;background:#2a2a2a;color:#bbb;border-radius:4px;padding:1px 6px;margin:0 3px 0 0;vertical-align:1px}.ar-r b em.w{background:#3a2408;color:#ffbe3c}
.ar-r small{display:block;color:#8f8f8f;font-size:13.5px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ar-r div{min-width:0}.ar-r .m{font-size:15px;color:#ddd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ar-r .n{text-align:right;font-size:17px;font-weight:700;white-space:nowrap}.ar-r .n small{font-weight:400}
.ar-more{grid-column:1/-1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px 12px;background:#141414;border:1px solid #262626;border-radius:8px;padding:10px 12px;margin-top:7px}.ar-more div{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ar-more small{margin:0 0 1px}
.ar-none{color:#8a8a8a;font-size:15px;padding:16px 2px;border-top:1px solid #1d1d1d;line-height:1.5}.ar-ev{border-top:1px solid #1d1d1d;padding:8px 2px;font-size:14.5px;color:#ccc;line-height:1.45}.ar-ev span{color:#888;margin-right:9px}.ar-box h3{margin-top:14px}
.ar-how{border:1px solid #333;background:none;color:#ccc;border-radius:7px;height:36px;padding:0 13px;font:inherit;font-size:14px;margin-top:12px}.ar-how+div{color:#aaa;font-size:14.5px;line-height:1.65;margin-top:8px}
@container(max-width:820px){.ar-top{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container(max-width:480px){.ar-top{gap:8px}.ar-top button{padding:9px 10px}.ar-top b{font-size:21px}.ar-top small{font-size:14px}.ar-top span{font-size:13px;white-space:normal}.ar-cv{height:125px}.ar-more{grid-template-columns:repeat(2,minmax(0,1fr))}.ar-r{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 84px;gap:2px 8px}.ar-r .n{font-size:16px}.ar-r small{font-size:13px}}`;document.head.append(css);globalThis.DKPhoneThemeAPI?.style(css);
const COLORS={gap:'#e9c883',shut:'#6ea8fe',clock:'#c792ea',fund:'#8a8a8a',loan:'#ff9f6e',spot:'#f178b6'},SHORT={gap:'价差+费率',shut:'充提关闭',clock:'结算错位',fund:'只追费率',loan:'借币卖现货',spot:'买现货'},UP='var(--down,#1fb26f)',DOWN='var(--up,#f0485a)';
const pad=n=>String(n).padStart(2,'0'),hm=t=>{const d=new Date(t);return pad(d.getHours())+':'+pad(d.getMinutes());},when=t=>{const d=new Date(t),n=new Date();return (d.toDateString()===n.toDateString()?'':(d.getMonth()+1)+'/'+d.getDate()+' ')+hm(t);};
const usd=v=>(v<0?'−$':'+$')+(Math.abs(v)>=1000?Math.round(Math.abs(v)).toLocaleString('en-US'):Math.abs(v).toFixed(2)),pct=(v,n=2)=>v==null||!Number.isFinite(v)?'—':(v<0?'−':'+')+Math.abs(v).toFixed(n)+'%',tone=v=>v>0?UP:v<0?DOWN:'var(--dk-muted,#ccc)',esc2=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const span=ms=>{const m=Math.max(0,Math.round(ms/6e4));return m<1?'不到1分钟':m<60?m+'分钟':m<2880?Math.floor(m/60)+'小时'+(m%60?m%60+'分':''):Math.floor(m/1440)+'天'+(Math.floor(m/60)%24?Math.floor(m/60)%24+'小时':'');};
let body=null,note=null,d=null,curve=[],timer=0,got=0,asked=0,only='',down=0,later=0,how=false;const openRows=new Set(),parts={};
const send=on=>{asked=Date.now();try{if(homeLinked())SV.ws.send(JSON.stringify({op:'arb',on}));}catch{}};
function show(b,n){body=b;note=n;got=0;for(const k in parts)delete parts[k];body.innerHTML='<div class="lb-note">读取中…</div>';send(1);clearInterval(timer);timer=setInterval(()=>{if(!body)return;if(Date.now()-got>7000&&Date.now()-asked>4000){if(!homeLinked()&&Date.now()-got>15000&&!d)say('还没连上服务器，连上会自动显示');send(1);}},1000);if(d&&Date.now()-d.t<20000)draw();}
function close(){if(!body)return;body=null;clearInterval(timer);send(0);}
function say(s){for(const k in parts)delete parts[k];body.innerHTML='<div class="lb-note">'+esc2(s)+'</div>';}
function take(q){if(!body)return;if(q.paused){got=Date.now();if(!d||Date.now()-d.t>10000)say(q.paused);else note.textContent=q.paused;return;}if(q.curve){curve=q.curve;if(d)chart();return;}if(!q.d)return;d=q.d;got=Date.now();draw();}
const more=l=>`<div class="ar-more">${l.map(([a,b,c])=>`<div><small>${a}</small><span${c!=null?` style="color:${tone(c)}"`:''}>${b}</span></div>`).join('')}</div>`,mark=(r)=>` <em style="color:var(--dk-ar-${r},${COLORS[r]})">${SHORT[r]}</em>`;
const kind=k=>k==='eat'?'吃费率':k==='close'?'等合拢':'';
const legs=(a,b,u)=>[['空的一边','$'+Math.round(a||u).toLocaleString('en-US')],['多的一边','$'+Math.round(b||u).toLocaleString('en-US')]],lost=p=>p.at&&!p.t1&&d.t-p.at>6e4?`行情断了 ${span(d.t-p.at)}`:'';
const spot=v=>/现货$/.test(v),name=v=>v.replace('现货',''),pair=(a,b)=>spot(a)?name(a)+' 借币卖 · 合约多':spot(b)?name(b)+' 合约空 · 买现货':a+' 空 · '+b+' 多',dry=' <em class="w">多半借不到</em>',share=' <em class="w">股票</em>';
function posRow(p){const o=openRows.has(p.id);return `<div class="ar-r" role="button" tabindex="0" aria-expanded="${o}" data-id="${p.id}"><div><b>${esc2(p.c)}${mark(p.r)}${p.k==='dry'?dry:''}${p.w?share:''}</b><small>$${p.usd.toLocaleString('en-US')} · ${span((p.t1||d.t)-p.t0)}</small></div><div><div class="m">${pair(p.a,p.b)}</div><small>${p.t1?'平了，在核对费率':lost(p)?'<span style="color:var(--dk-gold,#ffbe3c)">'+lost(p)+'</span>':p.why?'正在平：'+(p.la!==p.lb?`剩 空${Math.round(100*p.la)}% 多${Math.round(100*p.lb)}%`:p.why):p.nt?hm(p.nt)+' 结算 <span style="color:'+tone(p.nr)+'">'+pct(p.nr)+'</span>':'—'}</small></div><div class="n" style="color:${tone(p.net)}">${usd(p.net)}<small style="color:inherit">${pct(p.pct)}</small></div>${o?more([...legs(p.ua,p.ub,p.usd),['价差全合上能剩',p.both==null?'—':usd(p.both),p.both],[spot(p.a)?'费率减利息':'费率收付',usd(p.fund),p.fund],['开仓时价差',pct(p.gap0)],['现在价差',pct(p.gap)],['平时价差',pct(p.usual)],['费率一天',pct(p.day),p.day],['手续费','$'+p.fee.toFixed(2)],['进场时估计',pct(p.exp)],['最低到过',pct(p.low),p.low],['最高到过',pct(p.peak),p.peak]]):''}</div>`;}
function doneRow(t){const k='d'+t.id,o=openRows.has(k);return `<div class="ar-r" role="button" tabindex="0" aria-expanded="${o}" data-id="${k}"><div><b>${esc2(t.coin)}${mark(t.rule)}${t.kind==='dry'?dry:''}${t.rwa?share:''}</b><small>${t.bad?'<span style="color:var(--dk-gold,#ffbe3c)">'+esc2(t.bad)+'</span>':when(t.t1)+' · 拿'+span(t.t1-t.t0)}</small></div><div><div class="m">${WHY[t.why]||t.why}</div><small>${pair(t.a,t.b)}</small></div><div class="n" style="color:${tone(t.net)}">${usd(t.net)}<small style="color:inherit">${pct(t.pct)}</small></div>${o?more([...legs(t.ua,t.ub,t.usd),['价差赚亏',usd(t.price),t.price],[spot(t.a)?'费率减利息':'费率收付',usd(t.fund),t.fund],['手续费','−$'+t.fee.toFixed(2)],['开仓时价差',pct(t.gap0)],['平仓时价差',pct(t.gap1)],['平时价差',pct(t.usual)],['进场时估计',pct(t.exp)],['最低到过',pct(t.low),t.low],['最高到过',pct(t.peak),t.peak]]):''}</div>`;}
const WHY={closed:'价差合上了',norm:'平时的价差变了',flip:'费率不划算了',stop:'亏到线了',time:'拿满时间',leg:'一条腿快爆了',reopen:'充提开了',shut:'充提关了',back:'从高点回落',done:'该收的收完了',gone:'合约要下架',single:'只成交一条腿'};
const oppRow=o=>`<div class="ar-r"><div><b>${esc2(o.c)}${mark(o.r)}${o.shut?' <em class="w">充提关'+(o.shut===2?'(推断)':'')+'</em>':''}${o.k==='dry'?dry:''}</b><small>${pair(o.a,o.b)}</small></div><div><div class="m" style="color:${o.why?'var(--dk-gold,#ffbe3c)':UP}">${o.why||'条件够了，等盘口'}</div><small>${o.dev==null?'价差 '+pct(o.gap):'比平时 '+pct(o.dev)}</small></div><div class="n" style="color:${tone(o.net)}">${pct(o.net)}<small>一天 ${pct(o.day)}</small></div></div>`;
function put(k,html){const e=body.querySelector('[data-p='+k+']');if(e&&parts[k]!==html){parts[k]=html;e.innerHTML=html;}}
const compactPhone=()=>matchMedia('(max-width:600px) and (max-device-width:600px)').matches;
// Display order only: the curve data is indexed by the original server rule order.
const closedRules=new Set(['gap','fund','spot']);
let section='pos';
function selectSection(){
 const holder=body?.querySelector('.ar-box');
 if(!compactPhone()||!holder)return;
 let tabs=body.querySelector('.ar-sections');
 if(!tabs){
  tabs=document.createElement('div');tabs.className='rk-nav ar-sections';
  for(const [key,title] of [['pos','持仓'],['done','已平仓'],['opp','候选'],['ev','动态']]){
   const btn=document.createElement('button');btn.type='button';btn.textContent=title;btn.dataset.section=key;
   btn.onclick=()=>{section=key;selectSection()};tabs.append(btn);
  }
  holder.before(tabs);
 }
 for(const btn of tabs.children){
  const key=btn.dataset.section,selected=key===section,rows=holder.querySelector('[data-p='+key+']');
  btn.setAttribute('aria-pressed',String(selected));rows.hidden=!selected;rows.previousElementSibling.hidden=!selected;
 }
}
function phoneRules(){
 const closed=r=>closedRules.has(r.k);
 return '<div class="strategy h"><small>策略</small><div>平仓</div><div>胜率</div><div>累计盈亏</div></div>'+
  [...d.rules].sort((a,b)=>Number(closed(a))-Number(closed(b))).map(r=>{
   const selected=only===r.k;
   const detail=[r.n?'平均每笔 '+pct(r.avg):'本金 $'+d.capital.toLocaleString('en-US')];
   if(r.open)detail.push('拿着 '+r.open);
   if(r.k==='loan'&&(r.n||r.open))detail.push('大概借得到的那些 '+usd(r.easy||0));
   if(r.n>3)detail.push('去掉最赚的 3 个币 '+usd(r.rest));
   return `<button class="strategy" type="button" data-rule="${r.k}" aria-pressed="${selected}">
    <small><i style="background:var(--dk-ar-${r.k},${COLORS[r.k]})"></i>${esc2(SHORT[r.k]||r.name)}${closed(r)?'<em>已关</em>':''}</small>
    <div>${r.n}</div><div>${r.n?Math.round(100*r.win/r.n)+'%':'—'}</div>
    <b style="color:${tone(r.all)}">${usd(r.all)}</b>${selected?'<span class="detail">'+detail.join(' · ')+'</span>':''}</button>`;
  }).join('');
}
function draw(){
 if(!body||!d)return;if(down){clearTimeout(later);later=setTimeout(draw,500);return;} // a finger is on it: a button must not be exchanged under it
 if(!body.querySelector('[data-p=top]')){for(const k in parts)delete parts[k];body.innerHTML='<div class="ar-top" data-p="top"></div><div class="ar-cv"><canvas></canvas></div><p class="ar-line" data-p="line"></p><div class="lb-cols ar-box"><div><h3>拿着的<em data-p="n1"></em></h3><div data-p="pos"></div><h3>平掉的<em data-p="n2"></em></h3><div data-p="done"></div></div><div><h3>候选<em>还没进，黄字是差什么；右边是估计能剩多少，下面是费率</em></h3><div data-p="opp"></div><h3>刚发生的</h3><div data-p="ev"></div></div></div><button type="button" class="ar-how" data-how aria-expanded="false">这些数怎么来的</button><div data-p="how"></div>';}
 note.textContent='模拟，不下真单 · 跑了 '+span(d.t-d.since);const f=l=>only?l.filter(x=>(x.r||x.rule)===only):l;
 put('top',compactPhone()?phoneRules():d.rules.map(r=>`<button type="button" data-rule="${r.k}" aria-pressed="${only===r.k}"><small><i style="background:var(--dk-ar-${r.k},${COLORS[r.k]})"></i>${r.name}</small><b style="color:${tone(r.all)}">${usd(r.all)}</b><span>${r.n?`平了 ${r.n} 笔，赚的占 ${Math.round(100*r.win/r.n)}%`:'还没有平掉的'}${r.open?` · 拿着 ${r.open}`:''}</span><span>${r.n?`平均每笔 ${pct(r.avg)}`:'本金 $'+d.capital.toLocaleString('en-US')}</span>${r.k==='loan'&&(r.n||r.open)?`<span>大概借得到的那些 ${usd(r.easy||0)}</span>`:''}${r.n>3?`<span>去掉最赚的 3 个币 ${usd(r.rest)}</span>`:''}</button>`).join(''));
 const bad=Object.entries(d.health.venues).filter(([,v])=>v.bad||v.quote==null||v.quote>40||v.books&&!v.live),wait=only?(r=>r.hint+(r.n?`。平掉的 ${r.n} 笔来自 ${r.ev} 波行情`:'')+(r.bad?`，其中 ${r.bad} 笔数据有缺，过关时不算`:'')+(r.n?`；手续费贵一半的话是 ${usd(r.hard)}`:'')+(r.dd>=1?`。从最高处最多跌过 $${Math.round(r.dd).toLocaleString('en-US')}`:''))(d.rules.find(r=>r.k===only)):'';
 put('line',(wait?esc2(wait)+'。':'')+`盯着 ${d.coins} 个币，细看 ${d.watch} 个；抢了 ${d.signals} 次，${d.missed} 次没抢到，${d.single} 次只成交一条腿${d.blind?`，${d.blind} 次缺行情没法算`:''}${d.shares?.n?`；股票类 ${d.shares.n} 笔 ${usd(d.shares.net)}，不做了，不算在上面`:''}。`+(bad.length?` <b>${bad.map(([k,v])=>k+(v.quote==null?' 没连上':' 有问题')).join('、')}</b>`:' 五家交易所都正常。'));
 const p=f([...d.pos,...d.wait]),x=f(d.done),o=f(d.opp);put('n1',p.length?p.length+(compactPhone()?' 个 · 单边本金':' 个 · 本金写的是一边，赚亏是按现在的挂单估的'):'');put('pos',p.map(posRow).join('')||'<div class="ar-none">现在没有拿着的。条件不够就不进，空着是正常的。</div>');put('n2',x.length?'点一下看细账':'');put('done',x.slice(0,30).map(doneRow).join('')||'<div class="ar-none">还没有平掉的。</div>');put('opp',o.map(oppRow).join('')||'<div class="ar-none">现在没有像样的候选。</div>');put('ev',(d.events||[]).slice(0,10).map(([t,s])=>`<div class="ar-ev"><span>${when(t)}</span>${esc2(s)}</div>`).join('')||'<div class="ar-none">还没有。</div>');
 if(compactPhone())selectSection();
 put('how',how?'六套规则各有 1 万美元的模拟本金，亏了就少，每笔每边最多 2,000。看到机会后等 0.15 秒，再按那一刻真实的挂单一层层吃，吃过的挂单一分钟内不再算，手续费按普通用户的吃单价算。只成交一边的，再等 0.15 秒按那时的挂单平掉，亏损照记；同一个币连着两次这样，停 6 小时。交易所断线时不编价格，等恢复了按真价平。费率用交易所公布的实际结算数，结算前后 1 分钟内进出的，只算要付的，不算能收的。<br>“借币卖现货”假设币借得到。OKX 只公布利率和额度，池子里还有没有币要登录才看得见。利息一天超过 0.15%，说明借的人太多，标“多半借不到”，单独看。<br>模拟不出来的有这些：下单被拒、别人抢在前面、咱们自己的单子把价格推走、钱在两家之间来不及挪。真做的时候只会比这里差。':'');chart();
}
function chart(){
 const c=body?.querySelector('.ar-cv canvas');if(!c)return;const w=c.clientWidth,h=c.clientHeight,k=Math.min(2,devicePixelRatio||1);if(!w)return;if(c.width!==Math.round(w*k)||c.height!==Math.round(h*k)){c.width=Math.round(w*k);c.height=Math.round(h*k);}const g=c.getContext('2d');g.setTransform(k,0,0,k,0,0);g.clearRect(0,0,w,h);g.font='13px system-ui';
 const keys=d.rules.map(r=>r.k),pts=[...curve,[d.t,...d.rules.map(r=>r.all)]];if(pts.length<3){g.fillStyle=arbInk('#8a8a8a');g.textAlign='center';g.fillText('曲线每 5 分钟记一个点，等一会儿就有',w/2,h/2+4);return;}
 const idx=only?[keys.indexOf(only)]:keys.map((_,i)=>i),v=pts.flatMap(p=>idx.map(i=>p[i+1]||0)),lo=Math.min(0,...v),hi=Math.max(0,...v),room=Math.max(1,(hi-lo)*.12),a=pts[0][0],b=pts.at(-1)[0],X=t=>8+(w-76)*(t-a)/Math.max(1,b-a),Y=y=>12+(h-36)*(hi+room-y)/(hi-lo+2*room);
 g.strokeStyle=arbInk('#333');g.lineWidth=1;g.beginPath();g.moveTo(8,Y(0));g.lineTo(w-64,Y(0));g.stroke();g.textAlign='left';g.fillStyle=arbInk('#8a8a8a');g.fillText('$0',w-60,Y(0)+4);g.fillText(when(a),8,h-7);g.textAlign='right';g.fillText('现在',w-64,h-7);g.textAlign='left';
 const ends=[];for(const i of idx){g.strokeStyle=arbInk(COLORS[keys[i]]);g.lineWidth=2;g.lineJoin='round';g.beginPath();pts.forEach((p,j)=>j?g.lineTo(X(p[0]),Y(p[i+1]||0)):g.moveTo(X(p[0]),Y(p[i+1]||0)));g.stroke();ends.push([Y(pts.at(-1)[i+1]),keys[i],pts.at(-1)[i+1]]);}
 ends.push([Y(0),'',0]);ends.sort((p,q)=>p[0]-q[0]);let last=-99;for(const [y,r,n] of ends){if(!r){last=Math.max(last,y);continue;}if(Math.abs(y-Y(0))<14||y-last<14)continue;last=y;g.fillStyle=arbInk(COLORS[r]);g.fillText((n<0?'−$':'$')+Math.abs(n).toFixed(Math.abs(n)<100?1:0),w-60,y+4);}
}
function click(e){const b=e.target.closest('[data-rule],[data-id],[data-how]');if(!b||!d)return;if(b.dataset.rule)only=only===b.dataset.rule?'':b.dataset.rule;else if(b.dataset.id){const k=/^d/.test(b.dataset.id)?b.dataset.id:+b.dataset.id;if(!openRows.delete(k))openRows.add(k);}else{how=!how;b.setAttribute('aria-expanded',how);}down=0;draw();}
addEventListener('pointerdown',e=>{if(body?.contains(e.target))down=1;},true);for(const n of['pointerup','pointercancel'])addEventListener(n,()=>{if(down)setTimeout(()=>{down=0;},350);},true);
addEventListener('resize',()=>{if(body&&d)chart();});
window.dkArb={show,close,take,click};
})();
