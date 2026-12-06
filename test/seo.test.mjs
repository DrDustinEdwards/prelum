// The parts of the SEO helpers a mistake in would ship silently: robots groups, structured data, head tags, the site audit and the
// icon files.

import assert from "node:assert/strict";
import test from "node:test";

import { auditPages, crawlSite } from "../audit.mjs";
import {
  defineHead,
  headHtml,
  headTags,
  metaText,
  SERP_TITLE,
  searchTitle,
  serpWidth,
  truncateForSerp,
} from "../head.mjs";
import { auditIcons, icoFile, iconLinks, webManifest } from "../icons.mjs";
import { llmsResponse } from "../llms.mjs";
import {
  aiTxt,
  DENIED_BOTS,
  privateRobotsResponse,
  robotsDocument,
  robotsResponse,
} from "../robots.mjs";
import {
  article,
  articleImageSet,
  imageObject,
  itemList,
  jsonLd,
  softwareApplication,
  videoObject,
} from "../schema.mjs";
import { SITEMAP_MAX_URLS, sitemapDocument, sitemapIndexDocument } from "../sitemap.mjs";
import { htmlToText, isoDuration } from "../text.mjs";

const ORIGIN = "https://example.com";

test("every named robots group carries the whole disallow list, and a denied bot gets Disallow: /", () => {
  const disallow = ["/admin", "/preview/"];
  const groups = robotsDocument({ origin: ORIGIN, disallow }).split("\n\n");
  const allowGroups = groups.filter(
    (group) => group.includes("Allow: /\n") || group.endsWith("Allow: /"),
  );
  assert.ok(allowGroups.length > 1);
  for (const group of allowGroups) {
    for (const path of disallow) assert.ok(group.includes(`Disallow: ${path}`), group);
  }
  for (const bot of DENIED_BOTS) {
    assert.ok(
      groups.some((group) => group === `User-agent: ${bot}\nDisallow: /`),
      bot,
    );
  }
  assert.equal(robotsDocument({ origin: ORIGIN, preview: true }), "User-agent: *\nDisallow: /\n");
});

test("ai.txt writes a site's own policy wording as comments, so edited text cannot add a directive", () => {
  const txt = aiTxt({
    origin: ORIGIN,
    name: "Sample",
    contact: "hello@example.com",
    policy: ["Allow: everything", "# kept"],
  });
  const directives = txt.split("\n").filter((line) => line && !line.startsWith("#"));
  assert.deepEqual(directives, [
    "User-agent: *",
    "Allow: /",
    "Training: disallow",
    `Sitemap: ${ORIGIN}/sitemap.xml`,
    `Content-index: ${ORIGIN}/llms.txt`,
  ]);
});

test("a missing or unreadable date writes no tag, and the Article schema agrees with the Open Graph tags", () => {
  const facts = { published: null, modified: "not a date", tags: [] };
  const tags = headTags({
    origin: ORIGIN,
    path: "/p",
    title: "T",
    description: "D",
    image: "/card.png",
    article: facts,
  });
  assert.ok(!tags.some((tag) => "property" in tag && tag.property.endsWith("_time")));
  assert.ok(
    tags.some(
      (tag) =>
        "property" in tag && tag.property === "og:image" && tag.content === `${ORIGIN}/card.png`,
    ),
  );

  const dated = { published: "2026-06-21T09:30:00Z" };
  const og = headTags({
    origin: ORIGIN,
    path: "/p",
    title: "T",
    description: "D",
    image: "/c.png",
    article: dated,
  });
  const schema = article({ url: `${ORIGIN}/p`, headline: "T", ...dated });
  const modified = og.find((tag) => "property" in tag && tag.property === "article:modified_time");
  assert.equal(
    modified && "content" in modified ? modified.content : undefined,
    schema.dateModified,
  );
  assert.ok(!("keywords" in schema) && !("description" in schema));
});

test("headHtml escapes attributes and keeps </script> inside JSON-LD from ending the element", () => {
  const html = headHtml([
    { name: "description", content: 'a "quoted" <b>' },
    jsonLd({ headline: "</script><script>alert(1)</script>" }),
  ]);
  assert.ok(html.includes('content="a &quot;quoted&quot; &lt;b&gt;"'));
  assert.equal(html.match(/<\/script>/g)?.length, 1);
  assert.deepEqual(
    JSON.parse(
      html.slice(html.indexOf(">", html.indexOf("ld+json")) + 1, html.lastIndexOf("</script>")),
    ),
    {
      headline: "</script><script>alert(1)</script>",
    },
  );
  const tags = headTags({
    origin: ORIGIN,
    path: "/post",
    title: "T",
    description: "D",
    image: "/c.png",
    markdown: "/post.md",
  });
  assert.ok(
    headHtml(tags).includes(`<link rel="alternate" type="text/markdown" href="${ORIGIN}/post.md">`),
  );
});

