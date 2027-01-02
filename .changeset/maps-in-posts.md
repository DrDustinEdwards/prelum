---
"@drdustinedwards/site-helpers": minor
---

A post can hold a map. `:::map` draws named, numbered places from a CSV block over the author's own streets and water (a
`geojson` block, or `basemap="..."` read by the site's `chartData` loader), with measured `routes`, a scale bar, `units` and an
`extent`. Enarratio's `placeMap` draws it in the site's theme, so one map serves light and dark, and a phone gets its own
drawing. It needs `enarratio` 0.20.0 or later; charts keep working on an older one.
