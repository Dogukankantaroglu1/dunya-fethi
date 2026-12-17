# Builds the c. 1453 world: historical-basemaps (world_1500 + world_1400, GPL-3.0) clipped to
# Natural Earth 50m land, with 1453-specific carve-outs, renames and merges.
import json, math, sys
from shapely.geometry import shape, box, Polygon, MultiPolygon, mapping
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from shapely import make_valid
from shapely.strtree import STRtree
from shapely.geometry import Point
from shapely import affinity
def blob(x,y,r,sx=1):
    return affinity.scale(Point(x,y).buffer(r,32),xfact=sx/math.cos(math.radians(y)),yfact=1)
import os
D=os.environ.get('SRC','./')
def load(y):
    g={}
    for f in json.load(open(f'{D}world_{y}.geojson'))['features']:
        n=f['properties'].get('NAME') or '?'
        g.setdefault(n,[]).append(make_valid(shape(f['geometry'])).buffer(0))
    return {k:unary_union(v) for k,v in g.items()}
A=load(1500); B=load(1400)
land=unary_union([make_valid(shape(f['geometry'])).buffer(0) for f in json.load(open(D+'ne50land.geojson'))['features']])
land=land.difference(box(-180,-90,180,-60))  # no Antarctica
del A['?']
merge={'Bijapur':'Bahmani Sultanate','Bidar':'Bahmani Sultanate','Ahmadnagar':'Bahmani Sultanate','Golkonda':'Bahmani Sultanate',
 'Funj':'Alwa','Novgorod-Seversky':'Poland-Lithuania'}
T={}
for n,g in A.items():
    k=merge.get(n,n); T[k]=unary_union([T[k],g]) if k in T else g
def carve(name,geom,into=None):
    geom=geom.buffer(0)
    for k in list(T):
        if k!=name: T[k]=T[k].difference(geom)
    T[name]=unary_union([T[name],geom]) if name in T else geom
