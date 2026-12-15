import * as d3 from '/tmp/t/node_modules/d3/src/index.js';
import tc from '/tmp/t/node_modules/topojson-client/dist/topojson-client.js';
import fs from 'fs';
const [,,src,outJson,outSql]=process.argv;
const topo=JSON.parse(fs.readFileSync(src));const geoms=topo.objects.countries;
const feats=tc.feature(topo,geoms).features;const nb=tc.neighbors(geoms.geometries);
const byN={};feats.forEach((f,i)=>{byN[f.properties.n]=f;f.i=i});
const play=feats.filter(f=>f.properties.s==='s').map(f=>f.properties.n);const P=new Set(play);
const adj={};for(const n of play)adj[n]=new Set(nb[byN[n].i].map(j=>feats[j].properties.n).filter(m=>P.has(m)));
const cen={};for(const n of play)cen[n]=d3.geoCentroid(byN[n]);
const link=(a,b)=>{adj[a].add(b);adj[b].add(a)};
const near=(n,ex)=>play.filter(m=>m!==n&&!ex.has(m)).sort((a,b)=>d3.geoDistance(cen[n],cen[a])-d3.geoDistance(cen[n],cen[b]));
for(const n of play){const c=adj[n].size;const need=c===0?3:c===1?1:0;near(n,adj[n]).slice(0,need).forEach(m=>link(n,m))}
for(;;){const seen=new Set([play[0]]),st=[play[0]];while(st.length)for(const m of adj[st.pop()])if(!seen.has(m)){seen.add(m);st.push(m)}
 if(seen.size===play.length)break;let best=null;for(const a of seen)for(const b of play)if(!seen.has(b)){const d=d3.geoDistance(cen[a],cen[b]);if(!best||d<best[2])best=[a,b,d]}link(best[0],best[1])}
const out={};for(const n of play)out[n]=[...adj[n]].sort();
fs.writeFileSync(outJson,JSON.stringify(out));
const q=s=>"'"+s.replace(/'/g,"''")+"'";
let sql='-- Otomatik üretildi: ülkeler ve komşuluklar\ninsert into public.owners(t,emp) values\n'+play.map(n=>`(${q(n)},${q(n)})`).join(',\n')+';\n';
const pairs=[];for(const n of play)for(const m of out[n])pairs.push(`(${q(n)},${q(m)})`);
sql+='insert into public.adj(a,b) values\n'+pairs.join(',\n')+';\n';
fs.writeFileSync(outSql,sql);
console.log(play.length,'ülke',pairs.length,'bağlantı');
