// World Conquest: multiplayer version (Supabase + Google sign-in)
{
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('en-US');
const PAL=['#a8322b','#2e5c9a','#3d7d3a','#c8962a','#6e3b8f','#c0612a','#2b7f7c','#8a2c52','#5c7a28','#9b4a2c','#3c4c99','#a07a28'];
const hash=s=>{let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const ROUND_MS=36e5; // one conquest every hour; the server's closes_at is the source of truth
const nextRound=now=>Math.ceil((now+1)/ROUND_MS)*ROUND_MS;
// "Map of the day" share image (1200x675, X/Twitter size)
function makeCard(o){
 const W=1200,H=675,cv=document.createElement('canvas');cv.width=W*2;cv.height=H*2;
 const x=cv.getContext('2d');x.scale(2,2);
 const F='-apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,system-ui,sans-serif',FS='"IM Fell English",Georgia,"Times New Roman",serif';
 {const g=x.createRadialGradient(W/2,H/2,H*.2,W/2,H/2,W*.75);g.addColorStop(0,'#f4e9cf');g.addColorStop(1,'#dcc697');x.fillStyle=g;x.fillRect(0,0,W,H)}
 x.fillStyle='#3b2a1a';x.font=`400 58px ${FS}`;x.fillText('World Conquest',48,92);
 x.fillStyle='#6b5538';x.font=`italic 400 24px ${FS}`;x.fillText(o.sub,50,128);
 x.textAlign='right';x.fillStyle='#3b2a1a';x.font=`400 50px ${FS}`;x.fillText(String(o.left),W-48,86);
 x.fillStyle='#6b5538';x.font=`italic 400 19px ${FS}`;x.fillText('empires left',W-48,114);x.textAlign='left';
 const proj=d3.geoNaturalEarth1().fitExtent([[40,148],[W-40,H-(o.url?118:92)]],{type:'Sphere'});const p=d3.geoPath(proj,x);
 x.beginPath();p({type:'Sphere'});x.fillStyle='#1d3d52';x.fill();x.beginPath();p(d3.geoGraticule10());x.strokeStyle='rgba(169,207,219,.14)';x.lineWidth=.5;x.stroke();
 for(const f of o.feats){x.beginPath();p(f);x.fillStyle=o.fill(f);x.fill();x.strokeStyle='rgba(18,12,7,.5)';x.lineWidth=.4;x.stroke()}
 x.beginPath();p(o.mesh);x.strokeStyle='rgba(18,12,7,.92)';x.lineWidth=1.4;x.lineJoin='round';x.stroke();
 for(const f of o.dots){const [a,b]=proj(d3.geoCentroid(f));x.beginPath();x.arc(a,b,2.4,0,7);x.fillStyle=o.fill(f);x.fill();x.strokeStyle='#120c07';x.lineWidth=.6;x.stroke()}
 if(o.hi){x.beginPath();p(o.hi);x.strokeStyle='#ffcf5a';x.lineWidth=2.6;x.stroke()}
 x.textAlign='center';x.font=`400 15px ${FS}`;
 for(const l of o.labels){const [a,b]=proj(l.c),t=l.e.toUpperCase();x.strokeStyle='rgba(26,18,11,.9)';x.lineWidth=3.5;x.strokeText(t,a,b);x.fillStyle='#f4e7c5';x.fillText(t,a,b)}
 x.textAlign='left';x.font=`400 23px ${FS}`;x.fillStyle='#3b2a1a';
 const mw=W-96,ws=o.line.split(' '),ls=[''];
 for(const w of ws){const t=(ls[ls.length-1]+' '+w).trim();if(x.measureText(t).width>mw&&ls[ls.length-1]){if(ls.length===2){ls[1]+='…';break}ls.push(w)}else ls[ls.length-1]=t}
 ls.forEach((l,i)=>x.fillText(l,48,H-(o.url?62:40)+(i-(ls.length-1))*28));
 if(o.url){x.fillStyle='#8a3b12';x.font=`600 18px ${F}`;x.fillText(o.url,48,H-28)}
 return cv;
}


const C=window.DF_CONFIG||{};
const sb=C.url&&C.key&&window.supabase?window.supabase.createClient(C.url,C.key):null;

let topo,geoms,feats=[],byN={},adj={},area={},play=[],path,svg,gMap,dots,kNow=1;
let own={},col={},G={day:1,winner:null},LOG=[],ST={voters:0,need:1},MY=null,MYR=null,USER=null;
const pre=()=>!!(G.starts_at&&Date.now()<Date.parse(G.starts_at));
let PROF=null,MYP=null,CIT={},SOWN=null,VIEW=null,hTimer=null;
const BADGES=[[15,'Prophet'],[7,'Oracle'],[3,'Strategist'],[1,'Seer']];
const badge=c=>(BADGES.find(b=>c>=b[0])||[])[1];
const nextBadge=c=>[...BADGES].reverse().find(b=>c<b[0]);
let tab='vote',pickA=null,pickT=null,busy=false,loaded=false;

const owner=n=>own[n]||n;
const terrs=e=>play.filter(n=>owner(n)===e);
const empires=()=>{const m={};for(const n of play){const o=owner(n);(m[o]=m[o]||[]).push(n)}return m};
const nbE=e=>{const s=new Set();for(const n of terrs(e))for(const m of adj[n]||[]){const o=owner(m);if(o!==e)s.add(o)}return [...s].sort((a,b)=>a.localeCompare(b,'en'))};
const eArea=ts=>ts.reduce((s,n)=>s+area[n],0);
const colOf=e=>PAL[col[e]??hash(e)%PAL.length];

// Colors are computed by replaying the chronicle, so everyone sees the same colors.
function colorAll(){
 const em=Object.keys(empires()).sort((a,b)=>nbE(b).length-nbE(a).length||a.localeCompare(b,'en'));
 for(const e of em){const used=new Set(nbE(e).map(x=>col[x]).filter(x=>x!=null));let c=hash(e)%PAL.length;for(let k=0;k<PAL.length&&used.has(c);k++)c=(c+1)%PAL.length;col[e]=c}
}
function fixColors(e){
 for(const o of nbE(e)){if(col[o]!==col[e])continue;const used=new Set(nbE(o).map(x=>col[x]));let c=col[o];for(let k=0;k<PAL.length&&used.has(c);k++)c=(c+1)%PAL.length;col[o]=c}
}
function replayColors(serverOwn,upto=Infinity){
 if(serverOwn)SOWN=serverOwn;
 own={};col={};colorAll();
 for(const g of [...LOG].sort((a,b)=>a.day-b.day)){
  if(g.day>upto)break;
  if(g.a){for(const n of play)if(owner(n)===g.t)own[n]=g.a;delete col[g.t];fixColors(g.a)}
  if(g.r){own[g.r]=g.r;const used=new Set(nbE(g.r).map(x=>col[x]));let c=hash(g.r)%PAL.length;for(let k=0;k<PAL.length&&used.has(c);k++)c=(c+1)%PAL.length;col[g.r]=c}
 }
 if(serverOwn)own=serverOwn;
}

let tt;function toast(t,ms=2600){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),ms)}

