---
"@drdustinedwards/site-helpers": patch
---

The audit commands no longer pass what they could not check. `prelum-chart-audit` opens a page the crawl could not fetch (no answer, 403, 429, or a server error) and reports it as not measured if the browser cannot read it either, and reports D5 as not measured when its second load of a page fails. `prelum-content` counts a 403 or 429 page as not read. `--chart-kb` and `prelum-indexnow --days` refuse a value that is not a number, `prelum-indexnow` warns when the sitemap file is missing, and `prelum-markdown` and `prelum-lastmod` fail on a file they cannot read.