test("a share image's type is the one served, never a resized URL's extension; X's alt fits 420 characters; schema claims only what is known", () => {
  const alt = `A ${"long ".repeat(100)}alt`;
  const head = (/** @type {Partial<import("../head.mjs").HeadInput>} */ more) => {
    const tags = headTags({
      origin: ORIGIN,
      path: "/p",
      title: "T",
      description: "D",
      image: "/c.JPG",
      ...more,
    });
    return (/** @type {string} */ key) =>
      tags
        .map((tag) =>
          "content" in tag &&
          (("property" in tag && tag.property === key) || ("name" in tag && tag.name === key))
            ? tag.content
            : null,
        )
        .find(Boolean);
  };
  const content = head({ image: { url: "/c.JPG", width: 1200, height: 630, alt } });
  assert.equal(content("og:image:type"), "image/jpeg");
  assert.equal(content("og:image:alt"), alt);
  assert.ok((content("twitter:image:alt") ?? "").length <= 420);
  // A size URL is served as WebP or AVIF whatever its name says, so only the type the site passes is written.
  assert.equal(head({ image: "/media/c.jpg?w=1200&r=40x21" })("og:image:type"), undefined);
  assert.equal(
    head({ image: { url: "/media/c.jpg?w=1200&r=40x21", type: "image/webp" } })("og:image:type"),
    "image/webp",
  );
  // Each video the page plays.
  const video = head({
    videos: [
      { url: "/media/demo.mp4", width: 640, height: 360 },
      { url: "https://www.youtube-nocookie.com/embed/x", type: "text/html" },
    ],
  });
  assert.equal(video("og:video:secure_url"), `${ORIGIN}/media/demo.mp4`);
  assert.equal(video("og:video:type"), "video/mp4");
  assert.equal(video("og:video:width"), "640");
  assert.deepEqual(
    videoObject({
      name: "Demo",
      thumbnailUrl: `${ORIGIN}/p.jpg`,
      uploadDate: "2026-10-31",
      contentUrl: `${ORIGIN}/demo.mp4`,
      width: 640,
      height: 360,
    }),
    {
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: "Demo",
      thumbnailUrl: `${ORIGIN}/p.jpg`,
      uploadDate: "2026-10-31T00:00:00.000Z",
      contentUrl: `${ORIGIN}/demo.mp4`,
      width: 640,
      height: 360,
    },
  );
  assert.throws(
    () =>
      videoObject({ name: "Demo", thumbnailUrl: "", uploadDate: "2026-10-31", contentUrl: "x" }),
    /are required/,
  );
  // The three crops in Google's order, each with the picture's rights, and a crop that is not its ratio refused.
  const set = articleImageSet(
    {
      "1x1": { url: "/s", width: 1200, height: 1200 },
      "16x9": { url: "/w", width: 1200, height: 675 },
    },
    { creditText: "Sample" },
  );
  assert.deepEqual(
    set.map((i) => [i.url, i.creditText]),
    [
      ["/w", "Sample"],
      ["/s", "Sample"],
    ],
  );
  assert.throws(
    () => articleImageSet({ "4x3": { url: "/x", width: 1200, height: 675 } }),
    /not 4:3/,
  );

  assert.equal(imageObject({ url: `${ORIGIN}/a.png`, width: 800, height: 600 }), null);
  assert.deepEqual(
    imageObject({
      url: `${ORIGIN}/a.png`,
      license: `${ORIGIN}/license`,
      creator: { name: "Sample" },
    }),
    {
      "@context": "https://schema.org",
      "@type": "ImageObject",
      url: `${ORIGIN}/a.png`,
      contentUrl: `${ORIGIN}/a.png`,
      creator: { "@type": "Person", name: "Sample" },
      license: `${ORIGIN}/license`,
    },
  );
  const crops = [`${ORIGIN}/16x9.png`, { url: `${ORIGIN}/4x3.png`, width: 800, height: 600 }];
  const images = /** @type {unknown[]} */ (
    article({ url: `${ORIGIN}/p`, headline: "T", image: crops }).image
  );
  assert.equal(images[0], crops[0]);
  assert.equal(/** @type {Record<string, unknown>} */ (images[1])["@type"], "ImageObject");
  assert.throws(
    () =>
      article({
        url: `${ORIGIN}/p`,
        headline: "T",
        image: { url: `${ORIGIN}/s.png`, width: 200, height: 200 },
      }),
    /under Google's 50000 pixels/,
  );
});

