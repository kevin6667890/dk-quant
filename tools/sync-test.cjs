// Kept accounts on several devices: the page's own script against the server's own sync.cjs, nobody's list may be lost.
const fs=require('fs'),path=require('path'),R=path.join(__dirname,'..'),DISK=path.join(fs.mkdtempSync(path.join(require('os').tmpdir(),'dksync')),'s.json');const H=fs.readFileSync(process.env.SRC||R+'/index.html','utf8');
const a=H.indexOf('/* V90: the same settings'),cl=H.slice(a,H.indexOf('</script>',a));const fa=H.indexOf(' {let l=null;const good='),fav=H.slice(fa,H.indexOf('\n // From the live list',fa));
let T=1e12;const RD=Date;const FD=class extends RD{static now(){return T}};
const srv=require(R+'/server/sync.cjs')({file:DISK,log(){},sendTo:(ws,m)=>ws.recv(m)});
const {webcrypto}=require('crypto');
function dev(name,disk={}){const d={name,disk,linked:false,tick:null,q:[]};d.ws={recv:m=>d.q.push(m)};const box={innerHTML:'',querySelector:()=>({value:d.code,focus(){}})};
 const win={};const e={window:win,safeStorage:{get:k=>disk[k]??null,set:(k,v)=>{disk[k]=v}},$:id=>id==='sync-box'?box:{classList:{contains:()=>false},value:'x',options:[]},homeLinked:()=>d.linked,SV:{ws:{send:m=>d.out.push(m)}},assets:[],MARK_LIST:[],changeSymbols(){},alertSettings:{move:1},config:{},saveConfig(){},mlWindow:60,mlSetWindow(){},bookOff:'a',BOOK_OFFS:[],setBookOff(){},MARKS:{on:{}},MARK_KEY:'m',livePanels:[],coinIv:{},map:{},chartIntervals:{},phoneMQ:{matches:true},document:{hidden:false},setInterval:f=>{d.tick=f},crypto:webcrypto,btoa,esc:x=>x,Date:FD,markAsk(){},populateSettings(){},confirm:()=>true,console};
 d.out=[];const code='const '+['x_'].map(x=>x+'=0').join()+';'+fav+';const dkFav=window.dkFav;'+cl;new Function(...Object.keys(e),code)(...Object.values(e));d.win=win;d.box=box;d.fav=()=>win.dkFav.get();
 d.link=()=>{d.linked=true;win.dkSyncLink();};d.drop=()=>{d.linked=false;srv.closed(d.ws);d.q.length=0;d.out.length=0;};d.click=(s,code)=>{d.code=code;box.onclick({target:{closest:()=>({dataset:{s}})}});};return d;}
const all=[];const pump=()=>{let n=0;for(let more=true;more&&n++<200;){more=false;for(const d of all)if(d.linked){while(d.out.length){more=true;srv.message(d.ws,JSON.parse(d.out.shift()));}}for(const d of all)if(d.linked)while(d.q.length){more=true;d.win.dkSync(JSON.parse(d.q.shift()));}}};
const run=(s)=>{for(let i=0;i<s;i++){T+=1000;for(const d of all)d.tick();pump();}};
const U=i=>'0x'+String(i).padStart(40,'0'),sh=l=>l&&l.map(x=>+x.slice(-3)).join();
let bad=0;const same=(n,l,...ds)=>{const w=l.slice().sort((a,b)=>a-b).join(),g=ds.map(d=>(d.fav()||[]).map(x=>+x.slice(-3)).sort((a,b)=>a-b).join()),ok=g.every(x=>x===w);if(!ok)bad++;console.log((ok?'PASS ':'FAIL ')+n,ok?'':JSON.stringify([w,g]));};
const code=d=>{d.click('code');pump();const m=d.box.innerHTML.match(/(\d{3}) (\d{3})</);return m[1]+m[2];};
const A=dev('iPad'),B=dev('phone');all.push(A,B);A.link();A.click('start');run(12);const c=code(A);B.link();B.click('type');B.click('join',c);run(12);
for(let i=1;i<=5;i++)A.win.dkFav.flip(U(i));run(10);same('five kept on one are on both',[1,2,3,4,5],A,B);
B.drop();for(let i=6;i<=9;i++)A.win.dkFav.flip(U(i));run(10);B.win.dkFav.flip(U(50));B.link();run(15);same('one was away, both kept some meanwhile',[1,2,3,4,5,6,7,8,9,50],A,B);
A.win.dkFav.flip(U(60));B.win.dkFav.flip(U(70));run(15);same('both in the same second',[1,2,3,4,5,6,7,8,9,50,60,70],A,B);
B.drop();B.win.dkFav.flip(U(1));A.win.dkFav.flip(U(70));run(5);B.link();run(15);same('taken off on both sides, one of them away',[2,3,4,5,6,7,8,9,50,60],A,B);
const d=JSON.parse(B.disk.dk_sync);delete d.known.fav;const C=dev('first start of this version',{dk_sync:JSON.stringify(d)});all[1]=C;B.drop();C.win.dkFav.flip(U(99));C.link();run(15);same('kept one before the first contact',[2,3,4,5,6,7,8,9,50,60,99],A,C);
const D=dev('PC');all.push(D);D.win.dkFav.flip(U(200));D.win.dkFav.flip(U(201));const c2=code(A);D.link();D.click('type');D.click('join',c2);run(15);same('a third one joins with its own',[2,3,4,5,6,7,8,9,50,60,99,200,201],A,C,D);
for(let i=300;i<330;i++)C.win.dkFav.flip(U(i));run(20);{const n=A.fav().length,ok=n===30&&sh(A.fav())===sh(D.fav());if(!ok)bad++;console.log((ok?'PASS':'FAIL')+' never more than 30, the same everywhere',ok?'':sh(A.fav())+' | '+sh(D.fav()));}
{const n=srv.status().saved;run(60);const k=srv.status().saved-n;if(k)bad++;console.log((k?'FAIL':'PASS')+' quiet afterwards',k||'');}
console.log('bad',bad);process.exit(bad?1:0);