HRE=T['Holy Roman Empire']
norway=Polygon([(3,57),(11.9,58.9),(12.3,61),(12.1,62.5),(14.4,63.6),(15.8,66),(18.2,68.4),(20.6,69.1),(25,68.6),(29,69.6),(32,70.5),(32,72),(3,72)])
carve('Granada',B['Granada'])
carve('Novgorod Republic',B['Novgorod'].intersection(box(20,57.2,70,72)))
carve('Bosnia',B['Bosnia'].intersection(box(10,40,19.25,47)))
carve('Serbian Despotate',B['Bosnia'].intersection(box(19.25,40,25,47)))
carve('Wallachia',B['Principality of Wallachia'])
carve('Moldavia',B['Moldova'])
carve('Albania',B['Byzantine Empire'].intersection(box(19,39.6,20.8,42.3)))
carve('Despotate of the Morea',B['Byzantine Empire'].intersection(box(21,36.3,23.6,38.35)))
carve('Empire of Trebizond',B['Trebizond'])
carve('Karaman',T['Ottoman Empire'].intersection(Polygon([(31.3,36.6),(32.0,36.5),(33.5,36.1),(34.6,36.7),(35.1,37.4),(34.9,38.4),(34.0,38.9),(32.9,39.0),(32.0,38.6),(31.4,37.9)])))
carve('Kingdom of Naples',T['Aragón'].intersection(unary_union([box(13.2,38.4,18.6,42.2),box(15.68,37.8,17.2,38.4)])))
carve('Duchy of Milan',HRE.intersection(Polygon([(8.5,46.4),(9.2,46.5),(9.6,46.1),(9.55,45.5),(10.1,45.0),(10.3,44.6),(9.6,44.5),(9.0,44.7),(8.6,44.9),(8.3,45.5),(8.4,46.0)])))
carve('Republic of Florence',HRE.intersection(Polygon([(10.3,43.9),(10.6,44.25),(11.3,44.2),(11.9,44.0),(12.2,43.75),(11.9,43.4),(11.5,43.3),(11.0,43.3),(10.5,43.2),(10.3,43.5)])))
carve('Burgundian State',unary_union([T['Holy Roman Empire'],T['France']]).intersection(unary_union([Polygon([(1.6,50.2),(1.6,50.9),(2.5,51.1),(3.5,51.45),(4.2,52.0),(4.7,52.95),(5.3,52.6),(5.4,52.2),(5.2,51.8),(5.9,51.75),(6.0,51.3),(5.9,50.75),(6.3,50.3),(6.5,49.9),(6.4,49.45),(5.8,49.4),(5.3,49.6),(4.8,49.9),(4.2,49.95),(3.2,49.75),(2.3,49.75)]),Polygon([(3.9,47.9),(4.6,48.1),(5.5,47.9),(6.4,47.9),(6.9,47.5),(6.4,46.9),(6.0,46.4),(5.3,46.3),(4.8,46.2),(4.3,46.5),(4.0,47.0),(3.8,47.5)])])))
carve('Gaelic Ireland',T['England'].intersection(box(-11,51.3,-5.4,55.5)))
kal=T.pop('Kalmar Union')
T['Denmark-Norway']=unary_union([T['Denmark-Norway'],kal.intersection(norway),kal.difference(box(4,54,40,72))])
denmark=unary_union([box(7,54,12.75,57.9),box(12.3,55.2,14.6,56.6),box(14.6,54.9,15.3,55.4)])
T['Denmark-Norway']=unary_union([T['Denmark-Norway'],kal.intersection(denmark)])
T['Sweden']=kal.intersection(box(4,54,40,72)).difference(norway).difference(denmark)
carve('Kazan Khanate',T['Golden Horde'].intersection(Polygon([(46.0,54.4),(48.0,53.9),(51.0,54.0),(53.5,54.6),(54.5,56.0),(53.5,57.8),(50.5,58.2),(48.0,57.5),(46.3,56.4)])))
carve('Chimú',B['Chimú Empire'])
carve('Venice',land.intersection(box(23.4,34.8,26.4,35.7)))
ren={'Castille':'Castile','Aragón':'Aragon','Imperial Hungary':'Hungary','Ming Chinese Empire':'Ming China','Korea':'Joseon Korea','Japan':'Ashikaga Japan',
 'Ainus':'Ainu','Chagatai Khanate':'Moghulistan','White Horde':'Uzbek Khanate','Golden Horde':'Great Horde','Timurid Emirates':'Timurid Empire',
 'Emirate of the White Sheep Turks':'Qara Qoyunlu','Mamluke Sultanate':'Mamluk Sultanate','Hafsid Caliphate':'Hafsid Tunis','Zayyanid Caliphate':'Kingdom of Tlemcen',
 'Wattasid Caliphate':'Marinid Morocco','Mali':'Mali Empire','Kanem-Bornu':'Bornu','Akan':'Akan States','Congo':'Kongo','Mwenemutapa':'Mutapa','Adal':'Adal Sultanate',
 'Islamic city-states':'Swahili City-States','Madagascar':'Malagasy Peoples','Sultanate of Delhi':'Delhi Sultanate','Rajastan':'Rajput Kingdoms','Orissa':'Gajapati Kingdom',
 'Bengal':'Bengal Sultanate','Islamic states':'Gujarat Sultanate','Sinhalese kingdoms':'Kingdom of Kotte','Malaysian Islamic states':'Majapahit','Aceh':'Samudera Pasai',
 'Malacca':'Malacca Sultanate','Philippines':'Philippine Chiefdoms','Taiwan':'Formosan Peoples','Cambodia':'Khmer Kingdom','Laos':'Lan Xang','Pegu':'Hanthawaddy',
 'Burmese kingdoms':'Ava Kingdom','Arakan':'Mrauk U','Muscat':'Imamate of Oman','Yemen':'Tahirid Yemen','Arabs':'Bedouin Tribes','Teutonic Knights':'Teutonic Order',
 'Britany':'Brittany','Maya city-states':'Maya City-States','Siberians':'Siberian Peoples','Khoisan':'Khoisan Peoples','Bantu peoples':'Bantu Peoples',
 'Amazon hunter-gatherers':'Amazonian Peoples','Andean hunter-gatherers':'Mapuche','Australian aboriginal hunter-gatherers':'Aboriginal Australia',
 'Caribbean hunter-gatherers':'Caribbean Peoples','Desert hunter-gatherers':'Great Basin Peoples','North American Pacific foraging, hunting and fishing peoples':'Pacific Northwest Peoples',
 'Pampas cultures':'Pampas Peoples','Patagonian shellfish and marine mammal hunters':'Patagonian Peoples','Plain bison hunters':'Plains Peoples',
 'Plateau fichers and hunter gatherers':'Plateau Peoples','Savanna hunter-gatherers':'Guaraní Peoples','Subarctic forest hunter-gatherers':'Subarctic Peoples',
 'Tasmanian hunter-gatherers':'Palawa (Tasmania)','Thule':'Inuit','West African cereal farmers':'Central African Peoples','Polynesians':'Polynesia',
 'Papua New Guinea':'Papuan Peoples','Coqs':'Coos Peoples','Pomo':'California Peoples','Hopi':'Pueblo Peoples','Bella':'Nuxalk','Tlinoit':'Tlingit',
 "Mi'kma'ki":"Mi'kmaq",'Delaware':'Lenape','Athabaskan':'Athabaskan Peoples','Tuʻi Tonga Empire':'Tuʻi Tonga','Merina Kingdom':'Merina','Grand Duchy of Moscow':'Grand Duchy of Moscow'}