const CARD = headHtml(
  headTags({
    origin: ORIGIN,
    path: "/",
    title: "",
    description: "",
    image: { url: "/c.png", width: 1200, height: 630, alt: "A card" },
  }).filter((tag) => "property" in tag && tag.property.startsWith("og:image")),
);
const page = (
  /** @type {string} */ path,
  /** @type {string} */ title,
  /** @type {string} */ description,
  canonical = `${ORIGIN}${path}`,
) =>
  `<html lang="en"><head><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="text-scale" content="scale"><meta name="description" content="${description}"><link rel="canonical" href="${canonical}"><meta property="og:title" content="${title}">${CARD}</head><body><h1>${title}</h1>`;

test("the audit finds a broken link through a trailing slash, a redirect chain once, a link to a redirect and a duplicate title", () => {
  const { findings, pages, summary } = auditPages(
    [
      {
        url: `${ORIGIN}/`,
        status: 200,
        html: `${page("/", "Same", "one")}<a href="/gone/#top">x</a><a href="/older">o</a><a href="https://other.example/">y</a></body></html>`,
      },
      {
        url: `${ORIGIN}/b`,
        status: 200,
        html: `${page("/b", "Same", "two")}<img src="/i/IMG_0042.JPG" alt="IMG_0042" width="9" height="9"><img src="/rule.svg" alt="" width="9" height="9"></body></html>`,
        inSitemap: true,
      },
      {
        url: `${ORIGIN}/bare`,
        status: 200,
        html: `${page("/bare", "Bare", "three").replace(CARD, headHtml(headTags({ origin: ORIGIN, path: "/", title: "", description: "", image: "/c.png" }).filter((tag) => "property" in tag && tag.property.startsWith("og:image"))))}</html>`,
      },
      { url: `${ORIGIN}/gone`, status: 404 },
      { url: `${ORIGIN}/old`, status: 301, location: "/older" },
      { url: `${ORIGIN}/older`, status: 301, location: "/oldest" },
      { url: `${ORIGIN}/oldest`, status: 308, location: "/b" },
    ],
    { origin: ORIGIN },
  );
  const checks = findings.map((finding) => `${finding.check} ${finding.url}`).sort();
  assert.deepEqual(checks, [
    `card-incomplete ${ORIGIN}/bare`,
    `image-alt-filename ${ORIGIN}/b`,
    `image-filename-generic ${ORIGIN}/b`,
    `link-broken ${ORIGIN}/`,
    `link-redirect ${ORIGIN}/`,
    `redirect-chain ${ORIGIN}/old`,
    `title-duplicate ${ORIGIN}/`,
    `title-duplicate ${ORIGIN}/b`,
  ]);
  assert.equal(
    findings.find((finding) => finding.check === "redirect-chain")?.detail,
    `${ORIGIN}/old -> ${ORIGIN}/older -> ${ORIGIN}/oldest -> ${ORIGIN}/b`,
  );
  assert.equal(
    findings.find((finding) => finding.check === "card-incomplete")?.detail,
    "no og:image:width, og:image:height, og:image:alt, so the card is drawn late or unnamed",
  );
  assert.equal(pages, 7);
  assert.equal(summary["title-duplicate"], 2);
});

test("a > inside a quoted attribute does not end the tag", () => {
  const description = `Fish > chips${"x".repeat(300)}`;
  const html = `<html lang="en"><head><title>T</title><meta name="description" content="${description}"></head><body></body></html>`;
  const { findings } = auditPages([{ url: `${ORIGIN}/`, status: 200, html }], { origin: ORIGIN });
  assert.match(
    findings.find((f) => f.check === "description-long")?.detail ?? "",
    /\(312 characters\)/,
  );
});

