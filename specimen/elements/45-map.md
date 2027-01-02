---
name: Map
summary: Places from a CSV block over your own streets and water (a geojson block, or basemap="..." read by the site's loader). Optional attributes: routes, units, extent, subtitle, notes, source and source-href, byline.
---
:::map{title="A walk by the canal" alt="Map of three numbered places beside a canal" routes="The garret > The bridge" units="imperial" extent="30.300, 59.924, 30.320, 59.930" source="OpenStreetMap contributors" source-href="https://www.openstreetmap.org/copyright"}
```csv
Place,Longitude,Latitude,Note
The garret,30.311,59.9278,Fifth floor
The bridge,30.3136,59.9258,
The square,30.3183,59.927,Market days
```

```geojson
{"type":"FeatureCollection","features":[
{"type":"Feature","properties":{"name":"Canal","tone":"water"},"geometry":{"type":"LineString","coordinates":[[30.300,59.9245],[30.308,59.9252],[30.3136,59.9258],[30.320,59.9290]]}},
{"type":"Feature","properties":{"name":"Garden Street"},"geometry":{"type":"LineString","coordinates":[[30.301,59.9295],[30.319,59.9262]]}},
{"type":"Feature","properties":{},"geometry":{"type":"MultiLineString","coordinates":[[[30.311,59.924],[30.311,59.930]],[[30.316,59.924],[30.316,59.930]]]}},
{"type":"Feature","properties":{"name":"Park"},"geometry":{"type":"Polygon","coordinates":[[[30.302,59.9262],[30.306,59.9262],[30.306,59.9280],[30.302,59.9280],[30.302,59.9262]]]}}
]}
```

The distance is *as the crow flies*.
:::
