---
"@drdustinedwards/site-helpers": patch
---

The render scan counts open container directives and refuses more than the depth limit before parsing. A source with thousands of unclosed `:::name` openers took 20 s to parse (each one adds a level every later line is checked against); it now fails in milliseconds with the line number.
