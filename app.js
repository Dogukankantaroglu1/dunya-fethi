// Dünya Fethi: gerçek oyunculu sürüm (Supabase + Google girişi)
{
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('tr-TR');
const PAL=['#9cc3ea','#f5bd8f','#a9d6a3','#cdb6e6','#f3a8a3','#f4d781','#94d4cb','#e7b3d1','#c3cf8c','#b5bde8'];
const hash=s=>{let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const CLOSE_UTC_HOUR=18; // 21:00 Türkiye saati

const C=window.DF_CONFIG||{};
const sb=C.url&&C.key&&window.supabase?window.supabase.createClient(C.url,C.key):null;

let topo,geoms,feats=[],byN={},adj={},area={},play=[],path,svg,gMap,dots,kNow=1;
let own={},col={},G={day:1,winner:null},LOG=[],TALLY=[],MY=null,USER=null;
let tab='vote',pickA=null,pickT=null,busy=false,loaded=false;

const owner=n=>own[n]||n;
const terrs=e=>play.filter(n=>owner(n)===e);
const empires=()=>{const m={};for(const n of play){const o=owner(n);(m[o]=m[o]||[]).push(n)}return m};
const nbE=e=>{const s=new Set();for(const n of terrs(e))for(const m of adj[n]||[]){const o=owner(m);if(o!==e)s.add(o)}return [...s].sort((a,b)=>a.localeCompare(b,'tr'))};
const eArea=ts=>ts.reduce((s,n)=>s+area[n],0);
const colOf=e=>PAL[col[e]??hash(e)%PAL.length];

// Renkler: kronik baştan oynatılarak hesaplanır, böylece herkes aynı renkleri görür.
function colorAll(){
 const em=Object.keys(empires()).sort((a,b)=>nbE(b).length-nbE(a).length||a.localeCompare(b,'tr'));
 for(const e of em){const used=new Set(nbE(e).map(x=>col[x]).filter(x=>x!=null));let c=hash(e)%PAL.length;for(let k=0;k<PAL.length&&used.has(c);k++)c=(c+1)%PAL.length;col[e]=c}
}
function fixColors(e){
 for(const o of nbE(e)){if(col[o]!==col[e])continue;const used=new Set(nbE(o).map(x=>col[x]));let c=col[o];for(let k=0;k<PAL.length&&used.has(c);k++)c=(c+1)%PAL.length;col[o]=c}
}
function replayColors(serverOwn){
 own={};col={};colorAll();
 for(const g of [...LOG].sort((a,b)=>a.day-b.day)){if(!g.a)continue;for(const n of play)if(owner(n)===g.t)own[n]=g.a;delete col[g.t];fixColors(g.a)}
 if(serverOwn)own=serverOwn;
}

let tt;function toast(t,ms=2600){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),ms)}

// --- sunucu ---
// Ağır sorgular (ülkeler, kronik) yalnızca ilk açılışta ve gün değişince çekilir.
async function refresh(){
 if(!sb||document.hidden&&loaded)return;
 const prevDay=G.day;
 const [g,t]=await Promise.all([sb.from('game').select('day,winner').eq('id',1).single(),sb.rpc('tally')]);
 if(g.error||t.error){toast('Sunucuya ulaşılamadı: '+(g.error||t.error).message,4000);return}
 G=g.data;TALLY=t.data;
 const changed=loaded&&G.day!==prevDay;
 if(!loaded||changed){
  const [o,l]=await Promise.all([sb.from('owners').select('t,emp'),sb.from('log').select('*').order('day')]);
  if(o.error||l.error){toast('Sunucuya ulaşılamadı: '+(o.error||l.error).message,4000);return}
  LOG=l.data;const so={};for(const r of o.data)so[r.t]=r.emp;replayColors(so);
  await loadMine();
  if(changed)pickA=pickT=null;
 }
 const last=LOG[LOG.length-1];
 paint(changed&&last&&last.a?terrs(last.a):null);render();
 if(changed&&last)toast(last.a?`Gün ${last.day}: ${last.a}, ${last.t} topraklarını yuttu`:`Gün ${last.day}: barış günü`,4000);
 loaded=true;
}
async function loadMine(){
 MY=null;if(!sb||!USER)return;
 const r=await sb.from('votes').select('a,t').eq('day',G.day).maybeSingle();
 if(!r.error&&r.data)MY=r.data;
}
async function vote(a,t){
 if(!sb){toast('Sunucu ayarlanmamış');return}
 if(!USER){login();return}
 if(busy)return;busy=true;
 const r=await sb.rpc('cast_vote',{p_a:a,p_t:t});busy=false;
 if(r.error){toast(r.error.message,3500);return}
 MY={a,t};pickA=a;pickT=t;
 const tr=await sb.rpc('tally');if(!tr.error)TALLY=tr.data;
 paint();render();toast('Oyun kaydedildi');
}
function login(){sb&&sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}})}

