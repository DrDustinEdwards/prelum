---
"@drdustinedwards/site-helpers": patch
---

`aiTxt` and `robotsDocument` put every name, contact, policy line, path, sitemap and note on one line, so text from a site's content can no longer start a directive such as `Disallow: /`. `absolutizeUrls` and `robotsAllows` run in linear time on an unterminated tag or a rule full of stars; `robotsAllows` no longer builds a regular expression from the rule.
