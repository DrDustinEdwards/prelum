---
"@drdustinedwards/site-helpers": patch
---

`headTags` and `defineHead` use a page's `canonical` only when it is an absolute `http:` or `https:` URL with no user name or password. A protocol-relative value such as `//other.example/x`, a path or another scheme is ignored and the canonical is `origin` + `path`, in the canonical link, `og:url` and the JSON-LD address. `canonicalUrl` is exported. `package.json` gains `engines` (`node >=24.14.1`, `npm >=11`).
