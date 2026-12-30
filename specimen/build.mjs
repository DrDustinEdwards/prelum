// Builds the specimen site at https://prelum.dustinedwards.info into specimen/dist (or the directory named): one page showing every
// element in specimen/elements as its markdown beside Prelum's output, what a short post becomes in an RSS item and in llms.txt, and
// elements.json, the index Carrel's Insert menu reads. Static files only; the one script is Capsomer's letterhead and theme button,
// served from the site's own origin (no inline script).
//
//   node specimen/build.mjs [outDir]

import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { isMain, walkFiles } from "@dustinedwards/devkit/node";
import { integrityHash } from "@dustinedwards/site-runtime/csp";
import { cloudflareBeaconPinned, searchForAgentsMeta } from "@dustinedwards/site-runtime/page-tags";
import { securityTxt } from "@dustinedwards/site-runtime/security-txt";
import { familyFooterHtml } from "capsomer/behavior/family-footer";
import { letterheadHtml } from "capsomer/behavior/site-header";

import { absoluteUrl, defineHead, headHtml, privateMeta } from "../head.mjs";
import { graph, imageObject, jsonLd, thing, videoObject, website } from "../schema.mjs";
import { llmsDocument } from "../llms.mjs";
import { aiTxt, robotsDocument } from "../robots.mjs";
import { sitemapDocument } from "../sitemap.mjs";
import { RENDER_VERSION } from "../render.mjs";
import { iconLinks, webManifest } from "../icons.mjs";
import { escapeXml } from "../xml.mjs";
import { ACCESSIBILITY_PATH, accessibilityStatement } from "../accessibility.mjs";
import { PAGE_PRELOADS } from "./worker.mjs";
import {
  FAMILY,
  ICON_DIR,
  ORIGIN,
  elementIndex,
  loadElements,
  renderElement,
} from "./specimen.mjs";
import { elementSection, outputsSection, assertUniqueIds } from "./sections.mjs";
import { writeStyles, copyDiagrams, bundle } from "./assets.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const REPO = "https://github.com/DrDustinEdwards/prelum";

/** The IndexNow key, served as /<key>.txt; .github/workflows/ci.yml's indexnow job reads it here to ping IndexNow. Public by design. */
const INDEXNOW_KEY = "32790edc1bac129b5f5c0b174219150c";

/** When security.txt lapses (RFC 9116 asks for under a year); renew it before then. */
const SECURITY_TXT_EXPIRES = "2027-10-26T00:00:00Z";

/** The day the statement was last reviewed: the statement says it, and the sitemap's lastmod for the page. */
const STATEMENT_DATE = "2026-11-01";

/** What devkit-a11y's live run still finds on the specimen, one sentence each, for the statement. */
/** @type {string[]} */
const STATEMENT_LIMITATIONS = [];

/**
 * The family footer (capsomer/family-footer), with Prelum's own part under its thin cerulean stripe.
 * @param {string} version
 */
const footerHtml = (version) =>
  familyFooterHtml({
    site: "prelum",
    statement: ACCESSIBILITY_PATH,
    center: `<div class="cap-family-footer-center">
<div><p class="cap-family-footer-center-name">Prelum</p></div>
<div class="cap-family-footer-columns">
<ul class="cap-family-footer-links"><li><a href="/#contents-name">Every element</a></li><li><a href="/elements.json">elements.json</a></li></ul>
<ul class="cap-family-footer-links"><li><a href="${REPO}">Source, MIT licensed</a></li><li><a href="${REPO}#readme">How to use it</a></li></ul>
</div>
<p class="cap-family-footer-stamp"><span>Release ${escapeXml(version)}</span><span>Render version ${escapeXml(RENDER_VERSION)}</span><span>Styled with Capsomer, charts drawn by Enarratio</span></p>
</div>`,
  });

const HEADER = letterheadHtml({
  name: "Prelum",
  mark: '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M10 7h8a6 6 0 0 1 0 12h-4v6h-4z"/></svg>',
  links: [
    ["/", "Home"],
    ["/#contents-name", "Elements"],
    ["/#outputs", "Outputs"],
  ],
  current: "Home",
});

const ICON_LINKS = iconLinks()
  .map(
    (link) =>
      `<link ${Object.entries(link)
        .map(([name, value]) => `${name}="${value}"`)
        .join(" ")}>`,
  )
  .join("\n");

/** The share card (specimen/static/share-card.png), drawn once at the size every card in the network has. */
const SHARE_CARD = {
  url: "/share-card.png",
  width: 1200,
  height: 630,
  alt: "Prelum, one publishing library for every site: markdown, feeds, sitemaps, llms.txt and search.",
};

const head = defineHead({ origin: ORIGIN, siteName: "Prelum", image: SHARE_CARD, locale: "en_US" });