T={ren.get(k,k):v for k,v in T.items()}
# clip to land, drop specks
for k in list(T):
    g=T[k].intersection(land)
    T[k]=g
    if g.area<0.02: print('dropped',k,g.area,file=sys.stderr); del T[k]
names=sorted(T); geoms=[T[n] for n in names]
# fill coastal gaps cell by cell with the nearest territory (within 2 degrees)
gap=land.difference(unary_union(geoms)).buffer(0)
tree=STRtree(geoms); add={n:[] for n in names}; rest=[]
for x in range(-180,180):
    for y in range(-60,84):
        c=box(x,y,x+1,y+1)
        p=gap.intersection(c)
        if p.is_empty: continue
        i=tree.nearest(p); d=geoms[i].distance(p)
        if d<2: add[names[i]].append(p)
        else: rest.append(p)
for n in names:
    if add[n]: T[n]=unary_union([T[n]]+add[n]).buffer(0)
# name the large unclaimed regions, then give the rest to the nearest territory (within 8 degrees)
U=unary_union(rest).buffer(0) if rest else None
regions=[('Saharan Tribes',box(-17,14,32,33)),('Tupí Peoples',box(-56,-26,-33,1)),('Chibchan Peoples',box(-92,0,-59,18)),
 ('Chichimeca',box(-118,19,-96,33)),('Mississippian Peoples',box(-101,29,-74,50))]
for nm,bx in regions:
    if U is None: break
    p=U.intersection(bx)
    if p.area>3: T[nm]=p.buffer(0); U=U.difference(bx)
names=sorted(T); geoms=[T[n] for n in names]; tree=STRtree(geoms); add={n:[] for n in names}; rest=[]
if U is not None:
    for x in range(-180,180,2):
        for y in range(-60,84,2):
            p=U.intersection(box(x,y,x+2,y+2))
            if p.is_empty: continue
            i=tree.nearest(p)
            if geoms[i].distance(p)<8: add[names[i]].append(p)
            else: rest.append(p)
    for n in names:
        if add[n]: T[n]=unary_union([T[n]]+add[n]).buffer(0)
unch=unary_union(rest).buffer(0) if rest else None
def cw(g):
    ps=[p for p in (g.geoms if hasattr(g,'geoms') else [g]) if isinstance(p,Polygon) and p.area>1e-6]
    return mapping(MultiPolygon([orient(p,-1.0) for p in ps]))
feats=[{'type':'Feature','properties':{'n':n,'s':'s'},'geometry':cw(T[n])} for n in names]
if unch is not None and not unch.is_empty: feats.append({'type':'Feature','properties':{'n':'Uncharted lands','s':'o'},'geometry':cw(unch)})
json.dump({'type':'FeatureCollection','features':feats},open(D+'out/w1453.geojson','w'))
# adjacency: touching on land
G=[T[n].buffer(0.03) for n in names]; tr=STRtree(G); adj={n:set() for n in names}
for i,n in enumerate(names):
    for j in tr.query(G[i]):
        if j!=i and G[i].intersects(G[j]): adj[n].add(names[j]); adj[names[j]].add(n)
cen={n:T[n].representative_point() for n in names}
def dist(a,b):
    p,q=cen[a],cen[b];la1,la2=math.radians(p.y),math.radians(q.y);dl=math.radians(q.x-p.x)
    return math.acos(max(-1,min(1,math.sin(la1)*math.sin(la2)+math.cos(la1)*math.cos(la2)*math.cos(dl))))
def link(a,b): adj[a].add(b); adj[b].add(a)
for n in names:
    need=3 if len(adj[n])==0 else 1 if len(adj[n])==1 else 0
    for m in sorted([m for m in names if m!=n and m not in adj[n]],key=lambda m:dist(n,m))[:need]: link(n,m)
while True:
    seen={names[0]};st=[names[0]]
    while st:
        for m in adj[st.pop()]:
            if m not in seen: seen.add(m);st.append(m)
    if len(seen)==len(names): break
    a,b=min(((a,b) for a in seen for b in names if b not in seen),key=lambda ab:dist(*ab)); link(a,b)
json.dump({n:sorted(adj[n]) for n in names},open(D+'out/adj.json','w'),ensure_ascii=False)
print(len(names),'states',sum(len(v) for v in adj.values())//2,'links; uncharted area',round(unch.area,1) if unch else 0)