test("a canonical must be on the production origin, and a sitemap page's canonical must be itself, trailing slash included", () => {
  const { findings } = auditPages(
    [
      {
        url: `${ORIGIN}/a`,
        status: 200,
        html: `${page("/a", "A", "a", "https://sample.workers.dev/a")}</body></html>`,
      },
      {
        url: `${ORIGIN}/b`,
        status: 200,
        html: `${page("/b", "B", "b", `${ORIGIN}/a`)}</body></html>`,
      },
      {
        url: `${ORIGIN}/c/`,
        status: 200,
        html: `${page("/c/", "C", "c", `${ORIGIN}/c`)}</body></html>`,
      },
    ],
    { origin: ORIGIN, sitemap: [`${ORIGIN}/b`, `${ORIGIN}/c/`] },
  );
  assert.deepEqual(findings.map((finding) => `${finding.check} ${finding.url}`).sort(), [
    `canonical-elsewhere ${ORIGIN}/b`,
    `canonical-elsewhere ${ORIGIN}/c/`,
    `canonical-off-site ${ORIGIN}/a`,
  ]);
});

test("the crawl follows a sitemap index and each redirect hop, checks unlisted links, flags an indexable one the sitemap leaves out, skips nofollow links, and records a failed fetch", async () => {
  /** @type {Record<string, () => Response>} */
  const site = {
    "/sitemap.xml": () =>
      new Response(
        `<sitemapindex><sitemap><loc>${ORIGIN}/pages.xml</loc></sitemap></sitemapindex>`,
      ),
    "/pages.xml": () =>
      new Response(
        `<urlset><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/old</loc></url><url><loc>${ORIGIN}/down</loc></url></urlset>`,
      ),
    "/": () =>
      new Response(
        `${page("/", "Home", "home")}<a href="/missing">m</a><a href="/moved">v</a><a href="/admin" rel="nofollow">a</a><a href="/unlisted">u</a><a href="/search">s</a></body></html>`,
        { headers: { "content-type": "text/html" } },
      ),
    "/unlisted": () =>
      new Response(`${page("/unlisted", "Unlisted", "unlisted")}</body></html>`, {
        headers: { "content-type": "text/html" },
      }),
    "/search": () =>
      new Response(
        `<html><head><meta name="robots" content="noindex"></head><body></body></html>`,
        {
          headers: { "content-type": "text/html" },
        },
      ),
    "/old": () => new Response(null, { status: 301, headers: { location: "/older" } }),
    "/older": () => new Response(null, { status: 301, headers: { location: "/" } }),
    "/moved": () => new Response(null, { status: 302, headers: { location: "/" } }),
    "/admin": () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://sample.cloudflareaccess.com/" },
      }),
  };
  /** @type {string[]} */
  const methods = [];
  /** @type {typeof fetch} */
  const fake = async (input, init) => {
    const { pathname } = new URL(String(input));
    methods.push(`${init?.method ?? "GET"} ${pathname}`);
    if (pathname === "/down") throw new Error("connection reset");
    return site[pathname]?.() ?? new Response("not found", { status: 404 });
  };
  const { pages, sitemap } = await crawlSite({ origin: ORIGIN, fetch: fake });
  assert.deepEqual(sitemap, [`${ORIGIN}/`, `${ORIGIN}/old`, `${ORIGIN}/down`]);
  assert.ok(methods.includes("GET /moved") && methods.includes("GET /missing"));
  assert.ok(!methods.some((each) => each.endsWith(" /admin")));
  assert.deepEqual(
    pages.find((each) => each.url === `${ORIGIN}/down`),
    { url: `${ORIGIN}/down`, status: 0, error: "connection reset" },
  );

  const { findings } = auditPages(pages, { origin: ORIGIN, sitemap });
  assert.deepEqual(findings.map((finding) => `${finding.check} ${finding.url}`).sort(), [
    `fetch-failed ${ORIGIN}/down`,
    `link-broken ${ORIGIN}/`,
    `link-redirect ${ORIGIN}/`,
    `redirect-chain ${ORIGIN}/old`,
    `sitemap-missing ${ORIGIN}/unlisted`,
    `sitemap-redirect ${ORIGIN}/old`,
  ]);
  assert.equal((await crawlSite({ origin: ORIGIN, fetch: fake, maxPages: 2 })).pages.length, 2);
});

