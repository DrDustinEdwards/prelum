---
"@drdustinedwards/site-helpers": patch
---

A `:::map` fills its column: its frame is marked `data-keep-shape="fill"` with `--cap-narrow-ratio`, which Capsomer's chart frame (3.3.3) reads. A dot chart's frame is unchanged. `RENDER_VERSION` is 32, since a map's stored HTML changes.
