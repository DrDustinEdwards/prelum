// Defects found in review, each locked in: a wrong value must not come back.

import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { crawlSite } from "../audit.mjs";
import { jsonLdProblems, sameOrigin } from "../audit-read.mjs";
import { recentEntryUrls, recentSitemapUrls } from "../indexnow.mjs";
import { pageDates } from "../lastmod.mjs";
import { serveMarkdownCopies } from "../llms.mjs";
import { assertScan, DEFAULT_SCAN_LIMITS } from "../render-limits.mjs";
import { bibtexPages, toBibtex, toRis } from "../scholar.mjs";
import { staticSearch, staticSearchIndex } from "../search.mjs";
import { slugify, uniqueSlug } from "../slug.mjs";
import { closes } from "../source.mjs";
import { feedDate } from "../xml.mjs";
import { writeSitemapLastmod } from "../markdown-files.mjs";

const ORIGIN = "https://example.com";

test("feedDate: a number that is no time is the fallback, not an Invalid Date", () => {
  assert.equal(feedDate(Number.NaN).getTime(), 0);
  assert.equal(feedDate(Number.POSITIVE_INFINITY).getTime(), 0);
  assert.equal(feedDate(8.64e15 + 1).getTime(), 0);
  assert.ok(Number.isNaN(feedDate(Number.NaN, null).getTime()));
  assert.equal(feedDate(1_000).getTime(), 1_000);
});

test("BibTeX: the DOI is escaped, a key that would end the entry is refused, a hyphen stays unless digits flank it", () => {
  const entry = toBibtex({
    id: "k",
    title: "t",
    authors: [],
    doi: "10.1000/a%b",
  });
  assert.match(entry, /doi = \{10\.1000\/a\\%b\}/);
  assert.match(entry, /url = \{https:\/\/doi\.org\/10\.1000\/a\\%b\}/);
  for (const id of ["a b", "a%b", "a,b", "a}b", "a{b", ""])
    assert.throws(() => toBibtex({ id, title: "t", authors: [] }), /citation key/, id);
  assert.equal(bibtexPages("see-also"), "see-also");
  assert.equal(bibtexPages("100-110"), "100--110");
  assert.equal(bibtexPages("100 – 110"), "100--110");
  assert.equal(bibtexPages("e12345"), "e12345");
});

test("RIS: a newline inside a value cannot start a tag", () => {
  const ris = toRis({
    id: "k",
    title: "Hello\nDO  - 10.1000/forged",
    authors: ["A\r\nER  - B"],
  });
  const tags = ris.split("\n").map((line) => line.slice(0, 2));
  assert.deepEqual(tags, ["TY", "TI", "AU", "ER"]);
});

test("a fence closes only on a run with nothing after it, up to three spaces in", () => {
  assert.equal(closes("```", "```"), true);
  assert.equal(closes("   ```  ", "```"), true);
  assert.equal(closes("```js", "```"), false);
  assert.equal(closes("    ```", "```"), false);
  assert.equal(closes("~~~", "```"), false);
});

test("the scan keeps skipping a fence that a code line with an info string does not close", () => {
  const nest = ">".repeat(120);
  const body = ["```", "```js", nest + " still code", "```", "after"].join("\n");
  assert.doesNotThrow(() => assertScan("a.md", body, 100, DEFAULT_SCAN_LIMITS));
  assert.throws(() =>
    assertScan("a.md", ["```", "```", nest].join("\n"), 100, DEFAULT_SCAN_LIMITS),
  );
});

test("search: the snippet comes from the text that was searched, past a character folding changes", () => {
  const filler = "Wait… ".repeat(60);
  const index = staticSearchIndex([
    {
      url: "/a",
      title: "A",
      summary: "",
      headings: [],
      text: `${filler}the needle is here… and ﬁnal words`,
    },
  ]);
  const [hit] = staticSearch(index, "needle");
  assert.ok(hit?.snippet.includes("needle"), hit?.snippet);
  assert.equal(staticSearch(index, "final").length, 1);
  const word = staticSearchIndex([
    {
      url: "/s",
      title: "S",
      summary: "",
      headings: [],
      text: "Die Straße ist lang",
    },
  ]);
  assert.equal(staticSearch(word, "strasse").length, 1);
});

test("a slug with no room for its suffix is refused, and a negative max is none", async () => {
  await assert.rejects(uniqueSlug("hello", { max: 6 }), /no room/);
  assert.equal(slugify("hello", { max: -3 }), "");
  const slug = await uniqueSlug("hello world", { max: 12 });
  assert.ok(slug.length <= 12, slug);
});

test("a crawl origin that ends in a slash is the same origin", () => {
  assert.equal(sameOrigin(`${ORIGIN}/a`, `${ORIGIN}/`), true);
  assert.equal(sameOrigin(`${ORIGIN}/a`, ORIGIN), true);
  assert.equal(sameOrigin("https://other.example/a", `${ORIGIN}/`), false);
});

test("IndexNow: a sitemap index is an error, and read entries give their recent URLs", () => {
  assert.throws(
    () =>
      recentSitemapUrls(
        `<sitemapindex><sitemap><loc>${ORIGIN}/s.xml</loc></sitemap></sitemapindex>`,
      ),
    /sitemap index/,
  );
  const now = new Date("2026-06-21T00:00:00Z");
  assert.deepEqual(
    recentEntryUrls(
      [
        { loc: `${ORIGIN}/new`, lastmod: "2026-06-20" },
        { loc: `${ORIGIN}/old`, lastmod: "2020-01-01" },
      ],
      { now },
    ),
    [`${ORIGIN}/new`],
  );
});