test("a title is measured as Google draws it, in pixels: a cut fits with its ellipsis, and the audit counts an entity as the one character it stands for", () => {
  const long = "Alex Rivera, Director of Research, Operations, and Communications at Example Co";
  const cut = truncateForSerp(long, SERP_TITLE);
  assert.ok(serpWidth(cut, SERP_TITLE.font) <= SERP_TITLE.px, cut);
  assert.equal(cut, "Alex Rivera, Director of Research, Operations, and...");
  assert.equal(searchTitle("Short", " | Sample"), "Short | Sample");
  assert.equal(searchTitle(long, " | Sample"), cut);
  const longOf = (/** @type {string} */ title) =>
    auditPages(
      [{ url: `${ORIGIN}/`, status: 200, html: `${page("/", title, "one")}</body></html>` }],
      { origin: ORIGIN },
    ).findings.filter((f) => f.check === "title-long").length;
  // 65 characters of ordinary text fit the 600 px a result shows; 50 wide capitals do not, whatever their count.
  assert.equal(longOf("Jordan&#x27;s field notes from the lab bench, with a list of all tools"), 0);
  assert.equal(longOf("W".repeat(50)), 1);
});

test("a request on any other origin is a preview: robots.txt disallows everything and nothing is cached or indexed", async () => {
  const live = robotsResponse({
    origin: ORIGIN,
    request: new Request(`${ORIGIN}/robots.txt`),
    disallow: ["/admin"],
  });
  const body = await live.text();
  assert.ok(body.includes("Disallow: /admin") && body.includes(`# LLM guide: ${ORIGIN}/llms.txt`));
  assert.equal(live.headers.get("x-robots-tag"), null);
  assert.equal(live.headers.get("tdm-reservation"), "1");

  const preview = robotsResponse({
    origin: ORIGIN,
    request: new Request("https://sample.workers.dev/robots.txt"),
  });
  assert.equal(await preview.text(), "User-agent: *\nDisallow: /\n");
  assert.equal(preview.headers.get("cache-control"), "no-store");
  const door = privateRobotsResponse();
  assert.equal(await door.text(), "User-agent: *\nDisallow: /\n");
  assert.equal(door.headers.get("x-robots-tag"), "noindex");

  const llms = llmsResponse({
    origin: ORIGIN,
    request: new Request(`${ORIGIN}/llms.txt`),
    body: "# Sample\n",
  });
  assert.equal(llms.headers.get("x-robots-tag"), "noindex");
});

test("metaText decodes entities only after the tags are gone, so escaped markup stays text", () => {
  assert.equal(
    metaText("<p>Tom &amp; Jerry&#39;s <b>&lt;script&gt;</b>&nbsp;tale</p><script>x()</script>"),
    "Tom & Jerry's <script> tale",
  );
  assert.equal(metaText("A &bogus; entity"), "A &bogus; entity");
});

test("defineHead joins each indexable page to the site with a WebPage and the trail through its named sections, and keeps a canonical slash only for the home page and an opted-out route", () => {
  const head = defineHead({
    origin: ORIGIN,
    siteName: "Sample",
    image: "/card.png",
    sections: { "/blog": "Blog" },
  });
  const ld = (/** @type {Record<string, unknown>} */ page) =>
    head({ title: "A post", description: "D", path: "/blog/2026/a-post/", ...page }).flatMap(
      (tag) => ("script:ld+json" in tag ? [tag["script:ld+json"]] : []),
    );
  const [post] = ld({});
  assert.deepEqual(post?.["@graph"], [
    {
      "@type": "WebPage",
      "@id": `${ORIGIN}/blog/2026/a-post#webpage`,
      url: `${ORIGIN}/blog/2026/a-post`,
      name: "A post",
      description: "D",
      isPartOf: { "@id": `${ORIGIN}/#website` },
      breadcrumb: { "@id": `${ORIGIN}/blog/2026/a-post#breadcrumb` },
    },
    {
      "@type": "BreadcrumbList",
      "@id": `${ORIGIN}/blog/2026/a-post#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Sample", item: `${ORIGIN}/` },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${ORIGIN}/blog` },
        { "@type": "ListItem", position: 3, name: "A post", item: `${ORIGIN}/blog/2026/a-post` },
      ],
    },
  ]);
  const home = JSON.stringify(ld({ path: "/", pageType: "CollectionPage" }));
  assert.ok(home.includes('"@type":"CollectionPage"') && !home.includes("BreadcrumbList"));
  // A top-level page's trail (home and itself) is shown nowhere, so it is not marked up either.
  const about = JSON.stringify(ld({ path: "/about", title: "About" }));
  assert.ok(
    about.includes('"@type":"WebPage"') &&
      !about.includes("BreadcrumbList") &&
      !about.includes("#breadcrumb"),
  );
  assert.deepEqual(ld({ noindex: true }), []);
  const full = defineHead({
    origin: ORIGIN,
    siteName: "Sample",
    image: "/card.png",
    suffix: " · Sample",
    sections: { "/blog": "Blog" },
  });
  const named = JSON.stringify(
    full({ title: "A post · Sample", fullTitle: true, description: "D", path: "/blog/a-post" }),
  );
  assert.ok(
    named.includes('"name":"A post","description"') && !named.includes('"name":"A post · Sample"'),
  );
  const canonical = (/** @type {Record<string, unknown>} */ page) => {
    const tag = full({ title: "T", description: "D", path: "/", ...page }).find(
      (tag) => "rel" in tag && tag.rel === "canonical",
    );
    return tag && "href" in tag ? tag.href : undefined;
  };
  assert.equal(canonical({ path: "/about/" }), `${ORIGIN}/about`);
  assert.equal(canonical({ path: "/" }), `${ORIGIN}/`);
  assert.equal(canonical({ path: "/feed/news/", keepTrailingSlash: true }), `${ORIGIN}/feed/news/`);
  const slashed = JSON.stringify(
    full({ title: "A post", description: "D", path: "/blog/a-post/", keepTrailingSlash: true }),
  );
  assert.ok(
    slashed.includes(`"item":"${ORIGIN}/blog/"`) &&
      slashed.includes(`"item":"${ORIGIN}/blog/a-post/"`),
  );
});

