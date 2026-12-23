/* White-screen test for the iPad (settings → 运行诊断 → 白屏测试). Loaded only while a test is on.
   iPadOS ends the page after about two hours on the dual chart although the page's own data stays the same size. Each step
   runs one kind of drawing, through the page's own functions, far faster than normal with everything else stopped.
   When iPadOS ends the page it is opened again, the step is noted as fatal and the next one starts.
   V70: leaving the page (another app, screen off) voids the step, since iPadOS may end a hidden page for other reasons;
   coming back starts the same step over. */
(()=>{
 const KEY='dk_lt',STEPS=[['all','全部一起（对照）'],['book','订单簿闪烁'],['tape','逐笔滚动'],['tip','K 线最后一根'],['full','K 线整张重画'],['quote','价格跳动']];
 const read=()=>{try{return JSON.parse(safeStorage.get(KEY)||'null')}catch{return null}},save=s=>safeStorage.set(KEY,JSON.stringify(s));
 const s=read();if(!s?.on)return;s.r=s.r||[];const min=ms=>Math.round(ms/6000)/10;
 // How the last run ended: a normal unload leaves "bye"; if iPadOS ended the page there is none.
 if(s.start){if(!s.bye)s.r.push({n:s.n,died:true,min:min(s.last-s.start)});else if(s.done)s.r.push({n:s.n,died:false,min:min(s.last-s.start)});}
 s.start=0;s.bye=false;s.done=false;
 const again=s.away;s.away=false;let away=false;
 const leave=()=>{if(s.done||!s.on||away)return;away=true;s.away=true;s.start=0;save(s);};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)leave();else if(away&&s.on)location.reload();});
 const box=document.createElement('div');box.style.cssText='position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:9999;background:#111;border:1px solid #d9a441;border-radius:10px;padding:12px 16px;color:#eee;font:14px/1.7 system-ui;max-width:92vw';document.body.append(box);
 const list=()=>s.r.map(r=>`<div>${STEPS.find(x=>x[0]===r.n)[1]}：${r.died?`<b style="color:#f0485a">${r.min} 分钟后白屏</b>`:`<b style="color:#1fb26f">${r.min} 分钟没事</b>`}</div>`).join('');
 const stop=()=>{s.on=false;s.start=0;save(s);location.reload();};
 const show=(top,btn)=>{box.innerHTML=`<div>${top}</div>${list()}<button type="button" class="action" style="margin-top:6px">${btn}</button>`;box.querySelector('button').onclick=stop;};
 const ctrl=s.r.find(r=>r.n==='all'),next=STEPS.find(x=>(!s.only||x[0]===s.only)&&!s.r.some(r=>r.n===x[0]));
 if(!next||ctrl&&!ctrl.died){window.dkTest='LT end '+s.r.map(r=>r.n+(r.died?' x':' ok')+r.min).join(' ');save(s);show(s.only?(s.r[0].died?'<b>还是白了，截图给 Claude</b>':'<b>通过：订单簿这次没白屏</b>'):ctrl&&!ctrl.died?'<b>测完了：加速也没能弄出白屏</b>':'<b>测完了，截图给 Claude</b>','关掉，回到正常');return;}
 // A step that is the cause should end the page about as fast as everything together did.
 const limit=s.only?25:ctrl?Math.max(12,Math.min(45,ctrl.min*2)):40,name=next[0],on=n=>name==='all'||name===n;s.n=name;window.dkTest='LT '+name;save(s);
 if(document.hidden)leave();
 show((again?'刚才切走过，这一项作废重测。<br>':'')+'正在准备：'+next[1],'停止测试');
 const nothing=()=>{};
 function freeze(){
  window.homeDirect=window.flowDirect=window.mlDirect=window.flowMessage=nothing;
  // Only the link itself and answers to history requests get through.
  setInterval(()=>{const w=SV.ws;if(!w||w.ltDone)return;const f=w.onmessage;if(!f)return;w.ltDone=true;w.onmessage=e=>{SV.last=Date.now();if(/^\{"k":"(r|h|snap)"/.test(e.data))f(e);};},200);
 }
 let frames=0,trade=8e15;const wave=(b,a)=>b*(1+a*(Math.random()-.5));
 function step(){
  if(away)return;const c=liveChart;if(!c||document.hidden){requestAnimationFrame(step);return;}frames++;const now=Date.now(),mid=c.ltMid||(c.ltMid=c.chart?.bars?.at(-1)?.c||47000);
  if(on('book')){const st=c.ltStep||(c.ltStep=mid>10000?50:1),n=bookRows,top=Math.round(mid/st)*st,side=d=>Array.from({length:n},(_,i)=>{const p=top+d*(i+(d>0?1:0))*st,q=wave(60,1.4);return [p,q,q*p];});
   c.direct=false;c.srvMiss=0;c.srvBook={rows:{k:'b',a:side(1),b:side(-1),st,sb:st,fa:n,fb:n},bestBid:top,bestAsk:top+st,at:now};paintDerivatives(c);}
  if(on('tape')){const add=Array.from({length:4},()=>({p:wave(mid,.0004),v:wave(.4,1.9),t:now,buy:Math.random()<.5,src:['Binance','OKX','Bybit','Bitget'][Math.random()*4|0]}));c.tape.unshift(...add);c.tape.length=Math.min(200,c.tape.length);paintTape(c,add);}
  for(const p of livePanels){const b=p.bars.at(-1);if(!b)continue;const m=p.ltMid||(p.ltMid=b.c);
   if(on('tip')&&p.tipDraw){b.c=wave(m,.0012);b.h=Math.max(b.h,b.c);b.l=Math.min(b.l,b.c);p.tipDraw();}
   if(on('full'))drawLive(p);}
  if(on('quote'))for(const a of assets)if(a.type==='perp'&&state[a.id]?.price>0){const m=a.ltMid||(a.ltMid=state[a.id].price),id=++trade;receivePerp(a.id,wave(m,.0006),undefined,now,'trade',id,id);}
  requestAnimationFrame(step);
 }
 async function go(){
  for(let i=0;i<40&&!homeLinked();i++)await new Promise(r=>setTimeout(r,250));
  await new Promise(r=>setTimeout(r,2500));
  if(!livePanels.length)openTileChart(assets.find(a=>a.binance==='BTCUSDT')?.id||assets.find(a=>a.type==='perp').id);await new Promise(r=>setTimeout(r,1500));
  if(livePanels.length<2)toggleDualChart();
  for(let i=0;i<60&&!(livePanels.length>1&&livePanels.every(p=>p.bars.length>50));i++)await new Promise(r=>setTimeout(r,500));
  freeze();await new Promise(r=>setTimeout(r,1000));if(away)return;s.start=s.last=Date.now();save(s);requestAnimationFrame(step);
  let f0=0;setInterval(()=>{
   if(away||document.hidden)return;s.last=Date.now();const m=min(s.last-s.start);save(s);
   show(`${s.only?'重测':`第 ${STEPS.indexOf(next)+1}/${STEPS.length} 项`}：<b>${next[1]}</b> · ${m} 分钟，最多 ${Math.round(limit)} 分钟${again?'（切走过，重测）':''} · 每秒 ${Math.round((frames-f0)/5)} 次`,'停止测试');f0=frames;
   if(m>=limit){s.done=true;s.bye=true;save(s);location.reload();}
  },5000);
 }
 addEventListener('pagehide',()=>{if(s.start&&s.on){s.bye=true;save(s);}});
 go();
})();
