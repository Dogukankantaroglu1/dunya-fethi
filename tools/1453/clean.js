// Removes degenerate rings (repeated points, spikes, zero area) that make d3's globe clipping
// paint the whole sphere at some angles.
function cleanFeature(f){
 const g=f.geometry;if(!g||(g.type!=='Polygon'&&g.type!=='MultiPolygon'))return f;
 const same=(a,b)=>Math.abs(a[0]-b[0])<1e-9&&Math.abs(a[1]-b[1])<1e-9;
 const ring=r=>{let p=r.slice(0,-1).filter((q,i,a)=>!same(q,a[(i+a.length-1)%a.length]));
  for(let ch=true;ch&&p.length>2;){ch=false;for(let i=0;i<p.length;i++){const a=p[(i+p.length-1)%p.length],c=p[(i+1)%p.length];if(same(a,c)){p.splice(i,1);p=p.filter((q,j,b)=>!same(q,b[(j+b.length-1)%b.length]));ch=true;break}}}
  if(p.length<3)return null;let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1]}
  return Math.abs(s/2)<1e-6?null:[...p,p[0]]};
 const polys=(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(pl=>{const o=ring(pl[0]);if(!o)return null;return [o,...pl.slice(1).map(ring).filter(Boolean)]}).filter(Boolean);
 return {type:'Feature',properties:f.properties,geometry:polys.length?{type:'MultiPolygon',coordinates:polys}:null};
}
if(typeof module!=='undefined')module.exports=cleanFeature;
