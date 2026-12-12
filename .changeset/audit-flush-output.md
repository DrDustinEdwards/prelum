---
"@drdustinedwards/site-helpers": patch
---

`prelum-audit`, `prelum-content` and `prelum-chart-audit` no longer cut their report short when read through a pipe. They exited with `process.exit` while the pipe still held unread output, so a large site's report stopped mid-list with no summary line, and devkit-live read it as "exit 1 with no error line" and called the check unmeasured.
