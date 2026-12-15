// World Conquest: multiplayer version (Supabase + Google sign-in)
{
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('en-US');
const PAL=['#9cc3ea','#f5bd8f','#a9d6a3','#cdb6e6','#f3a8a3','#f4d781','#94d4cb','#e7b3d1','#c3cf8c','#b5bde8'];
const hash=s=>{let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const CLOSE_UTC_HOUR=18; // 21:00 Turkey time (UTC+3)
// "Map of the day" share image (1200x675, X/Twitter size)
function makeCard(o){
 const W=1200,H=675,cv=document.createElement('canvas');cv.width=W*2;cv.height=H*2;
 const x=cv.getContext('2d');x.scale(2,2);
 const F='-apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,system-ui,sans-serif';
 x.fillStyle='#f5f5f7';x.fillRect(0,0,W,H);
 x.fillStyle='#1d1d1f';x.font=`700 54px ${F}`;x.fillText('World Conquest',48,92);
 x.fillStyle='#6e6e73';x.font=`500 24px ${F}`;x.fillText(o.sub,50,128);
 x.textAlign='right';x.fillStyle='#1d1d1f';x.font=`700 46px ${F}`;x.fillText(String(o.left),W-48,86);
 x.fillStyle='#6e6e73';x.font=`500 18px ${F}`;x.fillText('empires left',W-48,114);x.textAlign='left';
 const proj=d3.geoNaturalEarth1().fitExtent([[40,148],[W-40,H-(o.url?118:92)]],{type:'Sphere'});const p=d3.geoPath(proj,x);
 x.beginPath();p({type:'Sphere'});x.fillStyle='#e3eaf1';x.fill();
 for(const f of o.feats){x.beginPath();p(f);x.fillStyle=o.fill(f);x.fill();x.strokeStyle='#ffffff';x.lineWidth=.4;x.stroke()}
 x.beginPath();p(o.mesh);x.strokeStyle='rgba(29,29,31,.5)';x.lineWidth=.9;x.lineJoin='round';x.stroke();
 for(const f of o.dots){const [a,b]=proj(d3.geoCentroid(f));x.beginPath();x.arc(a,b,2.4,0,7);x.fillStyle=o.fill(f);x.fill();x.strokeStyle='#fff';x.lineWidth=.8;x.stroke()}
 if(o.hi){x.beginPath();p(o.hi);x.strokeStyle='#ff3b30';x.lineWidth=2.2;x.stroke()}
 x.textAlign='center';x.font=`600 13px ${F}`;
 for(const l of o.labels){const [a,b]=proj(l.c);x.strokeStyle='rgba(245,245,247,.9)';x.lineWidth=3.5;x.strokeText(l.e,a,b);x.fillStyle='#1d1d1f';x.fillText(l.e,a,b)}
 x.textAlign='left';x.font=`600 21px ${F}`;x.fillStyle='#1d1d1f';
 const mw=W-96,ws=o.line.split(' '),ls=[''];
 for(const w of ws){const t=(ls[ls.length-1]+' '+w).trim();if(x.measureText(t).width>mw&&ls[ls.length-1]){if(ls.length===2){ls[1]+='…';break}ls.push(w)}else ls[ls.length-1]=t}
 ls.forEach((l,i)=>x.fillText(l,48,H-(o.url?62:40)+(i-(ls.length-1))*28));
 if(o.url){x.fillStyle='#0071e3';x.font=`600 18px ${F}`;x.fillText(o.url,48,H-28)}
 return cv;
}


const C=window.DF_CONFIG||{};
const sb=C.url&&C.key&&window.supabase?window.supabase.createClient(C.url,C.key):null;

let topo,geoms,feats=[],byN={},adj={},area={},play=[],path,svg,gMap,dots,kNow=1;
let own={},col={},G={day:1,winner:null},LOG=[],TALLY=[],RTALLY=[],MY=null,MYR=null,USER=null;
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
function replayColors(serverOwn){
 own={};col={};colorAll();
 for(const g of [...LOG].sort((a,b)=>a.day-b.day)){
  if(g.a){for(const n of play)if(owner(n)===g.t)own[n]=g.a;delete col[g.t];fixColors(g.a)}
  if(g.r){own[g.r]=g.r;const used=new Set(nbE(g.r).map(x=>col[x]));let c=hash(g.r)%PAL.length;for(let k=0;k<PAL.length&&used.has(c);k++)c=(c+1)%PAL.length;col[g.r]=c}
 }
 if(serverOwn)own=serverOwn;
}

let tt;function toast(t,ms=2600){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),ms)}