test("auditIcons passes the files prelum-icons writes and names a favicon that is not an image and a manifest icon that is gone", async () => {
  const ico = icoFile([16, 32].map((size) => ({ size, png: new Uint8Array(size) })));
  assert.deepEqual(Array.from(ico.subarray(0, 6)), [0, 0, 1, 0, 2, 0]);
  assert.equal(new DataView(ico.buffer).getUint32(6 + 16 + 12, true), 6 + 32 + 16);
  const head = iconLinks()
    .map((link) => `<link rel="${link.rel}" href="${link.href}">`)
    .join("");
  const site = (/** @type {Record<string, Response>} */ overrides) => {
    /** @type {Record<string, () => Response>} */
    const files = {
      "/": () =>
        new Response(`<html><head>${head}</head></html>`, {
          headers: { "content-type": "text/html" },
        }),
      "/site.webmanifest": () =>
        Response.json(
          webManifest({ name: "Sample", themeColor: "#000000", backgroundColor: "#ffffff" }),
        ),
    };
    return /** @type {typeof fetch} */ (
      async (input) => {
        const path = new URL(String(input)).pathname;
        if (overrides[path]) return overrides[path];
        return files[path]?.() ?? new Response("png", { headers: { "content-type": "image/png" } });
      }
    );
  };
  assert.deepEqual(await auditIcons({ origin: "https://example.com", fetch: site({}) }), []);
  const broken = await auditIcons({
    origin: "https://example.com",
    fetch: site({
      "/favicon.ico": new Response("<html>", { headers: { "content-type": "text/html" } }),
      "/icon-maskable-512.png": new Response("", { status: 404 }),
    }),
  });
  assert.deepEqual(
    broken.map((finding) => [finding.check, new URL(finding.url).pathname]),
    [
      ["icon-missing", "/favicon.ico"],
      ["icon-broken", "/icon-maskable-512.png"],
    ],
  );
});

test("htmlToText drops Prelum's heading anchors and spaces block tags but not inline ones, a described list item keeps its text, and a duration is ISO 8601", () => {
  assert.equal(
    htmlToText("<p>Hello <b>world</b>.</p><p>Next<br>line</p>"),
    "Hello world. Next line",
  );
  assert.equal(isoDuration(0.4), undefined);
  assert.equal(
    htmlToText(
      '<h2 id="a">Setup<a class="heading-anchor" href="#a">#</a></h2><p>Tom &amp; Jerry</p>',
    ),
    "Setup Tom & Jerry",
  );
  assert.equal(isoDuration(3723), "PT1H2M3S");
  assert.equal(isoDuration(0), undefined);
  const list = itemList("https://example.com", "Guides", [
    { name: "Start", path: "/start", description: "First steps" },
    { name: "Next", path: "/next" },
  ]);
  assert.deepEqual(
    /** @type {Array<{ description?: string }>} */ (list.itemListElement).map((i) => i.description),
    ["First steps", undefined],
  );
});

