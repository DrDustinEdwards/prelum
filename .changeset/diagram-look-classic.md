---
"@drdustinedwards/site-helpers": patch
---

`drawDiagrams` names Mermaid's classic look instead of relying on its default. With the installed Mermaid the default is "neo", which adds a drop-shadow filter to a sequence diagram with a fixed `#FFFFFF` flood color; the color audit refused that drawing when the palette lacked it, so a site that drew diagrams at deploy failed the deploy on any post carrying a sequence diagram it had not drawn before.
