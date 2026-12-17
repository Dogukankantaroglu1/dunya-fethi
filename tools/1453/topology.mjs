import fs from 'fs';import {createRequire} from 'module';const require=createRequire(import.meta.url);
import * as d3 from '/tmp/t/node_modules/d3/src/index.js';
const ts=require('/tmp/hb/topojson-server-3.0.1/package/dist/topojson-server.min.js');
const fc=JSON.parse(fs.readFileSync('out/w1453.geojson'));let fixed=0;
for(const f of fc.features){f.geometry.coordinates=f.geometry.coordinates.map(p=>{if(d3.geoArea({type:'Polygon',coordinates:p})>2*Math.PI){fixed++;return p.map(r=>r.slice().reverse())}return p})}
console.log('fixed',fixed);
fs.writeFileSync('out/world1453.raw.json',JSON.stringify(ts.topology({countries:fc},1e5)));