// --- server ---
// Heavy queries (owners, chronicle) run only on first load and when the day changes.
// Every visitor polls one cached row (pulse). The map and chronicle come from data/state.json on
// GitHub Pages, written after each close; the database is only asked when that file is not updated yet.
async function refresh(){
 if(!sb||document.hidden&&loaded)return;
 const prevDay=G.day;
 const g=await sb.from('pulse').select('day,winner,starts_at,closes_at,voters,need').eq('id',1).single();
 if(g.error){toast('Could not reach the server: '+g.error.message,4000);return}
 G=g.data;ST={voters:G.voters,need:G.need};
 const changed=loaded&&G.day!==prevDay;
 if(!loaded||changed){
  let st=null;try{const r=await fetch('data/state.json?d='+G.day,{cache:'no-cache'});if(r.ok)st=await r.json()}catch(e){}
  if(st&&st.day===G.day){LOG=st.log;CIT=st.citizens||{};VIEW=null;replayColors(st.owners)}
  else{
   const [o,l]=await Promise.all([sb.from('owners').select('t,emp'),sb.from('log').select('*').order('day')]);
   if(o.error||l.error){toast('Could not reach the server: '+(o.error||l.error).message,4000);return}
   LOG=l.data;const so={};for(const r of o.data)so[r.t]=r.emp;VIEW=null;replayColors(so);
   await loadCit();
  }
  await loadMine();
  if(changed)pickA=pickT=null;
 }
 const last=LOG[LOG.length-1];
 paint(changed&&last&&last.a?terrs(last.a):null);render();
 if(changed&&last)toast(`Round ${last.day}: `+eventText(last),4500);
 loaded=true;
}
async function loadMine(){
 MY=null;MYR=null;MYP=null;PROF=null;if(!sb||!USER)return;
 const [r,q,ms,pr]=await Promise.all([sb.from('votes').select('a,t').eq('day',G.day).maybeSingle(),sb.from('rebels').select('t').eq('day',G.day).maybeSingle(),sb.rpc('my_stats'),sb.from('predictions').select('emp').eq('day',G.day).maybeSingle()]);
 if(!ms.error&&ms.data)PROF=ms.data[0]||null;
 if(!pr.error&&pr.data)MYP=pr.data.emp;
 if(!r.error&&r.data)MY=r.data;
 if(!q.error&&q.data)MYR=q.data.t;
}
async function vote(a,t){
 if(!sb){toast('Server is not configured');return}
 if(!USER){login();return}
 if(busy)return;busy=true;
 const r=await sb.rpc('cast_vote',{p_a:a,p_t:t});busy=false;
 if(r.error){toast(r.error.message,3500);return}
 if(!MY&&PROF){PROF.rounds_today=(PROF.rounds_today||0)+1;PROF.voted_today=true}
 MY={a,t};pickA=a;pickT=t;

 paint();render();toast('Vote saved');
}
async function rebel(t){
 if(!sb){toast('Server is not configured');return}
 if(!USER){login();return}
 if(busy)return;busy=true;
 const r=t?await sb.rpc('cast_rebel',{p_t:t}):await sb.rpc('cancel_rebel');busy=false;
 if(r.error){toast(r.error.message,3500);return}
 MYR=t||null;

 render();toast(t?'Rebellion vote saved':'Rebellion vote withdrawn');
}
const eventText=g=>(g.a?`${g.a} swallowed ${g.t}.`:'A round of peace, no invasion.')+(g.r?` ${g.r} rebelled against ${g.rfrom} and won its independence.`:'');
async function loadCit(){if(!sb)return;const c=await sb.rpc('citizens');if(!c.error){CIT={};for(const r of c.data)CIT[r.emp]=Number(r.n)}}
async function setHome(t){
 if(!t||!sb)return;if(!USER){login();return}
 if(!confirm(`Make ${t} your homeland? You cannot change it later.`))return;
 const r=await sb.rpc('set_homeland',{p_t:t});if(r.error){toast(r.error.message,3500);return}
 await Promise.all([loadMine(),loadCit()]);render();toast('Welcome, citizen of '+t);
}
async function predictE(e){
 if(!e||!sb)return;if(!USER){login();return}
 const r=await sb.rpc('predict',{p_emp:e});if(r.error){toast(r.error.message,3500);return}
 MYP=e;render();toast('Prediction locked in');
}
function viewDay(d){
 VIEW=d;if(d==null)replayColors(SOWN);else replayColors(null,d);
 pickA=pickT=null;paint();
 const l=$('#hLbl');if(l)l.textContent=d==null?'Now':d===0?'Before round 1':'After round '+d;
 const b=$('#hLive');if(b)b.hidden=d==null;
}
function stopPlay(){if(hTimer){clearInterval(hTimer);hTimer=null;const b=$('#hPlay');if(b)b.textContent='Play'}}
function login(){sb&&sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}})}

function renderAuth(){
 const A=$('#auth');
 if(!sb){A.innerHTML='';return}
 if(USER){
  const m=USER.user_metadata||{};
  A.innerHTML=`${m.avatar_url?`<img src="${esc(m.avatar_url)}" alt="" referrerpolicy="no-referrer">`:''}<span>${esc(m.full_name||m.name||USER.email||'')}</span><button class="btn sm" id="logout">Sign out</button>`;
 }else A.innerHTML='<button class="btn sm red" id="login">Sign in with Google</button>';
}