// --- server ---
// Heavy queries (owners, chronicle) run only on first load and when the day changes.
async function refresh(){
 if(!sb||document.hidden&&loaded)return;
 const prevDay=G.day;
 const [g,t,rt]=await Promise.all([sb.from('game').select('day,winner').eq('id',1).single(),sb.rpc('tally'),sb.rpc('rebel_tally')]);
 const e1=g.error||t.error||rt.error;if(e1){toast('Could not reach the server: '+e1.message,4000);return}
 G=g.data;TALLY=t.data;RTALLY=rt.data;
 const changed=loaded&&G.day!==prevDay;
 if(!loaded||changed){
  const [o,l]=await Promise.all([sb.from('owners').select('t,emp'),sb.from('log').select('*').order('day')]);
  if(o.error||l.error){toast('Could not reach the server: '+(o.error||l.error).message,4000);return}
  LOG=l.data;const so={};for(const r of o.data)so[r.t]=r.emp;replayColors(so);
  await loadMine();
  if(changed)pickA=pickT=null;
 }
 const last=LOG[LOG.length-1];
 paint(changed&&last&&last.a?terrs(last.a):null);render();
 if(changed&&last)toast(`Day ${last.day}: `+eventText(last),4500);
 loaded=true;
}
async function loadMine(){
 MY=null;MYR=null;if(!sb||!USER)return;
 const [r,q]=await Promise.all([sb.from('votes').select('a,t').eq('day',G.day).maybeSingle(),sb.from('rebels').select('t').eq('day',G.day).maybeSingle()]);
 if(!r.error&&r.data)MY=r.data;
 if(!q.error&&q.data)MYR=q.data.t;
}
async function vote(a,t){
 if(!sb){toast('Server is not configured');return}
 if(!USER){login();return}
 if(busy)return;busy=true;
 const r=await sb.rpc('cast_vote',{p_a:a,p_t:t});busy=false;
 if(r.error){toast(r.error.message,3500);return}
 MY={a,t};pickA=a;pickT=t;
 const tr=await sb.rpc('tally');if(!tr.error)TALLY=tr.data;
 paint();render();toast('Vote saved');
}
async function rebel(t){
 if(!sb){toast('Server is not configured');return}
 if(!USER){login();return}
 if(busy)return;busy=true;
 const r=t?await sb.rpc('cast_rebel',{p_t:t}):await sb.rpc('cancel_rebel');busy=false;
 if(r.error){toast(r.error.message,3500);return}
 MYR=t||null;
 const tr=await sb.rpc('rebel_tally');if(!tr.error)RTALLY=tr.data;
 render();toast(t?'Rebellion vote saved':'Rebellion vote withdrawn');
}
const eventText=g=>(g.a?`${g.a} swallowed ${g.t}.`:'A day of peace, no invasion.')+(g.r?` ${g.r} rebelled against ${g.rfrom} and won its independence.`:'');
function login(){sb&&sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}})}

function renderAuth(){
 const A=$('#auth');
 if(!sb){A.innerHTML='';return}
 if(USER){
  const m=USER.user_metadata||{};
  A.innerHTML=`${m.avatar_url?`<img src="${esc(m.avatar_url)}" alt="" referrerpolicy="no-referrer">`:''}<span>${esc(m.full_name||m.name||USER.email||'')}</span><button class="btn sm" id="logout">Sign out</button>`;
 }else A.innerHTML='<button class="btn sm red" id="login">Sign in with Google</button>';
}

