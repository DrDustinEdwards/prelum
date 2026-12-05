---
"@drdustinedwards/site-helpers": patch
---

`prelum-chart-audit` no longer reports B2 ("no SVG with scripts off") on a table chart: Enarratio's `tableChart` is drawn as its table, so there is no SVG to find, and the table is judged by B30, B28 and the rest. A planted-mistake test now has a clean table chart.