// --- globe ---
// Orthographic globe. At rest it is SVG (hover, tap). While it moves (drag, spin, fly) the same
// full-detail map is painted on a canvas, which phones draw much faster, and the SVG waits hidden.
let proj,cpath,cv,ctx,R0=240,Wv=960,Hv=500,DPR=1,rot=[-55,-28,0],moving=false,rafQ=false,spin=null,flyT=null,zoomB,lastT=null;
const GX={emb:null,all:null,ovA:null,ovT:null,L:[]},GRAT=d3.geoGraticule10();
const GRAIN="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='256' height='256'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.75' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E";let grainPat=null;{const im=new Image();im.onload=()=>{grainPat=im};im.src=GRAIN}
const front=c=>d3.geoDistance(c,[-rot[0],-rot[1]])<Math.PI/2-.02;
// Drop degenerate rings (repeated points, spikes, zero area). They make d3's globe clipping
// paint the whole sphere at some angles.
function cleanGeom(g){
 if(!g||(g.type!=='Polygon'&&g.type!=='MultiPolygon'))return g;
 const same=(a,b)=>Math.abs(a[0]-b[0])<1e-9&&Math.abs(a[1]-b[1])<1e-9;
 const ring=r=>{let p=r.slice(0,-1).filter((q,i,a)=>!same(q,a[(i+a.length-1)%a.length]));
  for(let ch=true;ch&&p.length>2;){ch=false;for(let i=0;i<p.length;i++){if(same(p[(i+p.length-1)%p.length],p[(i+1)%p.length])){p.splice(i,1);p=p.filter((q,j,b)=>!same(q,b[(j+b.length-1)%b.length]));ch=true;break}}}
  if(p.length<3)return null;let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1]}
  return Math.abs(s/2)<1e-6?null:[...p,p[0]]};
 const P=(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(pl=>{const o=ring(pl[0]);return o?[o,...pl.slice(1).map(ring).filter(Boolean)]:null}).filter(p=>p&&d3.geoArea({type:'Polygon',coordinates:p})<2*Math.PI);
 return P.length?{type:'MultiPolygon',coordinates:P}:g;
}
function globeInit(){
 feats.forEach(f=>{f.geometry=cleanGeom(f.geometry);f.c=d3.geoCentroid(f);f.lo=f});
 // A light copy of the borders for drawing while moving, checked offline at thousands of angles.
 fetch('world1453-lo.json').then(r=>r.ok?r.json():null).then(L=>{if(!L||L.length!==feats.length)return;
  feats.forEach((f,i)=>{f.lo=L[i].length?{type:'Feature',geometry:{type:'MultiPolygon',coordinates:L[i]}}:null})}).catch(()=>{});
 proj=d3.geoOrthographic().rotate(rot).clipAngle(90).precision(.7);
 path=d3.geoPath(proj);
 cv=document.createElement('canvas');cv.className='gcv';cv.setAttribute('aria-hidden','true');$('#map').after(cv);ctx=cv.getContext('2d');
 const size=()=>{const r=$('#mapwrap').getBoundingClientRect();Wv=Math.max(200,r.width);Hv=Math.max(200,r.height);DPR=Math.min(2,window.devicePixelRatio||1);
  svg.attr('viewBox',`0 0 ${Wv} ${Hv}`);cv.width=Math.round(Wv*DPR);cv.height=Math.round(Hv*DPR);
  R0=Math.min(Wv,Hv)/2-16;proj.translate([Wv/2,Hv/2]).scale(R0*kNow);cpath=d3.geoPath(proj,ctx);draw()};
 new ResizeObserver(size).observe($('#mapwrap'));size();
}
function drawCanvas(){
 const c=ctx,S={type:'Sphere'},[cx,cy]=proj.translate(),R=proj.scale();
 c.setTransform(DPR,0,0,DPR,0,0);c.clearRect(0,0,Wv,Hv);
 c.beginPath();cpath(S);c.strokeStyle='rgba(127,176,196,.18)';c.lineWidth=7;c.stroke();
 {const sg=c.createRadialGradient(cx-.16*R,cy-.24*R,0,cx-.16*R,cy-.24*R,1.36*R);sg.addColorStop(0,'#2f5d6e');sg.addColorStop(1,'#10263a');c.fillStyle=sg;c.fill()}
 c.beginPath();cpath(GRAT);c.strokeStyle='rgba(169,207,219,.12)';c.lineWidth=.5;c.stroke();
 const picking=$('#map').classList.contains('picking');
 c.lineJoin='round';c.strokeStyle='rgba(18,12,7,.75)';c.lineWidth=.9;
 gMap.selectAll('.t').each(function(f){if(!f.lo)return;c.beginPath();cpath(f.lo);c.globalAlpha=picking&&!this.classList.contains('cand')?.42:1;{const fl=this.getAttribute('fill');c.fillStyle=!fl||fl.startsWith('var(')?'#3d372d':fl}c.fill();c.stroke()});
 c.globalAlpha=1;
 if(GX.ovT){c.beginPath();cpath(GX.ovT);c.setLineDash([4,3]);c.strokeStyle='#f4e7c5';c.lineWidth=2;c.stroke();c.setLineDash([])}
 if(GX.ovA){c.beginPath();cpath(GX.ovA);c.strokeStyle='#ffcf5a';c.lineWidth=2.6;c.stroke()}
 if(grainPat){c.save();c.beginPath();cpath(S);c.globalAlpha=.28;c.globalCompositeOperation='multiply';c.fillStyle=c.createPattern(grainPat,'repeat');c.fill();c.restore()}
 const g=c.createRadialGradient(cx-.24*R,cy-.36*R,0,cx-.24*R,cy-.36*R,1.4*R*1.05);
 g.addColorStop(0,'rgba(255,240,210,.16)');g.addColorStop(.55,'rgba(255,240,210,0)');g.addColorStop(1,'rgba(0,0,0,.5)');
 c.beginPath();cpath(S);c.fillStyle=g;c.fill();
 c.font="600 11px 'IM Fell English',Georgia,serif";c.textAlign='center';c.lineWidth=3;c.strokeStyle='rgba(26,18,11,.9)';c.fillStyle='#f4e7c5';if('letterSpacing' in c)c.letterSpacing='1px';
 for(const l of GX.L)if(front(l.c)){const [x,y]=proj(l.c),t=l.e.toUpperCase();c.strokeText(t,x,y);c.fillText(t,x,y)}if('letterSpacing' in c)c.letterSpacing='0px';
}
function draw(){
 rafQ=false;
 if(moving){gMap.attr('visibility','hidden');cv.style.visibility='visible';drawCanvas();return}
 cv.style.visibility='hidden';gMap.attr('visibility',null);
 const d=g=>g?path(g):null;
 gMap.selectAll('.sphere,.shade,.halo,.grain').attr('d',path({type:'Sphere'}));
 gMap.select('.grat').attr('d',path(GRAT));
 gMap.selectAll('.t').attr('d',f=>path(f));
 gMap.selectAll('.emb,.emb2').attr('d',d(GX.emb));
 gMap.select('.ov-a').attr('d',d(GX.ovA));
 gMap.select('.ov-t').attr('d',d(GX.ovT));
 dots.attr('display',f=>front(f.c)?null:'none').attr('cx',f=>proj(f.c)[0]).attr('cy',f=>proj(f.c)[1]);
 gMap.selectAll('.lbl').attr('display',x=>front(x.c)?null:'none').attr('x',x=>proj(x.c)[0]).attr('y',x=>proj(x.c)[1]);
}
const redraw=()=>{if(!rafQ){rafQ=true;requestAnimationFrame(draw)}};
// Called from paint(): borders between empires, picked overlays and labels.
function globeGeo(a,t,L){
 GX.emb=topojson.mesh(topo,geoms,(x,y)=>x!==y&&owner(x.properties.n)!==owner(y.properties.n));
 const ov=e=>e?topojson.merge(topo,terrs(e).map(n=>byN[n].g)):null;
 GX.ovA=ov(a);GX.ovT=ov(t);GX.L=L;
 gMap.select('.lbls').selectAll('text').data(L,x=>x.e).join('text').attr('class','lbl').text(x=>x.e.toUpperCase());
 draw();
}
function stopSpin(){if(spin){spin.stop();spin=null;moving=false;redraw()}}
function startSpin(){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let t0=null,r0=rot[0];
 spin=d3.timer(e=>{if(document.hidden)return;if(t0==null)t0=e;rot[0]=r0+(e-t0)*.005;proj.rotate(rot);moving=true;draw()});
}
// Turn the globe so that these countries face the viewer.
function flyTo(names){
 if(!names||!names.length)return;stopSpin();
 const c=d3.geoCentroid({type:'FeatureCollection',features:names.map(n=>byN[n])});
 const from=rot.slice(),to=[-c[0],Math.max(-60,Math.min(60,-c[1])),0];
 let dl=to[0]-from[0];dl-=360*Math.round(dl/360);to[0]=from[0]+dl;
 if(Math.abs(dl)<8&&Math.abs(to[1]-from[1])<8)return;
 const ip=d3.interpolate(from,to);if(flyT)flyT.stop();
 flyT=d3.timer(e=>{const k=Math.min(1,e/900),q=d3.easeCubicInOut(k);rot=ip(q);proj.rotate(rot);moving=k<1;draw();if(k>=1){flyT.stop();flyT=null}});
}
function globeBuild(on){
 const defs=svg.append('defs');
 const gs=defs.append('radialGradient').attr('id','gSea').attr('cx','42%').attr('cy','38%').attr('r','68%');
 gs.append('stop').attr('offset','0%').attr('stop-color','#2f5d6e');gs.append('stop').attr('offset','100%').attr('stop-color','#10263a');
 defs.append('pattern').attr('id','gGrain').attr('patternUnits','userSpaceOnUse').attr('width',256).attr('height',256).append('image').attr('href',GRAIN).attr('width',256).attr('height',256);
 const g1=defs.append('radialGradient').attr('id','gShade').attr('cx','38%').attr('cy','32%').attr('r','70%');
 g1.append('stop').attr('offset','0%').attr('stop-color','#fff0d2').attr('stop-opacity',.16);
 g1.append('stop').attr('offset','55%').attr('stop-color','#fff').attr('stop-opacity',0);
 g1.append('stop').attr('offset','100%').attr('stop-color','#000').attr('stop-opacity',.5);
 gMap=svg.append('g');
 gMap.append('path').attr('class','halo');
 gMap.append('path').attr('class','sphere');
 gMap.append('path').attr('class','grat');
 on(gMap.selectAll('.t').data(feats).join('path').attr('class',f=>'t'+(f.properties.s==='s'?'':' off')));
 gMap.append('path').attr('class','emb');gMap.append('path').attr('class','emb2');
 const small=feats.filter(f=>f.properties.s==='s'&&d3.geoArea(f)<2e-5);
 dots=gMap.selectAll('.dot').data(small).join('circle').attr('class','dot').attr('r',2.8);
 on(dots);
 gMap.append('path').attr('class','ov-t');gMap.append('path').attr('class','ov-a');
 gMap.append('path').attr('class','grain').attr('fill','url(#gGrain)');
 gMap.append('path').attr('class','shade').attr('fill','url(#gShade)');
 gMap.append('g').attr('class','lbls');
 globeInit();
 zoomB=d3.zoom().scaleExtent([.8,14]).clickDistance(6)
  .on('start',e=>{if(e.sourceEvent){stopSpin();if(flyT){flyT.stop();flyT=null}}lastT=e.transform})
  .on('zoom',e=>{const t=e.transform;
   if(e.sourceEvent&&e.sourceEvent.type!=='wheel'&&lastT){const s=57.3/(R0*t.k);rot[0]+=(t.x-lastT.x)*s;rot[1]=Math.max(-80,Math.min(80,rot[1]-(t.y-lastT.y)*s))}
   lastT=t;kNow=t.k;proj.rotate(rot).scale(R0*t.k);moving=true;redraw()})
  .on('end',()=>{moving=false;redraw()});
 svg.call(zoomB).on('dblclick.zoom',null);
 // Taps are resolved here, not on each border path: while the globe moves the borders are drawn on a canvas,
 // so a tap that lands mid-spin or with a little finger jitter still picks the country under it.
 svg.on('click.pick',e=>{
  const el=e.target,d=el&&el.__data__;let f=d&&d.properties&&(el.classList.contains('t')||el.classList.contains('dot'))?d:null;
  if(!f){const ll=proj.invert(d3.pointer(e,svg.node()));
   if(ll&&d3.geoDistance(ll,[-rot[0],-rot[1]])<Math.PI/2)f=feats.find(g=>g.properties.s==='s'&&d3.geoContains(g,ll))||null}
  if(f&&f.properties.s==='s')clickTerr(f.properties.n);else stopSpin()});
 $('#zin').onclick=()=>svg.transition().duration(350).call(zoomB.scaleBy,1.6);
 $('#zout').onclick=()=>svg.transition().duration(350).call(zoomB.scaleBy,1/1.6);
 startSpin();
}