// --- map ---
function paint(flash){
 const cands=pickA?new Set([pickA,...nbE(pickA)]):null;
 $('#map').classList.toggle('picking',!!pickA);
 const fill=f=>f.properties.s==='s'?colOf(owner(f.properties.n)):'var(--gray)';
 const sel=gMap.selectAll('.t,.dot').classed('cand',f=>cands&&f.properties.s==='s'&&cands.has(owner(f.properties.n)));
 if(flash){const fs=new Set(flash);sel.filter(f=>fs.has(f.properties.n)).attr('fill','#fff').transition().duration(1200).attr('fill',fill);sel.filter(f=>!fs.has(f.properties.n)).attr('fill',fill)}
 else sel.attr('fill',fill);
 gMap.select('.emb').attr('d',path(topojson.mesh(topo,geoms,(a,b)=>a!==b&&owner(a.properties.n)!==owner(b.properties.n))));
 const ov=e=>path(topojson.merge(topo,terrs(e).map(n=>byN[n].g)));
 gMap.select('.ov-a').attr('d',pickA?ov(pickA):null);
 gMap.select('.ov-t').attr('d',pickT?ov(pickT):null);
 const em=empires();
 const L=Object.entries(em).filter(([,t])=>t.length>=3).map(([e,t])=>{const big=t.reduce((a,b)=>area[a]>area[b]?a:b);const [x,y]=path.centroid(byN[big]);return {e,x,y}});
 gMap.select('.lbls').selectAll('text').data(L,d=>d.e).join('text').attr('class','lbl').attr('x',d=>d.x).attr('y',d=>d.y).style('font-size',11/Math.sqrt(kNow)+'px').text(d=>d.e);
 const ks=Object.keys(em),top=ks.reduce((a,b)=>em[a].length>=em[b].length?a:b);
 $('#kDay').textContent=G.day;$('#kLeft').textContent=ks.length;
 $('#kTop').textContent=em[top].length>1?`${top} · ${em[top].length}`:'–';
 $('#hint').textContent=pickA?(pickT?`${pickA} → ${pickT}`:`${pickA} selected. Now pick a highlighted neighbor.`):'Tap a country to choose the attacker.';
}
function clickTerr(n){
 if(G.winner)return;
 const e=owner(n);
 if(pickA&&e!==pickA&&nbE(pickA).includes(e))pickT=e;
 else if(pickA===e)pickA=pickT=null;
 else{pickA=e;pickT=null}
 tab='vote';paint();render();
}

