---
"@drdustinedwards/site-helpers": patch
---

`markdownCopies` no longer caches an llms-full.txt that was built while a part of it answered 5xx or 429 (it is sent `no-store`), and leaves out a page whose `X-Robots-Tag` says noindex. `crawlSite` gives each request 30 seconds and returns `truncated` and `failedSitemaps`, and `prelum-audit` reports both as not measured. A field written into an empty frontmatter header keeps the closing `---` on its own line. `standardFiles` sends the web manifest and the IndexNow key file `no-store` on a preview. An empty feed `guid` falls back to the link in Atom and JSON Feed, as in RSS.