// --- map ---
function paint(flash){
 const cands=pickA?new Set([pickA,...nbE(pickA)]):null;
 $('#map').classList.toggle('picking',!!pickA);
 const fill=f=>f.properties.s==='s'?colOf(owner(f.properties.n)):'var(--gray)';
 const sel=gMap.selectAll('.t,.dot').classed('cand',f=>cands&&f.properties.s==='s'&&cands.has(owner(f.properties.n)));
 if(flash){const fs=new Set(flash);sel.filter(f=>fs.has(f.properties.n)).attr('fill','#fff').transition().duration(1200).attr('fill',fill);sel.filter(f=>!fs.has(f.properties.n)).attr('fill',fill)}
 else sel.attr('fill',fill);
 const em=empires();
 const L=Object.entries(em).filter(([,t])=>t.length>=3).map(([e,t])=>({e,c:byN[t.reduce((a,b)=>area[a]>area[b]?a:b)].c}));
 globeGeo(pickA,pickT,L);
 if(flash&&flash.length)flyTo(flash);
 const ks=Object.keys(em),top=ks.reduce((a,b)=>em[a].length>=em[b].length?a:b);
 $('#kDay').textContent=G.day;$('#kLeft').textContent=ks.length;
 $('#kTop').textContent=em[top].length>1?`${top} · ${em[top].length}`:'–';
 $('#hint').textContent=pre()&&VIEW==null&&!pickA?'The war has not begun yet. Tap a country to try it.':VIEW!=null?(VIEW===0?'The world before the first conquest':`The world after round ${VIEW}`):pickA?(pickT?`${pickA} → ${pickT}`:`${pickA} selected. Now pick a highlighted neighbor.`):'Tap a country to choose the attacker.';
}
let RUL={};fetch('rulers1453.json').then(r=>r.json()).then(j=>{RUL=j}).catch(()=>{});
function showRuler(n){const el=document.getElementById('ruler');if(!el)return;const x=n&&RUL[n];if(!x){el.hidden=true;return}
 el.textContent='';const b=document.createElement('b');b.textContent=n+' · 1453';const s=document.createElement('span');s.textContent=x[0];el.append(b,s);
 if(x[1]){const m=document.createElement('small');m.textContent=x[1];el.append(m)}el.hidden=false}
