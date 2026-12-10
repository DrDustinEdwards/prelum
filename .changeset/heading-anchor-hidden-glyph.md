---
"@drdustinedwards/site-helpers": patch
---

The heading anchor's `#` is wrapped in `<span aria-hidden="true">`, so the link's accessible name is its `aria-label` ("Link to section: ...") alone and no longer contradicts visible text (WCAG 2.5.3 Label in Name; axe `label-content-name-mismatch`). `RENDER_VERSION` is 28, so a site re-renders its stored HTML.
