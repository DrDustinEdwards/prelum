---
"@drdustinedwards/site-helpers": patch
---

`submitIndexNow` no longer asks api.indexnow.org, which answers 429 to every Worker, and when Yandex and Seznam both answer 429 (a rate limit, seen when pings come in a burst) it waits 2 seconds and tries again, then 6 seconds and once more, before it gives up. An answer that is not a 429 is not waited out. `wait` is an option for tests.