function clickTerr(n){
 stopSpin();showRuler(n);
 if(G.winner||VIEW!=null)return;
 const e=owner(n);
 if(pickA&&e!==pickA&&nbE(pickA).includes(e))pickT=e;
 else if(pickA===e)pickA=pickT=null;
 else{pickA=e;pickT=null}
 tab='vote';paint();render();
}

// --- panel ---
function clock(){
 const now=Date.now(),d=new Date(now);
 let t=Date.parse(G.closes_at);if(!(t>now))t=nextRound(now);
 const m=Math.max(0,Math.floor((t-now)/6e4));
 const loc=new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
 return `Voting closes at ${loc} · <b>${Math.floor(m/60)}h ${m%60}m</b> left`;
}
function render(){renderPane();navState()}
function renderPane(){
 renderAuth();
 document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===tab));
 const P=$('#pane'),em=empires(),ks=Object.keys(em);
 if(tab==='rules'){P.innerHTML=$('#rules').innerHTML;return}
 if(tab==='home'){P.innerHTML=homeHTML();return}
 if(tab==='support'){const u=(window.DF_CONFIG||{}).donate||'',ok=/^https:\/\//.test(u);
  P.innerHTML=`<h2>Support the creator</h2><div class="sup"><b>Keep the war going</b><p>World Conquest is free, has no ads and is made by one person. Donations pay for the server and the domain, and keep new features coming.</p></div>
  ${ok?`<a class="share" href="${esc(u)}" target="_blank" rel="noopener">♥ Support World Conquest</a>`:'<p class="note">The donation page opens soon. Thank you for playing!</p>'}
  <p class="note">Donating is optional and gives no advantage in the game: every player gets the same one vote per round.</p>`;return}
 if(tab==='threat'){P.innerHTML=threatHTML();return}
 if(tab==='missions'){P.innerHTML=missionsHTML();return}
 if(tab==='emp'){
  const TA=eArea(play);
  const l=ks.sort((a,b)=>em[b].length-em[a].length||eArea(em[b])-eArea(em[a]));
  P.innerHTML=`<h2>Claimed</h2><p class="note">${ks.length} empires still standing. Open an empire to see every land it has claimed. Citizens are players whose homeland lies inside it; the percentage is its share of the world's land.</p>
  <div class="claimed">${l.map((e,i)=>`<details${em[e].length>1&&i<3?' open':''}><summary><em>${i+1}</em><span><i class="sw" style="background:${colOf(e)}"></i>${esc(e)}</span><em>${em[e].length} ${em[e].length>1?'lands':'land'}${CIT[e]?` · ${fmt(CIT[e])} ${CIT[e]>1?'citizens':'citizen'}`:''} · ${(eArea(em[e])/TA*100).toFixed(1)}%</em></summary><p>${em[e].slice().sort((a,b)=>a===e?-1:b===e?1:a.localeCompare(b,'en')).map(n=>`<button class="chip" data-go="${esc(n)}">${esc(n)}</button>`).join('')}</p></details>`).join('')}</div>`;
  return;
 }
 if(tab==='log'){
  P.innerHTML='<h2>Live feed</h2><p class="note">A new conquest every hour, on the hour.</p>'+(LOG.length?`<div class="hist"><p class="note">Drag to rewind the map to any round.</p><div class="hrow"><button class="btn sm" id="hPlay">Play</button><input type="range" id="hDay" min="0" max="${LOG.length}" value="${VIEW??LOG.length}" aria-label="Day"><b id="hLbl">${VIEW==null?'Now':VIEW===0?'Before round 1':'After round '+VIEW}</b></div><button class="btn sm" id="hLive" ${VIEW==null?'hidden':''}>Back to now</button></div>`:'')+(LOG.length?`<div class="log">${[...LOG].reverse().map(g=>`<p><b>Round ${g.day}</b>${g.at?` <time>${new Date(g.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>`:''}<br> ${g.a?`${esc(g.a)} swallowed ${esc(g.t)}${g.n>1?` (${g.n} countries)`:''}.`:'A round of peace, no invasion.'}${g.a?`<small>${fmt(g.v)} of ${fmt(g.tot)} votes · ${Math.round(g.v/Math.max(1,g.tot)*100)}%${g.tie?' · tie, decided by lot':''}</small>`:''}${g.r?`<span class="reb">Rebellion: ${esc(g.r)} broke free from ${esc(g.rfrom)} (${fmt(g.rv)} votes).</span>`:''}</p>`).join('')}</div>`:'<p class="note">No conquests yet. The first round is under way.</p>');
  return;
 }
 if(tab==='card'){renderCard(P);return}
 if(!sb){P.innerHTML='<h2>Setup needed</h2><div class="warn">This page is not connected to a server yet. Put your Supabase URL and key in config.js (see README.md).</div>';return}
 if(G.winner){
  P.innerHTML=`<div class="win"><h2>${esc(G.winner)} conquered the world</h2><p>All ${play.length} states under one flag after ${G.day-1} rounds.</p></div>`;
  return;
 }
 const tot=Number(ST.voters);
 const tg=pickA?nbE(pickA):[];
 const opts=(list,v,ph)=>`<option value="">${ph}</option>`+list.map(e=>`<option ${e===v?'selected':''} value="${esc(e)}">${esc(e)}${em[e].length>1?` (${em[e].length})`:''}</option>`).join('');
 const same=MY&&pickA===MY.a&&pickT===MY.t;
 const url=location.origin+location.pathname;
 const tw=MY?`https://twitter.com/intent/tweet?text=${encodeURIComponent(`I cast my secret vote in World Conquest, round ${G.day}${PROF&&PROF.streak>1?` (${PROF.streak}-day streak)`:''}${PROF&&PROF.homeland?`, fighting for ${PROF.homeland}`:''}. Who should invade whom on the map of 1453?`)}&url=${encodeURIComponent(url)}`:'';
 if(pre()){
  const tw=`https://twitter.com/intent/tweet?text=${encodeURIComponent(`World Conquest: every hour the internet votes who invades whom on the world map of 1453, until one empire is left.${PROF&&PROF.homeland?` I'm fighting for ${PROF.homeland}.`:''} Pick your homeland:`)}&url=${encodeURIComponent(location.origin+location.pathname)}`;
  P.innerHTML=`${youHTML()}<div class="launch"><small>The war begins</small><b>${new Date(G.starts_at).toLocaleString([],{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}</b><p>Pick your homeland now so you are ready for round one.</p><a class="share" href="${esc(tw)}" target="_blank" rel="noopener">Invite friends on X</a></div>
  <h2>Try it on the map</h2><p class="note">Tap an attacker, then a highlighted neighbor. Votes count once the war begins.</p>
  <div class="pick"><label>Attacker<select id="sA">${opts([...ks].sort((a,b)=>a.localeCompare(b,'en')),pickA,'Choose…')}</select></label><span class="arr">→</span>
  <label>Target<select id="sT" ${pickA?'':'disabled'}>${opts(tg,pickT,pickA?'Choose a neighbor…':'Attacker first')}</select></label></div>
  <button class="btn red wide" disabled>${pickA&&pickT?`${esc(pickA)} → ${esc(pickT)} · voting opens soon`:'Voting opens soon'}</button>`;
  return;
 }
 P.innerHTML=`${youHTML()}<h2>Who should invade whom this hour?</h2><p class="note">Round ${G.day}. A conquest every hour, on the hour. Pick on the map or from the lists. You can change your vote until the round closes.</p>
 <div class="pick"><label>Attacker<select id="sA">${opts([...ks].sort((a,b)=>a.localeCompare(b,'en')),pickA,'Choose…')}</select></label><span class="arr">→</span>
 <label>Target<select id="sT" ${pickA?'':'disabled'}>${opts(tg,pickT,pickA?'Choose a neighbor…':'Attacker first')}</select></label></div>
 ${USER?`<button class="btn red wide" id="vote" ${pickA&&pickT&&!same?'':'disabled'}>${MY?(same?'Your vote':'Change my vote'):'Cast my vote'}</button>`:`<button class="btn red wide" id="login">Sign in with Google to vote</button>`}
 ${MY?`<div class="mine">Your vote: <b>${esc(MY.a)} → ${esc(MY.t)}</b><a class="share" href="${esc(tw)}" target="_blank" rel="noopener">Share on X</a></div>`:''}
 <div class="secret"><b>Secret ballot.</b> Nobody can see the votes until voting closes, so no one can follow the crowd. <b id="liveN">${fmt(tot)}</b> ${tot===1?'person has':'people have'} voted this round.</div>
 ${predHTML()}
 ${rebelHTML()}`;
}
function youHTML(){
 if(!USER)return `<div class="you"><div><small>Pick a homeland, build a streak, earn badges</small><b>Sign in to join the game</b></div></div><button class="btn red wide" id="login" style="margin:-6px 0 18px">Sign in with Google</button>`;
 const h=PROF&&PROF.homeland,st=PROF?PROF.streak:0,c=PROF?PROF.correct:0,b=badge(c);
 const home=h?`<div><small>Homeland</small><b>${esc(h)}</b>${owner(h)!==h?`<span>ruled by ${esc(owner(h))}</span>`:'<span>independent</span>'}</div>`:'';
 return `<div class="you">${home}<div><small>Streak</small><b>${st} ${st===1?'day':'days'}</b><span>${PROF&&PROF.voted_today?'voted today':'vote today to keep it'}</span></div><div><small>Predictions</small><b>${c} right</b><span>${b?esc(b):'no badge yet'}</span></div></div>${h?'':`<div class="homepick"><label>Choose your homeland. This is permanent: if it gets swallowed, you stay loyal to it.<select id="sH"><option value="">Choose a country…</option>${[...play].sort((a,b)=>a.localeCompare(b,'en')).map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label><button class="btn red" id="setH">Make it my homeland</button></div>`}`;
}
function predHTML(){
 const ks=Object.keys(empires()).sort((a,b)=>a.localeCompare(b,'en')),c=PROF?PROF.correct:0,nb=nextBadge(c);
 return `<h3>Prediction</h3><p class="note">Which empire will conquer this round? Guess right to earn badges: Seer (1), Strategist (3), Oracle (7), Prophet (15). Predictions are secret too.</p>
 <div class="pick" style="grid-template-columns:minmax(0,1fr)"><label>This round's conqueror will be<select id="sP" ${USER?'':'disabled'}><option value="">Choose an empire…</option>${ks.map(e=>`<option ${e===MYP?'selected':''} value="${esc(e)}">${esc(e)}</option>`).join('')}</select></label></div>
 ${MYP?`<div class="mine">Your prediction: <b>${esc(MYP)}</b> conquers this round${nb?` · ${nb[0]-c} more right for ${nb[1]}`:''}</div>`:''}`;
}
function rebelHTML(){
 const occ=play.filter(n=>owner(n)!==n).sort((a,b)=>a.localeCompare(b,'en'));
 const need=Number(ST.need);
 return `<h3>Rebellion</h3><p class="note">A swallowed country wins back its independence if at least 40% of the round's voters back it. This is a second vote, separate from your invasion vote.</p>
 ${occ.length?`<div class="pick" style="grid-template-columns:minmax(0,1fr) auto"><label>Should break free<select id="sR"><option value="">Choose a country…</option>${occ.map(n=>`<option ${n===MYR?'selected':''} value="${esc(n)}">${esc(n)} · ruled by ${esc(owner(n))}</option>`).join('')}</select></label>${MYR?'<button class="btn" id="unR">Withdraw</button>':''}</div>`:'<p class="note">No country has been swallowed yet.</p>'}
 ${MYR?`<div class="mine">Your rebellion vote: <b>${esc(MYR)}</b> should break free</div>`:''}
 <p class="note">This round a rebellion needs at least ${fmt(need)} ${need===1?'backer':'backers'}. Backing stays secret until closing.</p>`;
}

// --- map menu: my country, under attack, missions ---
const myHome=()=>PROF&&PROF.homeland||null;
function threats(){const h=myHome();if(!h||!own)return null;const em=empires(),E=owner(h);if(!em[E])return null;const me=em[E].length;
 return {h,E,me,l:nbE(E).map(e=>({e,n:em[e].length})).sort((a,b)=>b.n-a.n||a.e.localeCompare(b.e,'en'))}}
function missions(){
 const rt=PROF&&PROF.rounds_today||0,occ=play.some(n=>owner(n)!==n);let sh=null;try{sh=localStorage.getItem('wc-shared')}catch(e){}
 return [
  {t:'Sign in with Google',d:'Join the war with one tap.',ok:!!USER,go:'login'},
  {t:'Choose your homeland',d:'The country you fight for. You choose once.',ok:!!myHome(),go:'home'},
  {t:'Vote this round',d:'Pick an attacker and a neighbor to invade.',ok:!!MY,go:'vote'},
  {t:"Predict this round's conqueror",d:'Right guesses earn badges.',ok:!!MYP,go:'vote'},
  ...(occ?[{t:'Back a rebellion',d:'Help a swallowed country break free.',ok:!!MYR,go:'vote'}]:[]),
  {t:'Vote in 3 rounds today',d:`${Math.min(3,rt)} of 3 done today (UTC day).`,ok:rt>=3,go:'vote'},
  {t:'Share the map',d:'Download or post the latest map.',ok:sh===String(G.day),go:'card'}]}
function missionsHTML(){
 const M=missions(),n=M.filter(m=>m.ok).length;
 return `<h2>Missions</h2><p class="note">${n} of ${M.length} done. Missions reset every round, so come back each hour.</p>
 <ul class="mis">${M.map(m=>`<li class="${m.ok?'done':''}"><span class="ck">${m.ok?'✓':''}</span><div><b>${esc(m.t)}</b><small>${esc(m.d)}</small></div>${m.ok?'':m.go==='login'?'<button class="chip" id="login">Go</button>':`<button class="chip" data-m="${m.go}">Go</button>`}</li>`).join('')}</ul>`;
}
function homeHTML(){
 if(!USER)return `<h2>My country</h2><p class="note">Sign in and pick a homeland: the country you fight for.</p><button class="btn red wide" id="login">Sign in with Google</button>`;
 const h=myHome();if(!h)return `<h2>My country</h2>${youHTML()}`;
 const E=owner(h),em=empires(),r=RUL[h],st=PROF?PROF.streak:0,n=em[E]?em[E].length:1;
 return `<h2>My country</h2><div class="hc"><small>Homeland · 1453</small><b>${esc(h)}</b><span>${r?esc(r[0])+(r[1]?' · '+esc(r[1]):''):''}</span></div>
 <div class="you"><div><small>Ruled by</small><b>${esc(E)}</b><span>${E===h?'independent':'occupied'}</span></div><div><small>Empire</small><b>${n} ${n>1?'lands':'land'}</b><span>${CIT[E]?`${fmt(CIT[E])} ${CIT[E]>1?'citizens':'citizen'}`:'no other citizens yet'}</span></div><div><small>Streak</small><b>${st} ${st===1?'day':'days'}</b><span>${PROF&&PROF.voted_today?'voted today':'vote today to keep it'}</span></div></div>
 <div class="row"><button class="btn" data-go="${esc(h)}">Show on map</button><button class="btn red" data-m="threat">Who threatens it?</button></div>`;
}
function threatHTML(){
 const T=threats();
 if(!T)return `<h2>Under attack</h2><p class="note">Choose a homeland first. Then this page shows which empires border it and could swallow it.</p>${USER?'<button class="btn red wide" data-m="home">Choose my homeland</button>':'<button class="btn red wide" id="login">Sign in with Google</button>'}`;
 const occ=T.E!==T.h;
 return `<h2>Under attack</h2>${occ?`<div class="warn"><b>${esc(T.h)} is occupied by ${esc(T.E)}.</b> If 40% of this round's voters back a rebellion, it breaks free.</div><button class="btn red wide" data-m="vote">Back a rebellion</button>`:''}
 <p class="note">Votes are secret, so nobody knows the real target until the round closes. These empires border ${occ?`${esc(T.E)}, which rules your homeland`:'your homeland'}. Any of them can swallow it in one round; the stronger ones are the real danger.</p>
 <div class="thr">${T.l.map(x=>`<div class="${x.n>T.me?'big':''}"><span><i class="sw" style="background:${colOf(x.e)}"></i>${esc(x.e)}</span><em>${x.n} ${x.n>1?'lands':'land'}${x.n>T.me?' · stronger':''}</em></div>`).join('')}</div>
 <button class="btn red wide" id="strike">Strike first: pick a target for ${esc(T.E)}</button>`;
}
function navState(){
 document.querySelectorAll('#mnav button').forEach(b=>b.setAttribute('aria-current',b.dataset.m===tab));
 const T=threats(),bt=$('#bThreat'),bm=$('#bMis');
 if(bt){const n=T?(T.E!==T.h?1:T.l.filter(x=>x.n>=T.me).length):0;bt.hidden=!n;bt.textContent=T&&T.E!==T.h?'!':n}
 if(bm){const n=G.winner?0:missions().filter(m=>!m.ok).length;bm.hidden=!n;bm.textContent=n}
}
function cardCanvas(){
 const em=empires(),ks=Object.keys(em),last=LOG[LOG.length-1];
 const L=Object.entries(em).filter(([,t])=>t.length>=3).map(([e,t])=>({e,c:d3.geoCentroid(byN[t.reduce((a,b)=>area[a]>area[b]?a:b)])}));
 return makeCard({feats,dots:feats.filter(f=>f.properties.s==='s'&&d3.geoArea(f)<2e-5),
  fill:f=>f.properties.s==='s'?colOf(owner(f.properties.n)):'#3d372d',
  mesh:topojson.mesh(topo,geoms,(a,b)=>a!==b&&owner(a.properties.n)!==owner(b.properties.n)),
  hi:last&&last.a&&!G.winner&&em[last.a]?topojson.merge(topo,terrs(last.a).map(n=>byN[n].g)):null,
  labels:L,left:ks.length,
  sub:last?`The world after round ${last.day} · map of 1453`:'Round one · the world of 1453',
  line:G.winner?`${G.winner} conquered the world.`:last?eventText(last):'One conquest an hour: who should invade whom?',
  url:location.host+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'')});
}
function renderCard(P){
 const cv=cardCanvas(),last=LOG[LOG.length-1];
 const url=location.origin+location.pathname;
 const tw=`https://twitter.com/intent/tweet?text=${encodeURIComponent(`World Conquest${last?`, round ${last.day}: `+eventText(last):''} Who invades whom next?`)}&url=${encodeURIComponent(url)}`;
 P.innerHTML=`<h2>Share the map</h2><p class="note">Updates by itself after every round. Download it and share.</p><img class="card" alt="Today's world map" src="${cv.toDataURL('image/png')}">
 <div class="row"><a class="btn red" id="dl" download="world-conquest-round-${last?last.day:0}.png" href="${cv.toDataURL('image/png')}">Download image</a><a class="btn xs" href="${esc(tw)}" target="_blank" rel="noopener">Share on X</a></div>`;
}

document.addEventListener('click',e=>{
 if(e.target.closest('#dl,a.share,a.xs')){try{localStorage.setItem('wc-shared',String(G.day))}catch(err){}setTimeout(navState,50)}
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.m){if(b.dataset.m!=='log'&&VIEW!=null){stopPlay();viewDay(null)}tab=b.dataset.m;render();if(b.closest('#mnav')&&innerWidth<=900)$('#pane').scrollIntoView({behavior:'smooth',block:'start'});return}
 if(b.dataset.go){const n=b.dataset.go;stopSpin();flyTo([n]);showRuler(n);return}
 if(b.id==='strike'){const T=threats();if(T){pickA=T.E;pickT=null;tab='vote';flyTo(terrs(T.E));paint();render()}return}
 if(b.dataset.t&&b.closest('.tabs')){if(b.dataset.t!=='log'&&VIEW!=null){stopPlay();viewDay(null)}tab=b.dataset.t;render();return}
 if(b.id==='setH'){setHome($('#sH').value);return}
 if(b.id==='hLive'){stopPlay();viewDay(null);const r=$('#hDay');if(r)r.value=r.max;return}
 if(b.id==='hPlay'){if(hTimer){stopPlay();return}const r=$('#hDay');let d=VIEW==null||VIEW>=LOG.length?0:VIEW;b.textContent='Pause';viewDay(d);r.value=d;hTimer=setInterval(()=>{d++;if(d>=LOG.length){stopPlay();viewDay(null);r.value=r.max;return}viewDay(d);r.value=d},450);return}
 if(b.id==='login'){login();return}
 if(b.id==='logout'){sb.auth.signOut();return}
 if(b.dataset.a){vote(b.dataset.a,b.dataset.t);return}
 if(b.dataset.r){rebel(b.dataset.r);return}
 if(b.id==='unR'){rebel(null);return}
 if(b.id==='vote'&&pickA&&pickT){vote(pickA,pickT);return}
});
document.addEventListener('input',e=>{if(e.target.id==='hDay'){stopPlay();const v=+e.target.value;viewDay(v>=LOG.length?null:v)}});
document.addEventListener('change',e=>{
 if(e.target.id==='sA'){pickA=e.target.value||null;pickT=null;if(pickA)flyTo(terrs(pickA))}
 else if(e.target.id==='sT'){pickT=e.target.value||null;if(pickT)flyTo(terrs(pickT))}
 else if(e.target.id==='sP'){predictE(e.target.value);return}
 else if(e.target.id==='sR'){if(e.target.value)rebel(e.target.value);return}
 else return;
 paint();render();
});