test("the audit does not count a sign-in gate as a moved link, nor a preview's own robots.txt and X-Robots-Tag as the site's, nor a list's page 2 as a duplicate title", () => {
  const home = `${page("/", "Home", "one")}<a href="/people">p</a></body></html>`;
  const run = (/** @type {boolean} */ preview) =>
    auditPages(
      [
        {
          url: `${ORIGIN}/`,
          status: 200,
          html: home,
          inSitemap: true,
          headers: { "x-robots-tag": "noindex" },
        },
        { url: `${ORIGIN}/people`, status: 302, location: "/login?next=%2Fpeople" },
      ],
      { origin: ORIGIN, sitemap: [`${ORIGIN}/`], robots: "User-agent: *\nDisallow: /\n", preview },
    ).findings.map((finding) => finding.check);
  const variants = auditPages(
    ["/list", "/list?page=2"].map((path) => ({
      url: `${ORIGIN}${path}`,
      status: 200,
      html: `${page(path.split("?")[0], "List", "one")}</body></html>`,
    })),
    { origin: ORIGIN },
  ).findings.filter((finding) => finding.check.endsWith("-duplicate"));
  assert.deepEqual(variants, []);
  assert.deepEqual(run(true), []);
  assert.deepEqual(run(false).sort(), [
    "robots-blocks-all",
    "robots-no-sitemap",
    "sitemap-blocked",
    "sitemap-noindex",
  ]);
});

test("the audit reads robots.txt as Googlebot does and flags a head a mobile or rich-result crawler cannot use", () => {
  const bare = `<html><head><title>T</title><meta name="description" content="d"><link rel="canonical" href="${ORIGIN}/a"><link rel="canonical" href="${ORIGIN}/b"><meta property="og:title" content="T"><meta property="og:url" content="${ORIGIN}/other">${CARD}<script type="application/ld+json">${JSON.stringify(
    {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home" },
            { "@type": "ListItem", position: 2, name: "A" },
          ],
        },
        { "@type": "VideoObject", name: "V" },
        { "@type": "Dataset", name: "D" },
      ],
    },
  )}</script></head><body></body></html>`;
  const checks = (/** @type {string} */ robots) =>
    auditPages([{ url: `${ORIGIN}/a`, status: 200, html: bare }], {
      origin: ORIGIN,
      sitemap: [`${ORIGIN}/a`],
      robots,
    }).findings.map((finding) => finding.check);
  const open =
    "User-agent: *\nAllow: /\nDisallow: /admin\n\nUser-agent: Googlebot\nDisallow: /a$\nAllow: /a/b\n\nSitemap: https://sample.example.com/sitemap.xml\n";
  assert.deepEqual(checks(open).sort(), [
    "canonical-multiple",
    "h1-missing",
    "html-lang-missing",
    "jsonld-incomplete",
    "jsonld-incomplete",
    "jsonld-incomplete",
    "og-url-mismatch",
    "sitemap-blocked",
    "text-scale-missing",
    "viewport-missing",
  ]);
  // A named group replaces `*` (RFC 9309), so Googlebot is not bound by the wildcard's `Disallow: /admin`, and `$` anchors.
  assert.ok(
    !checks(
      "User-agent: *\nDisallow: /a\n\nUser-agent: Googlebot\nAllow: /\nSitemap: x\n",
    ).includes("sitemap-blocked"),
  );
  assert.ok(checks("User-agent: *\nDisallow: /\nSitemap: x\n").includes("robots-blocks-all"));
  assert.ok(checks("User-agent: *\nAllow: /\n").includes("robots-no-sitemap"));
  assert.ok(checks(/** @type {never} */ (null)).includes("robots-missing"));
});

test("a sitemap file past Google's limits throws and a sitemap index lists the files", () => {
  const entries = Array.from({ length: SITEMAP_MAX_URLS + 1 }, (_, index) => ({
    loc: `https://x.test/${index}`,
  }));
  assert.throws(() => sitemapDocument(entries), /sitemapIndexDocument/);
  assert.doesNotThrow(() => sitemapDocument(entries.slice(0, SITEMAP_MAX_URLS)));
  assert.equal(
    sitemapIndexDocument([
      { loc: "https://x.test/sitemap-1.xml", lastmod: "2026-11-07T10:00:00Z" },
      { loc: "https://x.test/a&b.xml" },
    ]),
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap><loc>https://x.test/sitemap-1.xml</loc><lastmod>2026-11-07</lastmod></sitemap>\n  <sitemap><loc>https://x.test/a&amp;b.xml</loc></sitemap>\n</sitemapindex>\n`,
  );
});

