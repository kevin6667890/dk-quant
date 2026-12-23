// push.cjs on its own: a reached price level survives failed deliveries, a full list never pushes a working phone out.
const fs=require('fs'),os=require('os'),path=require('path'),c=require('crypto');const f=path.join(fs.mkdtempSync(os.tmpdir()+'/p-'),'push.json');
let now=Date.now();Date.now=()=>now;let down=true,got=[];global.fetch=async u=>{if(down)throw Error('net');got.push(u);return{ok:true}};
const ticks=[];const si=global.setInterval;global.setInterval=(fn,ms)=>{ticks.push([fn,ms]);return 0};
const make=()=>require(path.join(__dirname,'../server/push.cjs'))({log(){},file:f,sendTo:(w,t)=>w.out=JSON.parse(t)});
const wait=()=>new Promise(r=>setTimeout(r,30)),ok=(n,v,x='')=>console.log(v?'PASS':'FAIL',n,x);
const e=c.createECDH('prime256v1');e.generateKeys();const reg=(i,set={})=>({a:'set',ep:'https://web.push.apple.com/'+i,p:e.getPublicKey().toString('base64url'),au:c.randomBytes(16).toString('base64url'),set});
(async()=>{
 let P=make();const w={};await P.message(w,reg('me',{own:1,syms:['BTCUSDT','PEPEUSDT'],levels:[{s:'BTCUSDT',p:50000,up:true},{s:'BTCUSDT',p:40000,up:false}]}));
 ok('own list kept',w.out.set.own===1&&w.out.set.syms.join()==='BTCUSDT,PEPEUSDT');
 P.trade('BTCUSDT',50001);await wait();const lv=()=>JSON.parse(fs.readFileSync(f)).subs.find(x=>x.ep.endsWith('/me')).set.levels;
 ok('failed: still on file',lv().length===2&&!!lv().find(l=>l.p===50000).hit);
 await P.message(w,reg('me',{levels:[{s:'BTCUSDT',p:40000,up:false}]}));ok('hidden from the phone, survives its next save',w.out.set.levels.length===1&&lv().length===2);
 ticks.length=0;P=make();down=false;now+=30000;for(const [fn,ms] of ticks)if(ms===10000)fn();await wait();ok('delivered after a restart, once',got.length===1&&lv().length===1&&lv()[0].p===40000);
 for(const [fn,ms] of ticks)if(ms===10000)fn();P.trade('BTCUSDT',50002);await wait();ok('not repeated',got.length===1);
 for(let i=0;i<30;i++){const x={};await P.message(x,reg('x'+i));}
 let S=JSON.parse(fs.readFileSync(f)).subs;ok('full, the phone stays',S.length===20&&S.some(x=>x.ep.endsWith('/me')));
 now+=2*86400000;const n={};await P.message(n,reg('new'));S=JSON.parse(fs.readFileSync(f)).subs;ok('dead ones make room after a day',S.length===2&&n.out.on===true);process.exit();
})();