// --- 1453 chronicle ticker: one event per realm, rotating ---
async function ticker(){
 let ev;try{ev=await (await fetch('events1453.json')).json()}catch(e){document.querySelector('.news').style.display='none';return}
 const keys=Object.keys(ev).sort(()=>Math.random()-.5),el=$('#newsTxt');let i=0;
 const show=()=>{const n=keys[i++%keys.length],o=owner(n);
  el.innerHTML=`<b>${esc(n)}</b> · ${esc(ev[n])}${o!==n?` <span style="color:var(--mute)">Now ruled by ${esc(o)}.</span>`:''}`};
 show();setInterval(()=>{el.classList.add('fade');setTimeout(()=>{show();el.classList.remove('fade')},450)},7000);
}

async function boot(){
 const [r1,r2]=await Promise.all([fetch('world1453.json'),fetch('adj.json')]);
 topo=await r1.json();const A=await r2.json();geoms=topo.objects.countries;
 feats=topojson.feature(topo,geoms).features;
 feats.forEach((f,i)=>{f.g=geoms.geometries[i];byN[f.properties.n]=f});
 play=feats.filter(f=>f.properties.s==='s').map(f=>f.properties.n);
 for(const n of play){adj[n]=A[n]||[];area[n]=d3.geoArea(byN[n])}
 svg=d3.select('#map');
 const tip=$('#tip');
 const hover=(e,f)=>{const p=f.properties;tip.textContent='';const b=document.createElement('strong');b.textContent=p.n;tip.append(b);
  if(p.s==='s'){const o=owner(p.n);tip.append(document.createElement('br'),o===p.n?'Independent':'Part of '+o)}else tip.append(document.createElement('br'),'Uncharted');
  const r=$('#mapwrap').getBoundingClientRect();tip.style.display='block';tip.style.left=Math.min(e.clientX-r.left+14,r.width-200)+'px';tip.style.top=(e.clientY-r.top+14)+'px'};
 const on=s=>s.on('mousemove',hover).on('mouseleave',()=>tip.style.display='none');
 globeBuild(on);

 replayColors();paint();render();ticker();
 if(!sb)return;
 const s=await sb.auth.getSession();USER=s.data.session?.user||null;
 sb.auth.onAuthStateChange((ev,sess)=>{const u=sess?.user||null;if((u&&u.id)===(USER&&USER.id))return;USER=u;loadMine().then(()=>{paint();render()})});
 await refresh();
 // Poll every 2 minutes with jitter, so thousands of open tabs do not hit the server at the same moment.
 const poll=()=>setTimeout(async()=>{await refresh();poll()},100000+Math.random()*40000);poll();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 // After each close, each tab reloads at a random moment in the next 2 minutes.
 let closeT=null;const armClose=()=>{clearTimeout(closeT);const t=Date.parse(G.closes_at);if(!t)return;
  closeT=setTimeout(async()=>{await refresh();armClose()},Math.max(0,t-Date.now())+30000+Math.random()*90000)};armClose();
 let wasPre=pre();
 const tick=()=>{const now=Date.now(),d=new Date(now),P=pre();
  if(wasPre&&!P){wasPre=false;refresh()}
  let t=Date.parse(G.closes_at);if(!(t>now))t=nextRound(now);
  if(P)t=Date.parse(G.starts_at);
  const x=Math.floor((t-now)/1e3),hms=`${String(Math.floor(x/3600)%24).padStart(P?2:1,'0')}:${String(Math.floor(x/60)%60).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`;
  $('#kClose').textContent=G.winner?'–':P?`${Math.floor(x/86400)}d ${hms}`:`${Math.floor(x/3600)}:${hms.slice(hms.indexOf(':')+1)}`;
  $('#kCloseL').textContent=P?'Launches in':'Voting closes in';
  if(!P&&!G.winner&&Date.parse(G.closes_at)<=now){$('#kClose').textContent='…';$('#kCloseL').textContent='Counting votes'}};tick();setInterval(tick,1000);
}
boot().catch(e=>{$('#hint').textContent='Failed to load: '+e.message});
}
