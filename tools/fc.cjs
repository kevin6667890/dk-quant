// usage: node fc.cjs URL SYMBOL SECONDS
const W=require('ws');const [,,url,sym,sec]=process.argv;const w=new W(url,{origin:'https://kevin6667890.github.io'});let nb=0,nt=0,bytes=0,firstB=0,last,t0=Date.now(),src={},lag=[],bad=0,gaps=[],pb=0,steps=new Set();
w.on('open',()=>{w.send(JSON.stringify({op:'flow',s:null}));w.send(JSON.stringify({op:'flow',s:sym}))});
w.on('message',m=>{const q=JSON.parse(m),n=Date.now();if('fbt'.includes(q.k)&&q.k.length===1)bytes+=m.length;if(q.k==='f')console.log('first tape',q.x.length,'after',n-t0,'ms');
if(q.k==='b'){if(!firstB){firstB=n;console.log('first book after',n-t0,'ms',q.v)}nb++;if(pb)gaps.push(n-pb);pb=n;last=q;if(!(q.ba>q.bb*.999)||q.b.length!==5||q.a.length!==5||q.b[0][0]>q.bb+1e-9||q.a[0][0]<q.ba-1e-9)bad++}
if(q.k==='t'){nt+=q.x.length;for(const x of q.x){src[x[0]]=(src[x[0]]||0)+1;lag.push(n-x[3])}}});
setTimeout(()=>{lag.sort((a,b)=>a-b);gaps.sort((a,b)=>a-b);console.log(sym,'books',nb,'bad',bad,'gap med/max',gaps[gaps.length>>1],gaps.at(-1),'trades',nt,src,'lag med/p95',lag[lag.length>>1],lag[Math.floor(lag.length*.95)],'KB/s',(bytes/1024/sec).toFixed(1));console.log(JSON.stringify(last));process.exit()},sec*1000)
