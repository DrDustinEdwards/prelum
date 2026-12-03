---
"@drdustinedwards/site-helpers": patch
---

Peer dependencies are caret ranges from the version tested (mdast-util-to-markdown ^2.2.4, puppeteer ^25.18.1 and the rest), not exact versions. The weekly update moved the dev dependencies only, so a site that took mdast-util-to-markdown 2.2.5 could not refresh its lockfile (npm ERESOLVE) until a hand-made release matched it; the exact-peer test goes with them.
