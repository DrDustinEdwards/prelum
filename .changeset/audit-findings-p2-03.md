---
"@drdustinedwards/site-helpers": patch
---

`rerenderEach` carries on when `onError` itself throws, and logs that error. `slugify` cuts a single word longer than `max` at `max`, not one character short. `chartBlock` keeps data rows that start with three backticks, using a longer fence, and `imagesWithoutAlt` reads that fence. A specimen build that fails part way can be run again.
