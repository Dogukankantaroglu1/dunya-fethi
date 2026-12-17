const fs=require('fs');const ts=require('/tmp/vend/x/ts/package/dist/topojson-simplify.min.js');const tc=require('/tmp/vend/node_modules/topojson-client');
const t=JSON.parse(fs.readFileSync('/tmp/hb/out/world1453.raw.json'));
const p=ts.presimplify(t);let s=ts.simplify(p,ts.quantile(p,+process.argv[2]));
s.arcs=s.arcs.map(a=>{const o=[];a.forEach((q,i)=>{if(i){const r=a[i-1],k=Math.ceil(Math.max(Math.abs(q[0]-r[0]),Math.abs(q[1]-r[1]))/1);if(Math.abs(q[0]-r[0])<180)for(let j=1;j<k;j++)o.push([r[0]+(q[0]-r[0])*j/k,r[1]+(q[1]-r[1])*j/k])}o.push([q[0],q[1]])});return o});
s=tc.quantize(s,5e4);
fs.writeFileSync('/tmp/hb/out/world1453.json',JSON.stringify(s));console.log(s.arcs.reduce((a,b)=>a+b.length,0),'points',fs.statSync('/tmp/hb/out/world1453.json').size,'bytes');
// drop polygons that simplification turned inside out (tiny slivers)
const d3=require('/tmp/t/node_modules/d3-geo');
let dropped=0;for(const g of s.objects.countries.geometries){if(g.type!=='MultiPolygon')continue;
 g.arcs=g.arcs.filter(pa=>{const f=tc.feature(s,{type:'Polygon',arcs:pa});const bad=d3.geoArea(f)>2*Math.PI;if(bad)dropped++;return !bad})}
fs.writeFileSync('/tmp/hb/out/world1453.json',JSON.stringify(s));console.log('dropped',dropped);