// --- panel ---
function clock(){
 const now=Date.now(),d=new Date(now);
 let t=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),CLOSE_UTC_HOUR);if(t<=now)t+=864e5;
 const m=Math.max(0,Math.floor((t-now)/6e4));
 const loc=new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
 return `Voting closes at ${loc} · <b>${Math.floor(m/60)}h ${m%60}m</b> left`;
}
function render(){
 renderAuth();
 document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===tab));
 const P=$('#pane'),em=empires(),ks=Object.keys(em);
 if(tab==='rules'){P.innerHTML=$('#rules').innerHTML;return}
 if(tab==='emp'){
  const TA=eArea(play);
  const l=ks.sort((a,b)=>em[b].length-em[a].length||eArea(em[b])-eArea(em[a]));
  P.innerHTML=`<h2>Rankings</h2><p class="note">${ks.length} empires still standing. The percentage is their share of the world's land.</p>
  <div class="lb">${l.slice(0,40).map((e,i)=>`<div><em>${i+1}</em><span><i class="sw" style="background:${colOf(e)}"></i>${esc(e)}</span><em>${em[e].length} ${em[e].length>1?'countries':'country'} · ${(eArea(em[e])/TA*100).toFixed(1)}%</em></div>`).join('')}</div>${l.length>40?`<p class="note">and ${l.length-40} more independent states.</p>`:''}`;
  return;
 }
 if(tab==='log'){
  P.innerHTML='<h2>Chronicle</h2>'+(LOG.length?`<div class="log">${[...LOG].reverse().map(g=>`<p><b>Day ${g.day}:</b> ${g.a?`${esc(g.a)} swallowed ${esc(g.t)}${g.n>1?` (${g.n} countries)`:''}.`:'A day of peace, no invasion.'}${g.a?`<small>${fmt(g.v)} of ${fmt(g.tot)} votes · ${Math.round(g.v/Math.max(1,g.tot)*100)}%${g.tie?' · tie, decided by lot':''}</small>`:''}${g.r?`<span class="reb">Rebellion: ${esc(g.r)} broke free from ${esc(g.rfrom)} (${fmt(g.rv)} votes).</span>`:''}</p>`).join('')}</div>`:'<p class="note">No conquests yet. The first vote closes today.</p>');
  return;
 }
 if(tab==='card'){renderCard(P);return}
 if(!sb){P.innerHTML='<h2>Setup needed</h2><div class="warn">This page is not connected to a server yet. Put your Supabase URL and key in config.js (see README.md).</div>';return}
 if(G.winner){
  P.innerHTML=`<div class="win"><h2>${esc(G.winner)} conquered the world</h2><p>All ${play.length} states under one flag after ${G.day-1} days.</p></div>`;
  return;
 }
 const l=TALLY.map(c=>({...c,v:Number(c.v),me:!!(MY&&MY.a===c.a&&MY.t===c.t)}));
 const tot=l.reduce((s,c)=>s+c.v,0),max=Math.max(1,...l.map(c=>c.v));
 const tg=pickA?nbE(pickA):[];
 const opts=(list,v,ph)=>`<option value="">${ph}</option>`+list.map(e=>`<option ${e===v?'selected':''} value="${esc(e)}">${esc(e)}${em[e].length>1?` (${em[e].length})`:''}</option>`).join('');
 const same=MY&&pickA===MY.a&&pickT===MY.t;
 const url=location.origin+location.pathname;
 const tw=MY?`https://twitter.com/intent/tweet?text=${encodeURIComponent(`World Conquest, day ${G.day}: I voted for ${MY.a} to invade ${MY.t}. Who do you pick?`)}&url=${encodeURIComponent(url)}`:'';
 P.innerHTML=`<p class="clock">${clock()}</p><h2>Who should invade whom today?</h2><p class="note">Day ${G.day}. Pick on the map or from the lists. You can change your vote until voting closes.</p>
 <div class="pick"><label>Attacker<select id="sA">${opts([...ks].sort((a,b)=>a.localeCompare(b,'en')),pickA,'Choose…')}</select></label><span class="arr">→</span>
 <label>Target<select id="sT" ${pickA?'':'disabled'}>${opts(tg,pickT,pickA?'Choose a neighbor…':'Attacker first')}</select></label></div>
 ${USER?`<button class="btn red wide" id="vote" ${pickA&&pickT&&!same?'':'disabled'}>${MY?(same?'Your vote':'Change my vote'):'Cast my vote'}</button>`:`<button class="btn red wide" id="login">Sign in with Google to vote</button>`}
 ${MY?`<div class="mine">Your vote: <b>${esc(MY.a)} → ${esc(MY.t)}</b><a class="share" href="${esc(tw)}" target="_blank" rel="noopener">Share on X</a></div>`:''}
 <h3>Today's invasions</h3><p class="note">${fmt(tot)} ${tot===1?'person has':'people have'} voted.</p>
 ${l.length?`<div class="cand-l">${l.slice(0,15).map(c=>`<div class="c${c.me?' me':''}"><div class="top"><b><i class="sw" style="background:${colOf(c.a)}"></i>${esc(c.a)} → <i class="sw" style="background:${colOf(c.t)}"></i>${esc(c.t)}</b><span>${fmt(c.v)} · ${Math.round(c.v/Math.max(1,tot)*100)}%</span></div><div class="bar"><i style="width:${c.v/max*100}%"></i></div>${c.me?'':`<div><button class="btn sm" data-a="${esc(c.a)}" data-t="${esc(c.t)}">Vote for this</button></div>`}</div>`).join('')}</div>`:'<p class="note">No votes yet today. Be the first.</p>'}
 ${rebelHTML()}`;
}
function rebelHTML(){
 const occ=play.filter(n=>owner(n)!==n).sort((a,b)=>a.localeCompare(b,'en'));
 const rl=RTALLY.map(r=>({...r,v:Number(r.v)}));
 const voters=rl.length?Number(rl[0].voters):TALLY.reduce((s,c)=>s+Number(c.v),0);
 const need=rl.length?rl[0].need:Math.max(1,Math.ceil(voters*0.25));
 return `<h3>Rebellion</h3><p class="note">A swallowed country wins back its independence if at least 25% of the day's voters back it. This is a second vote, separate from your invasion vote.</p>
 ${occ.length?`<div class="pick" style="grid-template-columns:minmax(0,1fr) auto"><label>Should break free<select id="sR"><option value="">Choose a country…</option>${occ.map(n=>`<option ${n===MYR?'selected':''} value="${esc(n)}">${esc(n)} · ruled by ${esc(owner(n))}</option>`).join('')}</select></label>${MYR?'<button class="btn" id="unR">Withdraw</button>':''}</div>`:'<p class="note">No country has been swallowed yet.</p>'}
 ${MYR?`<div class="mine">Your rebellion vote: <b>${esc(MYR)}</b> should break free</div>`:''}
 ${rl.length?`<div class="cand-l">${rl.slice(0,8).map(r=>`<div class="c${r.t===MYR?' me':''}"><div class="top"><b>${esc(r.t)} <span style="color:var(--mute);font-weight:500">· ruled by ${esc(owner(r.t))}</span></b><span>${fmt(r.v)} / ${fmt(need)}</span></div><div class="bar"><i style="width:${Math.min(100,r.v/Math.max(1,need)*100)}%;background:${r.v>=need?'var(--red)':'var(--blue)'}"></i></div>${r.t===MYR?'':`<div><button class="btn sm" data-r="${esc(r.t)}">Back it</button></div>`}</div>`).join('')}</div>`:''}`;
}
function cardCanvas(){
 const em=empires(),ks=Object.keys(em),last=LOG[LOG.length-1];
 const L=Object.entries(em).filter(([,t])=>t.length>=3).map(([e,t])=>({e,c:d3.geoCentroid(byN[t.reduce((a,b)=>area[a]>area[b]?a:b)])}));
 return makeCard({feats,dots:feats.filter(f=>f.properties.s==='s'&&d3.geoArea(f)<2e-5),
  fill:f=>f.properties.s==='s'?colOf(owner(f.properties.n)):'#dcdce1',
  mesh:topojson.mesh(topo,geoms,(a,b)=>a!==b&&owner(a.properties.n)!==owner(b.properties.n)),
  hi:last&&last.a&&!G.winner&&em[last.a]?topojson.merge(topo,terrs(last.a).map(n=>byN[n].g)):null,
  labels:L,left:ks.length,
  sub:last?`The world after day ${last.day} · 1999 map`:'Day one · 1999 map',
  line:G.winner?`${G.winner} conquered the world.`:last?eventText(last):'One vote a day: who should invade whom?',
  url:location.host+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'')});
}
function renderCard(P){
 const cv=cardCanvas(),last=LOG[LOG.length-1];
 const url=location.origin+location.pathname;
 const tw=`https://twitter.com/intent/tweet?text=${encodeURIComponent(`World Conquest${last?`, day ${last.day}: `+eventText(last):''} Who invades whom tomorrow?`)}&url=${encodeURIComponent(url)}`;
 P.innerHTML=`<h2>Map of the day</h2><p class="note">Updates by itself every evening after voting closes. Download it and share.</p><img class="card" alt="Today's world map" src="${cv.toDataURL('image/png')}">
 <div class="row"><a class="btn red" id="dl" download="world-conquest-day-${last?last.day:0}.png" href="${cv.toDataURL('image/png')}">Download image</a><a class="btn" href="${esc(tw)}" target="_blank" rel="noopener">Share on X</a></div>`;
}