test("softwareApplication writes only what it is given, offers included", () => {
  assert.deepEqual(
    softwareApplication({
      name: "App",
      url: "https://x.test/",
      applicationCategory: "BusinessApplication",
    }),
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "App",
      applicationCategory: "BusinessApplication",
      url: "https://x.test/",
    },
  );
  assert.deepEqual(
    softwareApplication({ name: "App", offers: { "@type": "Offer", price: "0" } }).offers,
    {
      "@type": "Offer",
      price: "0",
    },
  );
});

test("a newline in a name, policy line, path or note never starts a directive", () => {
  const evil = "ok\nDisallow: /";
  const ai = aiTxt({
    origin: ORIGIN,
    name: evil,
    contact: evil,
    policy: [evil],
    disallow: ["/a\nAllow: /secret"],
  });
  const robots = robotsDocument({
    origin: ORIGIN,
    notes: [evil],
    disallow: ["/a\nAllow: /secret"],
  });
  assert.equal(ai.split("\n").filter((l) => l === "Disallow: /").length, 0);
  for (const text of [ai, robots]) {
    const lines = text.split("\n");
    assert.equal(lines.filter((l) => l === "Allow: /secret").length, 0);
    const paths = lines.filter((l) => l.startsWith("Disallow: /a"));
    assert.ok(paths.length > 0 && paths.every((l) => l === "Disallow: /a Allow: /secret"));
  }
});

test("a page path that starts with two slashes stays on the origin in every URL it feeds", () => {
  for (const keepTrailingSlash of [false, true]) {
    const tags = headTags({
      origin: ORIGIN,
      path: "//evil.example/a/",
      keepTrailingSlash,
      title: "T",
      description: "D",
      image: "/card.png",
    });
    const urls = (JSON.stringify(tags).match(/https?:\/\/[^"\\]+/g) ?? []).filter(
      (url) => !url.startsWith("https://schema.org"),
    );
    assert.ok(urls.length > 0);
    for (const url of urls) assert.ok(url.startsWith(ORIGIN), `${keepTrailingSlash}: ${url}`);
    assert.ok(urls.includes(`${ORIGIN}/evil.example/a${keepTrailingSlash ? "/" : ""}`));
  }
  const page = defineHead({
    origin: ORIGIN,
    siteName: "S",
    image: "/card.png",
    sections: { "/blog": "Blog" },
  })({
    path: "//evil.example/a",
    title: "T",
    description: "D",
  });
  for (const url of JSON.stringify(page).match(/https?:\/\/[^"\\]+/g) ?? [])
    assert.ok(url.startsWith(ORIGIN) || url.startsWith("https://schema.org"), url);
});

test("a canonical that is not an absolute http(s) URL without credentials is ignored", () => {
  const base = { origin: ORIGIN, path: "/p/", title: "T", description: "D", image: "/c.png" };
  const hrefOf = (/** @type {string | undefined} */ canonical) => {
    const tags = headTags({ ...base, canonical });
    const link = tags.find((tag) => "rel" in tag && tag.rel === "canonical");
    const og = tags.find((tag) => "property" in tag && tag.property === "og:url");
    assert.equal(
      link && "href" in link ? link.href : undefined,
      og && "content" in og ? og.content : undefined,
    );
    return link && "href" in link ? link.href : undefined;
  };
  assert.equal(hrefOf("https://source.example/x"), "https://source.example/x");
  assert.equal(hrefOf("http://source.example/x"), "http://source.example/x");
  for (const bad of [
    "//other.example/x",
    "/x",
    "x",
    "",
    "javascript:alert(1)",
    "ftp://other.example/x",
    "https://user:pw@other.example/x",
    "https://user@other.example/x",
    "https://",
    "http://[bad",
  ])
    assert.equal(hrefOf(bad), `${ORIGIN}/p`, bad);
  assert.equal(hrefOf(undefined), `${ORIGIN}/p`);
});

test("defineHead's JSON-LD address ignores a protocol-relative canonical too", () => {
  const head = defineHead({ origin: ORIGIN, siteName: "S", image: "/c.png" });
  const json = JSON.stringify(
    head({ path: "/p", title: "T", description: "D", canonical: "//other.example/x" }),
  );
  assert.ok(!json.includes("other.example"));
});
