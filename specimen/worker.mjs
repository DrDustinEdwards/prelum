// The specimen's Worker: site-runtime's staticSite (the family's one front door for static sites) with the specimen's headers from
// its registry entry (@dustinedwards/site-runtime/sites, prelum) and the TDMRep header on top. cloudflare.config.ts runs it first for
// every path but the fonts, KaTeX, images and diagrams, which the asset server answers with the `_headers` rules `npm run specimen`
// writes from the same entry. site-runtime is a devDependency: the published library never imports this file. Prelum's
// serveMarkdownCopies wraps it, so the page's Markdown copy answers.

import { preloads } from "@dustinedwards/site-runtime/preload";
import { prelum } from "@dustinedwards/site-runtime/sites";
import { staticSite } from "@dustinedwards/site-runtime/static-site";
import { serveMarkdownCopies } from "../llms.mjs";
import { TDM_RESERVATION_HEADERS } from "../robots.mjs";

/**
 * What every page blocks on or paints first, sent as a preload Link (and so as Early Hints): the one stylesheet, the
 * headings' Inter and the prose's Source Serif 4. specimen/build.mjs refuses a build that lacks one of them.
 */
export const PAGE_PRELOADS = preloads([
  { href: "/site.css", as: "style" },
  { href: "/fonts/inter-latin-wght-normal.woff2", as: "font", type: "font/woff2" },
  { href: "/fonts/source-serif-4-latin-core-normal.woff2", as: "font", type: "font/woff2" },
]);

const site = staticSite({
  site: prelum,
  siteName: "Prelum",
  headers: TDM_RESERVATION_HEADERS,
  preload: PAGE_PRELOADS.header,
  // Every page leaves with no-transform, so the edge edits none and each keeps its ETag; the build writes the Web
  // Analytics beacon and the Search for Agents lines into the pages itself (specimen/build.mjs).
  untransformedPages: true,
});

// The page's Markdown copy (/index.md, or Accept: text/markdown), which `npm run specimen` writes with prelum-markdown
// beside llms-full.txt.
export default { fetch: serveMarkdownCopies(site.fetch, { origin: prelum.origin }) };