const SITE_DESCRIPTION =
  "Prelum, the publishing library for Dustin Edwards's sites: markdown to pages, feeds, sitemaps, llms.txt and search.";
const AUTHOR = {
  "@type": "Person",
  "@id": "https://dustinedwards.info/#person",
  name: "Dustin Edwards",
  url: "https://dustinedwards.info",
};
const SITE_GRAPH = [
  website({ origin: ORIGIN, name: "Prelum", description: SITE_DESCRIPTION, publisher: AUTHOR }),
  thing("SoftwareSourceCode", {
    "@id": `${ORIGIN}/#code`,
    name: "Prelum (@drdustinedwards/site-helpers)",
    description:
      "One publishing library for every site: the markdown pipeline, feeds, sitemaps, llms.txt and search.",
    url: `${ORIGIN}/`,
    codeRepository: REPO,
    license: "https://opensource.org/licenses/MIT",
    programmingLanguage: "JavaScript",
    runtimePlatform: ["Node.js", "Cloudflare Workers"],
    author: AUTHOR,
  }),
];

/** The `integrity` of the page's two scripts, from their built bytes. @typedef {{ theme: string, specimen: string }} Scripts */

/** The Web Analytics site token for dustinedwards.info and its subdomains: public, it is in every page's beacon tag. */
const WEB_ANALYTICS_TOKEN = "000167977dd94619889112c24865d522";

/**
 * What Cloudflare added to each page at the edge, written here instead: the Search for Agents lines and the Web
 * Analytics beacon. Every page leaves the Worker with no-transform (specimen/worker.mjs), because either edit dropped
 * the page's ETag and a repeat visit then downloaded the page again.
 */
const EDGE_TAGS = (() => {
  const { crossOrigin, ...beacon } = cloudflareBeaconPinned(WEB_ANALYTICS_TOKEN);
  const attributes = Object.entries({ ...beacon, crossorigin: crossOrigin })
    .map(([name, value]) => `${name}="${escapeXml(value)}"`)
    .join(" ");
  const lines = searchForAgentsMeta(ORIGIN).map(
    ({ name, content }) => `<meta name="${name}" content="${escapeXml(content)}">`,
  );
  return [...lines, `<script ${attributes}></script>`].join("\n");
})();

/**
 * The home page's head comes from Prelum's own headTags, card included, with its videos and the JSON-LD for its pictures and
 * videos; the 404 page has no address to claim.
 *
 * @param {{ title: string, description: string, body: string, version: string, path?: string, scripts: Scripts,
 *   media?: { videos: import("../head.mjs").HeadVideo[], schema: import("../schema.mjs").SchemaNode[] } }} page
 */
function documentHtml({ title, description, body, version, path, scripts, media }) {
  const tags = path
    ? headHtml([
        ...head({ path, title, fullTitle: true, description, videos: media?.videos }),
        jsonLd(graph([...SITE_GRAPH, ...(media?.schema ?? [])])),
      ])
    : `${headHtml(privateMeta(title))}\n<meta name="description" content="${escapeXml(description)}">`;
  return `<!doctype html>
<html lang="en" data-family="${FAMILY}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="text-scale" content="scale">
${tags}
${ICON_LINKS}
<link rel="stylesheet" href="/site.css">
<link rel="stylesheet" href="/katex/katex.min.css">
<script src="/theme.js" integrity="${scripts.theme}" crossorigin="anonymous"></script>
${EDGE_TAGS}
</head>
<body>
${HEADER}
<div class="cap-page">
${body}
</div>
<footer><div class="cap-page">${footerHtml(version)}</div></footer>
<script type="module" src="/specimen.js" integrity="${scripts.specimen}" crossorigin="anonymous"></script>
</body>
</html>
`;
}

/**
 * @param {string} outDir
 * @returns {Promise<{ version: string, elements: number, files: string[] }>}
 */
