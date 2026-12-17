# The world of 1453

`world1453.json` (borders) and `adj.json` (neighbors) were built with these scripts:

1. `build.py` (Python, shapely): takes `world_1500.geojson` and `world_1400.geojson` from
   [historical-basemaps](https://github.com/aourednik/historical-basemaps) and the Natural Earth
   50m land polygons, applies 1453 changes (Granada, Burgundy, Milan, Florence, Naples, Serbia,
   Bosnia, Albania, the Morea, Trebizond, Karaman, Wallachia, Moldavia, Novgorod, Kazan, Sweden,
   Chimú and others), renames realms to their 1453 names, clips everything to land, fills coastal
   gaps from the nearest realm and computes land and sea neighbors.
2. `topology.mjs` (topojson-server) turns the GeoJSON into TopoJSON.
3. `simplify.cjs` (topojson-simplify) simplifies, densifies long edges and quantizes it.

Borders are approximate, as on any old map.

## Licenses
- historical-basemaps by André Ourednik and contributors: GPL-3.0. `world1453.json` and
  `adj.json` are derived from it and are distributed under GPL-3.0.
- Natural Earth: public domain.
