// Builds world1453-lo.json: a light copy of the map for drawing while the globe moves.
// Every polygon is cleaned and then checked at thousands of globe angles; any that d3's clipping
// would turn into a whole-sphere fill is dropped.
import fs from 'fs';import * as d3 from '/tmp/t/node_modules/d3/src/index.js';import tc from '/tmp/t/node_modules/topojson-client/dist/topojson-client.js';
import {createRequire} from 'module';const require=createRequire(import.meta.url);const ts=require('/tmp/vend/x/ts/package/dist/topojson-simplify.min.js');const clean=require('/tmp/hb/clean.js');
const topo=JSON.parse(fs.readFileSync(process.argv[2]));const q=+process.argv[4];
const p=ts.presimplify(JSON.parse(JSON.stringify(topo)));const s=ts.simplify(p,ts.quantile(p,q));
const F=tc.feature(s,s.objects.countries).features;
const r2=c=>[Math.round(c[0]*100)/100,Math.round(c[1]*100)/100];
const proj=d3.geoOrthographic().scale(100).translate([0,0]).clipAngle(90).precision(.7),path=d3.geoPath(proj);const disk=Math.PI*1e4;
let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;const rots=[];
for(let i=0;i<5000;i++)rots.push([rnd()*360-180,rnd()*180-90,0]);for(let l=-180;l<180;l+=5)for(let f=-85;f<=85;f+=5)rots.push([l,f,0]);
let pts=0,dropped=0;const out=[];
for(const f of F){const g=f.geometry;if(!g)continue;
 const rounded={type:'Feature',properties:{},geometry:{type:g.type,coordinates:g.type==='Polygon'?g.coordinates.map(r=>r.map(r2)):g.coordinates.map(pl=>pl.map(r=>r.map(r2)))}};
 const c=clean(rounded);if(!c.geometry){out.push([]);continue}
 const keep=[];for(const poly of c.geometry.coordinates){const pg={type:'Polygon',coordinates:poly};const ga=d3.geoArea(pg);let ok=ga<2*Math.PI;
  if(ok)for(const r of rots){proj.rotate(r);const A=path.area(pg);if(A>disk*0.2&&A>ga/(2*Math.PI)*disk*2+20){ok=false;break}}
  if(ok){keep.push(poly);pts+=poly.reduce((a,r)=>a+r.length,0)}else dropped++}
 out.push(keep)}
// stored in the same order as world1453.json's countries: one MultiPolygon coordinates array each
fs.writeFileSync(process.argv[3],JSON.stringify(out));
console.log('points',pts,'dropped',dropped,'bytes',fs.statSync(process.argv[3]).size);