function renderAuth(){
 const A=$('#auth');
 if(!sb){A.innerHTML='';return}
 if(USER){
  const m=USER.user_metadata||{};
  A.innerHTML=`${m.avatar_url?`<img src="${esc(m.avatar_url)}" alt="" referrerpolicy="no-referrer">`:''}<span>${esc(m.full_name||m.name||USER.email||'')}</span><button class="btn sm" id="logout">Çıkış</button>`;
 }else A.innerHTML='<button class="btn sm red" id="login">Google ile giriş yap</button>';
}

// --- harita ---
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
 $('#hint').textContent=pickA?(pickT?`${pickA} → ${pickT}`:`${pickA} seçildi. Şimdi parlayan bir komşuyu seç.`):'Saldıranı seçmek için bir ülkeye dokun.';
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
 const loc=new Date(t).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});
 return `Kapanış ${loc} · <b>${Math.floor(m/60)} sa ${m%60} dk</b> kaldı`;
}
function render(){
 renderAuth();
 document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===tab));
 const P=$('#pane'),em=empires(),ks=Object.keys(em);
 if(tab==='rules'){P.innerHTML=$('#rules').innerHTML;return}
 if(tab==='emp'){
  const TA=eArea(play);
  const l=ks.sort((a,b)=>em[b].length-em[a].length||eArea(em[b])-eArea(em[a]));
  P.innerHTML=`<h2>İmparatorluklar</h2><p class="note">${ks.length} imparatorluk ayakta. Yüzde, kara alanından payı gösterir.</p>
  <div class="lb">${l.slice(0,40).map((e,i)=>`<div><em>${i+1}</em><span><i class="sw" style="background:${colOf(e)}"></i>${esc(e)}</span><em>${em[e].length} ülke · %${(eArea(em[e])/TA*100).toFixed(1)}</em></div>`).join('')}</div>${l.length>40?`<p class="note">ve ${l.length-40} bağımsız devlet daha.</p>`:''}`;
  return;
 }
 if(tab==='log'){
  P.innerHTML='<h2>Kronik</h2>'+(LOG.length?`<div class="log">${[...LOG].reverse().map(g=>g.a?`<p><b>Gün ${g.day}:</b> ${esc(g.a)}, ${esc(g.t)}${g.n>1?` (${g.n} ülke)`:''} topraklarını yuttu.<small>${fmt(g.v)} / ${fmt(g.tot)} oy · %${Math.round(g.v/Math.max(1,g.tot)*100)}${g.tie?' · eşitlik, kura çekildi':''}</small></p>`:`<p><b>Gün ${g.day}:</b> barış günü.<small>Kimse oy vermedi.</small></p>`).join('')}</div>`:'<p class="note">Henüz fetih yok. İlk oylama bugün kapanacak.</p>');
  return;
 }
 if(!sb){P.innerHTML='<h2>Kurulum gerekli</h2><div class="warn">Bu sayfa henüz sunucuya bağlı değil. config.js dosyasına Supabase adresini ve anahtarını yazın (OKU-BENI.md).</div>';return}
 if(G.winner){
  P.innerHTML=`<div class="win"><h2>${esc(G.winner)} dünyayı fethetti</h2><p>${G.day-1} günde ${play.length} devletin hepsi tek bayrak altında.</p></div>`;
  return;
 }
 const l=TALLY.map(c=>({...c,v:Number(c.v),me:!!(MY&&MY.a===c.a&&MY.t===c.t)}));
 const tot=l.reduce((s,c)=>s+c.v,0),max=Math.max(1,...l.map(c=>c.v));
 const tg=pickA?nbE(pickA):[];
 const opts=(list,v,ph)=>`<option value="">${ph}</option>`+list.map(e=>`<option ${e===v?'selected':''} value="${esc(e)}">${esc(e)}${em[e].length>1?` (${em[e].length})`:''}</option>`).join('');
 const same=MY&&pickA===MY.a&&pickT===MY.t;
 const url=location.origin+location.pathname;
 const tw=MY?`https://twitter.com/intent/tweet?text=${encodeURIComponent(`Dünya Fethi, gün ${G.day}: ${MY.a} → ${MY.t} işgali için oy verdim. Sen kimi seçiyorsun?`)}&url=${encodeURIComponent(url)}`:'';
 P.innerHTML=`<p class="clock">${clock()}</p><h2>Bugün kim kimi işgal etsin?</h2><p class="note">Gün ${G.day}. Haritadan veya listeden seç. Kapanışa kadar oyunu değiştirebilirsin.</p>
 <div class="pick"><label>Saldıran<select id="sA">${opts([...ks].sort((a,b)=>a.localeCompare(b,'tr')),pickA,'Seç…')}</select></label><span class="arr">→</span>
 <label>Hedef<select id="sT" ${pickA?'':'disabled'}>${opts(tg,pickT,pickA?'Komşu seç…':'Önce saldıran')}</select></label></div>
 ${USER?`<button class="btn red wide" id="vote" ${pickA&&pickT&&!same?'':'disabled'}>${MY?(same?'Oyun bu':'Oyumu değiştir'):'Oyumu ver'}</button>`:`<button class="btn red wide" id="login">Oy vermek için Google ile giriş yap</button>`}
 ${MY?`<div class="mine">Oyun: <b>${esc(MY.a)} → ${esc(MY.t)}</b><a class="share" href="${esc(tw)}" target="_blank" rel="noopener">X'te paylaş</a></div>`:''}
 <h3>Gündemdeki işgaller</h3><p class="note">${fmt(tot)} kişi oy verdi.</p>
 ${l.length?`<div class="cand-l">${l.slice(0,15).map(c=>`<div class="c${c.me?' me':''}"><div class="top"><b><i class="sw" style="background:${colOf(c.a)}"></i>${esc(c.a)} → <i class="sw" style="background:${colOf(c.t)}"></i>${esc(c.t)}</b><span>${fmt(c.v)} · %${Math.round(c.v/Math.max(1,tot)*100)}</span></div><div class="bar"><i style="width:${c.v/max*100}%"></i></div>${c.me?'':`<div><button class="btn sm" data-a="${esc(c.a)}" data-t="${esc(c.t)}">Buna oy ver</button></div>`}</div>`).join('')}</div>`:'<p class="note">Bugün henüz oy yok. İlk oyu sen ver.</p>'}`;
}

document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.t&&b.closest('.tabs')){tab=b.dataset.t;render();return}
 if(b.id==='login'){login();return}
 if(b.id==='logout'){sb.auth.signOut();return}
 if(b.dataset.a){vote(b.dataset.a,b.dataset.t);return}
 if(b.id==='vote'&&pickA&&pickT){vote(pickA,pickT);return}
});
document.addEventListener('change',e=>{
 if(e.target.id==='sA'){pickA=e.target.value||null;pickT=null}
 else if(e.target.id==='sT'){pickT=e.target.value||null}
 else return;
 paint();render();
});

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
  if(p.s==='s'){const o=owner(p.n);tip.append(document.createElement('br'),o===p.n?'Bağımsız':o+' topraklarında')}else tip.append(document.createElement('br'),'Oyun dışı bölge');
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

 replayColors();paint();render();
 if(!sb)return;
 const s=await sb.auth.getSession();USER=s.data.session?.user||null;
 sb.auth.onAuthStateChange((ev,sess)=>{const u=sess?.user||null;if((u&&u.id)===(USER&&USER.id))return;USER=u;loadMine().then(()=>{paint();render()})});
 await refresh();
 setInterval(refresh,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 setInterval(()=>{const c=$('.clock');if(c)c.innerHTML=clock()},30000);
}
boot().catch(e=>{$('#hint').textContent='Yüklenemedi: '+e.message});
}