test("a lastmod that is not a day is not carried from the earlier record", () => {
  const record = pageDates(
    [["/a", "text"]],
    {
      "/a": {
        hash: "5e7c4aeb7bfe8e1e8d2c0c9bd9d1d2d3a2d3a3b0d9c6a2f2d6f7b5b8f0b3d3d9",
        lastmod: "x</lastmod><url>",
      },
    },
    "2026-06-21",
  );
  assert.equal(record["/a"]?.lastmod, "2026-06-21");
});

test("the sitemap dates a page whose path has accents", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prelum-lastmod-"));
  await writeFile(join(dir, "café.md"), "# Café\n");
  await writeFile(
    join(dir, "sitemap.xml"),
    `<urlset><url><loc>${ORIGIN}/caf%C3%A9/</loc></url></urlset>`,
  );
  const record = await writeSitemapLastmod({
    dir,
    origin: ORIGIN,
    previous: join(dir, "none.json"),
    today: "2026-06-21",
  });
  assert.ok(Object.keys(record).length === 1, JSON.stringify(record));
  assert.match(await readFile(join(dir, "sitemap.xml"), "utf8"), /<lastmod>2026-06-21<\/lastmod>/);
});

test("the Link header of a Markdown copy names this site's page or nothing from the body", async () => {
  const files = serveMarkdownCopies(
    async (/** @type {Request} */ _request) =>
      new Response(
        'Source: https://evil.example/>; rel="canonical", <https://evil.example/x\n\n# Hi\n',
        {
          headers: { "Content-Type": "text/markdown" },
        },
      ),
    { origin: ORIGIN },
  );
  const response = await files(new Request(`${ORIGIN}/page.md`));
  assert.equal(response.headers.get("Link"), `<${ORIGIN}/page>; rel="canonical"`);
  const own = serveMarkdownCopies(
    async (/** @type {Request} */ _request) =>
      new Response(`Source: ${ORIGIN}/page/\n\n# Hi\n`, {
        headers: { "Content-Type": "text/markdown" },
      }),
    { origin: ORIGIN },
  );
  assert.equal(
    (await own(new Request(`${ORIGIN}/page.md`))).headers.get("Link"),
    `<${ORIGIN}/page/>; rel="canonical"`,
  );
});

test("the crawl reads a page as HTML only when it says so", async () => {
  /** @type {typeof fetch} */
  const fake = async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/sitemap.xml")
      return new Response(
        `<urlset><url><loc>${ORIGIN}/a</loc></url><url><loc>${ORIGIN}/b</loc></url><url><loc>${ORIGIN}/c</loc></url></urlset>`,
      );
    if (pathname === "/robots.txt") return new Response("", { status: 404 });
    const type = {
      "/a": "application/not-html",
      "/b": "text/html; charset=utf-8",
      "/c": "application/xhtml+xml",
    }[pathname];
    return new Response("<p>x</p>", {
      headers: type ? { "content-type": type } : {},
    });
  };
  const { pages } = await crawlSite({ origin: ORIGIN, fetch: fake });
  const read = Object.fromEntries(
    pages.map((p) => [new URL(p.url).pathname, p.html !== undefined]),
  );
  assert.deepEqual(read, { "/a": false, "/b": true, "/c": true });
});

test("a VideoObject with neither contentUrl nor embedUrl is a finding", () => {
  const video = {
    "@type": "VideoObject",
    name: "n",
    thumbnailUrl: "/t.png",
    uploadDate: "2026-01-01",
  };
  assert.ok(jsonLdProblems(video).some((p) => /contentUrl or embedUrl/.test(p)));
  assert.deepEqual(jsonLdProblems({ ...video, embedUrl: "https://www.youtube.com/embed/x" }), []);
});

test("unclosed container directives are refused by the scan, in linear time", () => {
  const unclosed = Array.from(
    { length: 5000 },
    (_, i) => `:::details{summary="x"}\npara ${i}\n`,
  ).join("\n");
  const started = performance.now();
  assert.throws(
    () => assertScan("a.md", unclosed, 100, DEFAULT_SCAN_LIMITS),
    /levels deep at line 301 of the body/,
  );
  assert.ok(performance.now() - started < 1000);
  const closed = Array.from(
    { length: 5000 },
    (_, i) => `:::details{summary="x"}\npara ${i}\n:::\n`,
  ).join("\n");
  assert.doesNotThrow(() => assertScan("a.md", closed, 100, DEFAULT_SCAN_LIMITS));
  const nested = [
    ...Array(50).fill(':::details{summary="x"}'),
    "text",
    ...Array(50).fill(":::"),
  ].join("\n");
  assert.doesNotThrow(() => assertScan("a.md", nested, 100, DEFAULT_SCAN_LIMITS));
});

test("a crawl names the sitemap files that did not load, and gives every request a time limit", async () => {
  /** @type {boolean[]} */
  const limited = [];
  /** @type {typeof fetch} */
  const fake = async (input, init) => {
    limited.push(init?.signal instanceof AbortSignal);
    const { pathname } = new URL(String(input));
    if (pathname === "/sitemap.xml")
      return new Response(
        `<sitemapindex><sitemap><loc>${ORIGIN}/pages.xml</loc></sitemap><sitemap><loc>${ORIGIN}/posts.xml</loc></sitemap></sitemapindex>`,
      );
    if (pathname === "/pages.xml")
      return new Response(`<urlset><url><loc>${ORIGIN}/</loc></url></urlset>`);
    return new Response("Down", { status: pathname === "/" ? 200 : 503 });
  };
  const { truncated, failedSitemaps } = await crawlSite({ origin: ORIGIN, fetch: fake });
  assert.equal(truncated, false);
  assert.deepEqual(failedSitemaps, [`${ORIGIN}/posts.xml`]);
  assert.ok(limited.length > 0 && limited.every(Boolean));
});