document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.t&&b.closest('.tabs')){tab=b.dataset.t;render();return}
 if(b.id==='login'){login();return}
 if(b.id==='logout'){sb.auth.signOut();return}
 if(b.dataset.a){vote(b.dataset.a,b.dataset.t);return}
 if(b.dataset.r){rebel(b.dataset.r);return}
 if(b.id==='unR'){rebel(null);return}
 if(b.id==='vote'&&pickA&&pickT){vote(pickA,pickT);return}
});
document.addEventListener('change',e=>{
 if(e.target.id==='sA'){pickA=e.target.value||null;pickT=null}
 else if(e.target.id==='sT'){pickT=e.target.value||null}
 else if(e.target.id==='sR'){if(e.target.value)rebel(e.target.value);return}
 else return;
 paint();render();
});

// --- 1999 news ticker: one real event per country, rotating ---
async function ticker(){
 let ev;try{ev=await (await fetch('events1999.json')).json()}catch(e){document.querySelector('.news').style.display='none';return}
 const keys=Object.keys(ev).sort(()=>Math.random()-.5),el=$('#newsTxt');let i=0;
 const show=()=>{const n=keys[i++%keys.length],o=owner(n);
  el.innerHTML=`<b>${esc(n)}</b> · ${esc(ev[n])}${o!==n?` <span style="color:var(--mute)">Now ruled by ${esc(o)}.</span>`:''}`};
 show();setInterval(()=>{el.classList.add('fade');setTimeout(()=>{show();el.classList.remove('fade')},450)},7000);
}