export async function buildSpecimen(outDir) {
  const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
  const elements = loadElements();
  /** @type {Awaited<ReturnType<typeof renderElement>>[]} */
  const rendered = [];
  // One page, at most one fetchpriority=high, shared by the elements in page order. The page opens with words and
  // its first picture is thousands of pixels down, so it is taken already: no picture here is the largest paint.
  const priority = { taken: true };
  for (const element of elements) rendered.push(await renderElement(element, priority));

  // Only an earlier build is deleted: a mistyped outDir must not take the working tree with it.
  if (
    existsSync(outDir) &&
    readdirSync(outDir).length > 0 &&
    !existsSync(join(outDir, "elements.json"))
  ) {
    throw new Error(
      `${outDir} is not empty and holds no earlier specimen build; refusing to delete it`,
    );
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  // First, so a build that fails part way leaves a directory the next one may delete.
  writeFileSync(
    join(outDir, "elements.json"),
    `${JSON.stringify(elementIndex(elements, version), null, 2)}\n`,
  );
  cpSync(join(HERE, "static"), outDir, { recursive: true });
  writeFileSync(
    join(outDir, "site.webmanifest"),
    JSON.stringify(
      webManifest({
        name: "Prelum specimen",
        shortName: "Prelum",
        themeColor: "#4f2d7f",
        backgroundColor: "#4f2d7f",
      }),
    ),
  );
  writeStyles(outDir);
  const missing = PAGE_PRELOADS.links.filter(
    ({ href }) => !existsSync(join(outDir, href.slice(1))),
  );
  if (missing.length)
    throw new Error(
      `preloads name files the build did not write: ${missing.map(({ href }) => href).join(", ")}`,
    );
  // The remembered theme before first paint (a plain script in the head), and the letterhead's behavior.
  // Each tag carries its file's sha384 and crossorigin, which Integrity-Policy needs of every script (a classic one included).
  const theme = await bundle("theme.mjs", "iife");
  const specimen = await bundle("specimen.mjs", "esm");
  writeFileSync(join(outDir, "theme.js"), theme);
  writeFileSync(join(outDir, "specimen.js"), specimen);
  /** @type {Scripts} */
  const scripts = { theme: await integrityHash(theme), specimen: await integrityHash(specimen) };
  copyDiagrams(
    outDir,
    rendered.flatMap((r) => r.diagrams),
  );
  // The icons the renders found, at the path the pages name; an empty file is a host with none.
  mkdirSync(join(outDir, "link-icons"));
  for (const name of readdirSync(ICON_DIR)) {
    if (statSync(new URL(name, ICON_DIR)).size > 0)
      copyFileSync(new URL(name, ICON_DIR), join(outDir, "link-icons", name));
  }

  /** @param {number} no @param {string} href @param {string} name @param {string} fact */
  const indexRow = (no, href, name, fact) =>
    `<li><a class="cap-leader-index-link" href="${href}"><span class="cap-leader-index-no">${no}</span><span class="cap-leader-index-name">${escapeXml(name)}</span><span class="cap-leader-index-dots" aria-hidden="true"></span><span class="cap-leader-index-fact">${fact}</span></a></li>`;
  const contents = elements
    .map((e, i) => indexRow(i + 1, `#el-${e.id}`, e.name, e.pack))
    .join("\n");
  const editorialCount = elements.filter((e) => e.pack === "editorial").length;
  const body = `<main id="main" tabindex="-1">
<header class="page-head">
<h1>Prelum specimen</h1>
<dl class="cap-form-boxes" data-variant="readings">
<div class="cap-form-boxes-box"><dt>Release</dt><dd>${escapeXml(version)}</dd></div>
<div class="cap-form-boxes-box"><dt>Render version</dt><dd>${escapeXml(RENDER_VERSION)}</dd></div>
<div class="cap-form-boxes-box"><dt>Elements</dt><dd>${elements.length}</dd></div>
<div class="cap-form-boxes-box"><dt>Editorial pack</dt><dd>${editorialCount}</dd></div>
</dl>
</header>
<nav class="contents" aria-labelledby="contents-name">
<h2 id="contents-name">Elements</h2>
<ol class="cap-leader-index">
${contents}
${indexRow(elements.length + 1, "#outputs", "One source, three outputs", "page, feed, llms.txt")}
</ol>
</nav>
${elements.map((e, i) => elementSection(e, rendered[i]?.html ?? "", i + 1)).join("\n")}
${await outputsSection(version, elements.length + 1, priority)}
</main>`;
  // What a site does with a render's images and videos: an ImageObject for each picture with known rights, a VideoObject and
  // og:video for each video, and every picture in the image sitemap.
  const images = [...new Map(rendered.flatMap((r) => r.images).map((i) => [i.src, i])).values()];
  const videos = rendered.flatMap((r) => r.videos).filter((v) => v.kind === "file");
  const media = {
    videos: videos.map((v) => ({ url: v.url, width: v.width, height: v.height })),
    schema: [
      ...images
        .map((i) =>
          imageObject({
            ...i,
            url: absoluteUrl(ORIGIN, i.src),
            creator: { name: "Dustin Edwards" },
            license: "https://creativecommons.org/publicdomain/zero/1.0/",
            acquireLicensePage: "https://dustinedwards.info/contact",
          }),
        )
        .filter((node) => node !== null),
      ...videos.map((v) =>
        videoObject({
          name: v.title,
          description: `${v.title}. A short sample clip that shows how Prelum renders a video.`,
          thumbnailUrl: absoluteUrl(ORIGIN, v.poster ?? ""),
          uploadDate: "2026-10-31",
          contentUrl: absoluteUrl(ORIGIN, v.url),
          width: v.width,
          height: v.height,
        }),
      ),
    ],
  };
  const index = documentHtml({
    title: "Prelum specimen",
    description: `Every element Prelum ${version} renders from markdown, with its source, in both themes.`,
    path: "/",
    body,
    version,
    scripts,
    media,
  });
  assertUniqueIds(index);
  writeFileSync(join(outDir, "index.html"), index);

  writeFileSync(
    join(outDir, "404.html"),
    documentHtml({
      title: "Not found: Prelum specimen",
      description: "There is no page at this address.",
      body: `<main id="main" tabindex="-1">\n<h1>Not found</h1>\n<p><a href="/">Prelum specimen</a></p>\n</main>`,
      version,
      scripts,
    }),
  );

  // The accessibility statement: Prelum's own, with this site's facts and the open findings of
  // devkit-a11y's last run.
  const statement = accessibilityStatement({
    siteName: "The Prelum specimen",
    contact: {
      href: "https://dustinedwards.info/contact",
      label: "the contact page on dustinedwards.info",
    },
    date: STATEMENT_DATE,
    capsomer: true,
    links: "marked",
    limitations: STATEMENT_LIMITATIONS,
  });
  writeFileSync(
    join(outDir, "accessibility.html"),
    documentHtml({
      title: statement.title,
      description: statement.description,
      path: ACCESSIBILITY_PATH,
      body: `<main id="main" tabindex="-1">\n<header class="page-head">\n<h1>${escapeXml(statement.title)}</h1>\n</header>\n<div class="prose statement">\n${statement.html}\n</div>\n</main>`,
      version,
      scripts,
    }),
  );

  // security.txt (site-runtime), the IndexNow key file, and a sitemap of the one page, which the deploy hands to
  // prelum-indexnow.
  mkdirSync(join(outDir, ".well-known"), { recursive: true });
  writeFileSync(
    join(outDir, ".well-known", "security.txt"),
    securityTxt({
      origin: ORIGIN,
      contact: "security@dustinedwards.info",
      expires: SECURITY_TXT_EXPIRES,
    }),
  );
  writeFileSync(join(outDir, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);
  // The page changes with each release, so its lastmod is the date the CHANGELOG last changed (a release writes its
  // entry; Changesets' headings carry no date).
  const released = execFileSync("git", ["log", "-1", "--format=%cs", "--", "CHANGELOG.md"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
  writeFileSync(
    join(outDir, "sitemap.xml"),
    sitemapDocument([
      {
        loc: `${ORIGIN}/`,
        lastmod: released,
        images: images.map((i) => absoluteUrl(ORIGIN, i.src)),
      },
      { loc: `${ORIGIN}${ACCESSIBILITY_PATH}`, lastmod: STATEMENT_DATE },
    ]),
  );
  // robots.txt and ai.txt (the network's bot policy, Content-Signal and the sitemap) and llms.txt; llms-full.txt and the
  // page's Markdown copy are written from the built page by prelum-markdown (`npm run specimen`).
  writeFileSync(
    join(outDir, "robots.txt"),
    robotsDocument({
      origin: ORIGIN,
      notes: [`AI usage policy: ${ORIGIN}/ai.txt`, `LLM guide: ${ORIGIN}/llms.txt`],
    }),
  );
  writeFileSync(
    join(outDir, "ai.txt"),
    aiTxt({ origin: ORIGIN, name: "Prelum", contact: "contact@dustinedwards.info" }),
  );
  writeFileSync(
    join(outDir, "llms.txt"),
    llmsDocument({
      title: "Prelum",
      summary: SITE_DESCRIPTION,
      intro: [
        [
          `- Specimen: ${ORIGIN}/ (every element Prelum renders from markdown, its source beside its output)`,
          `- Element index: ${ORIGIN}/elements.json`,
          `- Install: \`npm install github:DrDustinEdwards/prelum#v${version}\``,
          `- Code: ${REPO}`,
          "- Author: Dustin Edwards, https://dustinedwards.info",
        ].join("\n"),
      ],
      sections: [
        {
          heading: "Documentation",
          links: [
            {
              title: "README",
              url: `${REPO}#readme`,
              description: "every module, what it exports and how a site uses it",
            },
            {
              title: "Changelog",
              url: `${REPO}/blob/main/CHANGELOG.md`,
              description: "every release",
            },
            {
              title: "Specimen",
              url: `${ORIGIN}/`,
              description: "the rendered elements, in both themes",
            },
          ],
        },
      ],
    }),
  );

  const files = walkFiles(outDir).map((path) => relative(outDir, path));
  return { version, elements: elements.length, files: files.sort() };
}

if (isMain(import.meta.url)) {
  const outDir = process.argv[2] ?? join(HERE, "dist");
  const result = await buildSpecimen(outDir);
  console.log(
    `specimen: ${result.elements} elements, Prelum ${result.version}, ${result.files.length} files in ${relative(process.cwd(), outDir) || "."}`,
  );
}