async function boot(){
 const [r1,r2]=await Promise.all([fetch('world1999.json'),fetch('adj.json')]);
 topo=await r1.json();const A=await r2.json();geoms=topo.objects.countries;
 feats=topojson.feature(topo,geoms).features;
 feats.forEach((f,i)=>{f.g=geoms.geometries[i];byN[f.properties.n]=f});
 play=feats.filter(f=>f.properties.s==='s').map(f=>f.properties.n);
 for(const n of play){adj[n]=A[n]||[];area[n]=d3.geoArea(byN[n])}
 svg=d3.select('#map').attr('viewBox','0 0 960 500').attr('preserveAspectRatio','xMidYMid meet');
 const proj=d3.geoNaturalEarth1().fitExtent([[10,10],[950,490]],{type:'Sphere'});
 path=d3.geoPath(proj);
 gMap=svg.append('g');
 gMap.append('path').attr('class','sphere').attr('d',path({type:'Sphere'}));
 const tip=$('#tip');
 const hover=(e,f)=>{const p=f.properties;tip.textContent='';const b=document.createElement('strong');b.textContent=p.n;tip.append(b);
  if(p.s==='s'){const o=owner(p.n);tip.append(document.createElement('br'),o===p.n?'Independent':'Part of '+o)}else tip.append(document.createElement('br'),'Not in play');
  const r=$('#mapwrap').getBoundingClientRect();tip.style.display='block';tip.style.left=Math.min(e.clientX-r.left+14,r.width-200)+'px';tip.style.top=(e.clientY-r.top+14)+'px'};
 const on=s=>s.on('mousemove',hover).on('mouseleave',()=>tip.style.display='none').on('click',(e,f)=>{if(f.properties.s==='s')clickTerr(f.properties.n)});
 on(gMap.selectAll('.t').data(feats).join('path').attr('class',f=>'t'+(f.properties.s==='s'?'':' off')).attr('d',path));
 gMap.append('path').attr('class','emb');
 const small=feats.filter(f=>f.properties.s==='s'&&d3.geoArea(f)<2e-5);
 dots=gMap.selectAll('.dot').data(small).join('circle').attr('class','dot').attr('r',2.6).attr('cx',f=>path.centroid(f)[0]).attr('cy',f=>path.centroid(f)[1]);
 on(dots);
 gMap.append('path').attr('class','ov-t');gMap.append('path').attr('class','ov-a');
 gMap.append('g').attr('class','lbls');
 const zoom=d3.zoom().scaleExtent([1,16]).translateExtent([[0,0],[960,500]]).on('zoom',e=>{kNow=e.transform.k;gMap.attr('transform',e.transform);dots.attr('r',2.6/Math.sqrt(kNow));gMap.selectAll('.lbl').style('font-size',11/Math.sqrt(kNow)+'px')});
 svg.call(zoom);
 $('#zin').onclick=()=>svg.transition().call(zoom.scaleBy,1.6);
 $('#zout').onclick=()=>svg.transition().call(zoom.scaleBy,1/1.6);

 replayColors();paint();render();ticker();
 if(!sb)return;
 const s=await sb.auth.getSession();USER=s.data.session?.user||null;
 sb.auth.onAuthStateChange((ev,sess)=>{const u=sess?.user||null;if((u&&u.id)===(USER&&USER.id))return;USER=u;loadMine().then(()=>{paint();render()})});
 await refresh();
 setInterval(refresh,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 setInterval(()=>{const c=$('.clock');if(c)c.innerHTML=clock()},30000);
}
boot().catch(e=>{$('#hint').textContent='Failed to load: '+e.message});
}
