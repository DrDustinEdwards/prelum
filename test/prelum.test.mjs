// Holds the package to the output the sites already publish. test/fixtures/ keeps the byte layout of each site's own
// output as it was captured (PROVENANCE.json), with sample content in place of the sites' own, and the package must
// reproduce it byte for byte from the same data, so a change here shows up as a changed fixture.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { RENDER_VERSION } from "../render-version.mjs";
import { siteMapSections } from "../site-map.mjs";
import { chartBlock, imagesWithoutAlt } from "../source.mjs";
import { rerenderEach, storedRender } from "../stored-render.mjs";

import {
  RRF_K,
  fuse,
  ftsLiteral,
  frontmatter,
  joinSource,
  readKey,
  readList,
  setBlock,
  setRawKey,
  splitSource,
  llmsDocument,
  llmsFullDocument,
  llmsLink,
  markdownPage,
  markdownPath,
  prefersMarkdown,
  sitemapDocument,
  toMatchExpression,
} from "../index.mjs";

const fixture = (/** @type {string} */ name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** The entries a sitemap lists, read back out of the captured document. */
function entriesOf(/** @type {string} */ xml, /** @type {RegExp} */ lastmodPattern) {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => {
    const get = (/** @type {string} */ tag) =>
      body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
    const lastmod = get("lastmod");
    const priority = get("priority");
    return {
      loc: /** @type {string} */ (get("loc")),
      lastmod: lastmod && lastmodPattern.test(lastmod) ? lastmod : null,
      changefreq: get("changefreq"),
      priority: priority === undefined ? undefined : Number(priority),
    };
  });
}

test("sitemap: a compact document, with and without its trailing newline, is reproduced byte for byte", () => {
  const xml = fixture("sitemap-compact.xml");
  assert.equal(sitemapDocument(entriesOf(xml, /^\d{4}-\d{2}-\d{2}$/)), xml);
  const bare = fixture("sitemap-compact-no-newline.xml");
  assert.equal(
    sitemapDocument(entriesOf(bare, /^\d{4}-\d{2}-\d{2}$/), { trailingNewline: false }),
    bare,
  );
});

test("sitemap: an expanded document with datetimes, changefreq and priority is reproduced byte for byte", () => {
  const xml = fixture("sitemap-expanded.xml");
  assert.equal(
    sitemapDocument(entriesOf(xml, /^\d{4}-\d{2}-\d{2}T/), {
      layout: "expanded",
      lastmodFormat: "datetime",
    }),
    xml,
  );
});

test("sitemap: a URL listed twice is written once, an ampersand is escaped, compact layout refuses the fields it cannot write, and the expanded fields are validated", () => {
  const xml = sitemapDocument([
    { loc: "https://x.test/a?b=1&c=2" },
    { loc: "https://x.test/a?b=1&c=2", lastmod: "2026-01-01" },
  ]);
  assert.equal(xml.match(/<url>/g)?.length, 1);
  assert.doesNotMatch(xml, /lastmod/);
  assert.match(xml, /<loc>https:\/\/x\.test\/a\?b=1&amp;c=2<\/loc>/);
  const loc = "https://e.test/a";
  assert.throws(() => sitemapDocument([{ loc, priority: 1 }]), /only the expanded layout writes/);
  const expanded = (/** @type {object} */ fields) =>
    sitemapDocument([{ loc, ...fields }], { layout: "expanded" });
  assert.throws(() => expanded({ priority: 1.5 }), /priority/);
  assert.throws(() => expanded({ priority: 0.25 }), /steps of 0.1/);
  assert.match(expanded({ priority: 0.3 }), /<priority>0.3</);
  assert.throws(() => expanded({ changefreq: "sometimes" }), /changefreq/);
});

test("sitemap: images are listed under their page, and the image namespace is declared only when one is", () => {
  const compact = sitemapDocument([
    {
      loc: "https://x.test/a",
      lastmod: "2026-10-01",
      images: ["https://x.test/a.png", "https://x.test/b.jpg?w=1&h=2"],
    },
    { loc: "https://x.test/b" },
  ]);
  assert.match(
    compact,
    /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1">/,
  );
  assert.match(
    compact,
    /<url><loc>https:\/\/x\.test\/a<\/loc><lastmod>2026-10-01<\/lastmod><image:image><image:loc>https:\/\/x\.test\/a\.png<\/image:loc><\/image:image><image:image><image:loc>https:\/\/x\.test\/b\.jpg\?w=1&amp;h=2<\/image:loc><\/image:image><\/url>/,
  );
  assert.match(compact, /<url><loc>https:\/\/x\.test\/b<\/loc><\/url>/);

  const expanded = sitemapDocument(
    [{ loc: "https://x.test/a", images: ["https://x.test/a.png"] }],
    { layout: "expanded" },
  );
  assert.match(
    expanded,
    /\n    <image:image><image:loc>https:\/\/x\.test\/a\.png<\/image:loc><\/image:image>\n  <\/url>/,
  );

  assert.doesNotMatch(
    sitemapDocument([{ loc: "https://x.test/a", images: [] }]),
    /xmlns:image|image:image/,
  );
  const many = Array.from({ length: 1001 }, (_, i) => `https://x.test/${i}.png`);
  assert.equal(
    sitemapDocument([{ loc: "https://x.test/a", images: many }]).match(/<image:image>/g)?.length,
    1000,
  );
});

/** The sections of a captured llms.txt, parsed back so the skeleton can be rebuilt from them. */
function llmsParts(/** @type {string} */ text) {
  const [head, ...sectionTexts] = text.split(/\n## /);
  const [title, summary, ...intro] = head.trimEnd().split("\n\n");
  return {
    title: title.replace(/^# /, ""),
    summary: summary.replace(/^> /, ""),
    intro,
    sections: sectionTexts.map((section) => {
      const [heading, ...lines] = section.trimEnd().split("\n");
      return {
        heading,
        links: lines.map((line) => {
          const match = line.match(/^- \[(.*)\]\((\S+)\)(?:: (.*))?$/);
          assert.ok(match, `a link line: ${line}`);
          return { title: match[1], url: match[2], description: match[3] };
        }),
      };
    }),
  };
}

test("llms: a file of link sections is reproduced byte for byte from its parts", () => {
  const text = fixture("llms-links.txt");
  assert.equal(llmsDocument(llmsParts(text)), text);
});

test("llms: a file with prose sections is reproduced byte for byte from its parts", () => {
  const text = fixture("llms-prose.txt");
  const [head, ...sectionTexts] = text.split(/\n## /);
  const [title, summary, ...intro] = head.trimEnd().split("\n\n");
  const sections = sectionTexts.map((section) => {
    const [heading, ...body] = section.trimEnd().split("\n\n");
    return { heading, body };
  });
  assert.equal(
    llmsDocument({
      title: title.replace(/^# /, ""),
      summary: summary.replace(/^> /, ""),
      intro,
      sections,
    }),
    text,
  );
});

test("llms: a link title's brackets are escaped, an empty section is dropped, newlines flatten and spaces and parentheses encode", () => {
  const text = llmsDocument({
    title: "T",
    summary: "S",
    sections: [
      { heading: "A", links: [{ title: "[draft] note", url: "https://x.test/n" }] },
      { heading: "Empty", links: [] },
    ],
  });
  assert.match(text, /- \[\\\[draft\\\] note\]\(https:\/\/x\.test\/n\)/);
  assert.doesNotMatch(text, /## Empty/);
  assert.equal(llmsDocument({ title: "A\nB", summary: "C\nD", sections: [] }), "# A B\n\n> C D\n");
  assert.equal(
    llmsDocument({ title: "Site", summary: "", intro: ["Intro"], sections: [] }),
    "# Site\n\nIntro\n",
  );
  assert.equal(
    llmsLink({ title: "t", url: "https://e.test/a b_(c)" }),
    "- [t](https://e.test/a%20b_%28c%29)",
  );
});

test("llms-full: the llms.txt header, then each page as its Markdown copy, so the two files and the .md cannot disagree", () => {
  const page = {
    title: "Post",
    url: "https://x.test/post",
    description: "About it",
    markdown: "## Part\n\nText.\n",
  };
  assert.equal(
    markdownPage(page),
    "# Post\n\n> About it\n\nSource: https://x.test/post\n\n## Part\n\nText.\n",
  );
  const doc = { title: "T", summary: "S", intro: ["Intro."] };
  assert.equal(
    llmsFullDocument({
      ...doc,
      pages: [page, { title: "Empty", url: "https://x.test/e", markdown: "" }],
    }),
    `${llmsDocument({ ...doc, sections: [] })}\n${markdownPage(page)}\n# Empty\n\nSource: https://x.test/e\n`,
  );
  assert.deepEqual(["/writing/post", "/a/", "/"].map(markdownPath), [
    "/writing/post.md",
    "/a.md",
    "/index.md",
  ]);
});

test("markdown: only an Accept header that ranks Markdown above HTML and every wildcard gets it", () => {
  const cases = {
    "text/markdown": true,
    "text/markdown, text/html;q=0.9": true,
    "text/html,application/xhtml+xml,*/*;q=0.8": false,
    "text/markdown, text/html": false,
    "text/markdown;q=0.5, */*;q=0.5": false,
    "text/markdown;q=2": false,
    "": false,
  };
  for (const [accept, wanted] of Object.entries(cases))
    assert.equal(prefersMarkdown(accept), wanted, accept);
});

test("frontmatter: values, quoted values, inline and block lists, a BOM, trailing comments, and the body after it", () => {
  const { data, body } = frontmatter(
    "---\r\nname: \"Button\"\r\nparts: [a, 'b']\r\nstates:\r\n  - hover\r\n  - focus\r\nadded:\r\n---\r\n# Body\r\n",
  );
  assert.deepEqual(data, {
    name: "Button",
    parts: ["a", "b"],
    states: ["hover", "focus"],
    added: [],
  });
  assert.equal(body, "# Body\n");
  assert.deepEqual(frontmatter("# No header"), { data: {}, body: "# No header" });
  assert.deepEqual(frontmatter("---\n---\nbody"), { data: {}, body: "body" });
  assert.deepEqual(frontmatter("\uFEFF---\ntitle: x\n---\nbody").data, { title: "x" });
  assert.deepEqual(
    frontmatter(`---\ntags: ["a, b", c]\ndraft: true # wip\nt: "a # b" # c\n---\n`).data,
    { tags: ["a, b", "c"], draft: "true", t: "a # b" },
  );
});

test("frontmatter blocks: a write changes only the block it names, and every other byte comes back as it was", () => {
  const source = [
    "---",
    'title: "Every product"',
    "# kept: a comment",
    "draft: false",
    "further_reading:",
    "  - https://example.com/a",
    "key_takeaways:",
    '  - "First."',
    '  - "Second."',
    "weird_key: some value: with a colon",
    "---",
    "",
    "The body.",
    "",
  ].join("\n");
  for (const s of [
    source,
    "no frontmatter\n",
    "---\ntitle: x\n---",
    "---\r\ntitle: x\r\n---\r\nBody\r\n",
    "---\n---\nBody",
    "",
  ])
    assert.equal(joinSource(splitSource(s)), s);
  const { front: header, body } = splitSource(source);
  const front = header ?? "";
  assert.equal(body, "The body.\n");
  assert.equal(readKey(front, "title"), "Every product");
  assert.equal(readKey(front, "weird_key"), "some value: with a colon");
  assert.deepEqual(readList(front, "key_takeaways"), ["First.", "Second."]);
  assert.equal(setRawKey(front, "draft", "true"), front.replace("draft: false", "draft: true"));
  assert.equal(setRawKey(front, "draft", "false"), front);
  assert.equal(setRawKey("title: x", "draft", "true"), "title: x\ndraft: true");
  for (const eol of ["\n", "\r\n"]) {
    const empty = splitSource(`---${eol}---${eol}Body`);
    assert.equal(
      joinSource({ ...empty, front: setRawKey("", "draft", "true") }),
      `---${eol}draft: true${eol}---${eol}Body`,
    );
  }
  assert.equal(
    setBlock(front, "key_takeaways", ["key_takeaways:", '  - "One"']),
    front.replace('key_takeaways:\n  - "First."\n  - "Second."', 'key_takeaways:\n  - "One"'),
  );
  assert.equal(
    setBlock(front, "further_reading", []),
    front.replace("further_reading:\n  - https://example.com/a\n", ""),
  );
  const crlf = splitSource("---\r\ntitle: Hello\r\ntags: [old]\r\n---\r\nBody\r\n").front ?? "";
  assert.equal(setRawKey(crlf, "title", '"Hi"'), 'title: "Hi"\r\ntags: [old]');
});

test("search: terms are quoted literals, a quote is doubled, only the last takes the prefix star, and nothing to match is null", () => {
  assert.equal(ftsLiteral(`say "hi"`), `"say ""hi"""`);
  assert.equal(toMatchExpression({ terms: [`a"b`] }), `"a""b"`);
  assert.equal(
    toMatchExpression({ terms: ["NEAR", "e-mail"], phrases: ["exact words"] }),
    `"exact words" AND "NEAR" AND "e-mail"`,
  );
  assert.equal(toMatchExpression({ terms: ["a", "cloudf"] }, true), `"a" AND "cloudf"*`);
  assert.equal(toMatchExpression({ terms: [] }), null);
  // A punctuation-only term is dropped and NUL is stripped.
  assert.equal(toMatchExpression({ terms: ["...", "a\u0000b"] }), '"ab"');
  assert.equal(toMatchExpression({ terms: ["--"] }), null);
});

test("search: fusion uses k = 60, or the k passed, and adds a document's contributions from every list", () => {
  assert.equal(RRF_K, 60);
  const [top] = fuse([[{ uid: "a" }, { uid: "b" }], [{ uid: "b" }]]);
  assert.equal(top.item.uid, "b");
  assert.equal(top.score, 1 / (60 + 2) + 1 / (60 + 1));
  assert.deepEqual(top.ranks, [2, 1]);
  // The constant is the argument's when one is passed, not a baked-in one.
  const [only] = fuse([[{ uid: "a" }]], 10);
  assert.equal(only.score, 1 / 11);
});

test("lastmod: an unchanged page keeps the live date, a changed or new one gets today's", async () => {
  const { pageDates } = await import("../lastmod.mjs");
  const before = pageDates(
    [
      ["/a", "one"],
      ["/b", "two"],
    ],
    undefined,
    "2026-01-01",
  );
  assert.deepEqual(
    Object.values(before).map((p) => p.lastmod),
    ["2026-01-01", "2026-01-01"],
  );
  const after = pageDates(
    [
      ["/a", "one"],
      ["/b", "changed"],
      ["/c", "new"],
    ],
    before,
    "2026-02-02",
  );
  assert.deepEqual(Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v.lastmod])), {
    "/a": "2026-01-01",
    "/b": "2026-02-02",
    "/c": "2026-02-02",
  });
  const first = pageDates([["/a", "one 2026-01-01"]], undefined, "2026-01-01", {
    ignore: ["2026-01-01"],
  });
  const stamped = pageDates([["/a", "one 2026-02-02"]], first, "2026-02-02", {
    ignore: ["2026-02-02"],
  });
  assert.equal(stamped["/a"].lastmod, "2026-01-01");
});

test("lastmod: writeSitemapLastmod dates each sitemap URL from its Markdown copy and keeps a page's date while its text is the same", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { writeSitemapLastmod } = await import("../markdown-files.mjs");
  const dir = mkdtempSync(join(tmpdir(), "lastmod-"));
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "index.md"), "home");
  writeFileSync(join(dir, "docs.md"), "docs one");
  writeFileSync(
    join(dir, "sitemap.xml"),
    '<?xml version="1.0"?><urlset><url><loc>https://example.com/</loc></url><url><loc>https://example.com/docs</loc><lastmod>2020-01-01</lastmod></url></urlset>',
  );
  await writeSitemapLastmod({
    dir,
    origin: "https://example.com",
    previous: join(dir, "none.json"),
    today: "2026-01-01",
  });
  assert.match(
    readFileSync(join(dir, "sitemap.xml"), "utf8"),
    /<loc>https:\/\/example.com\/<\/loc><lastmod>2026-01-01<\/lastmod>/,
  );
  writeFileSync(join(dir, "docs.md"), "docs two");
  await writeSitemapLastmod({
    dir,
    origin: "https://example.com",
    previous: join(dir, "build.json"),
    today: "2026-02-02",
  });
  const xml = readFileSync(join(dir, "sitemap.xml"), "utf8");
  assert.match(xml, /<loc>https:\/\/example.com\/<\/loc><lastmod>2026-01-01<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/example.com\/docs<\/loc><lastmod>2026-02-02<\/lastmod>/);
  assert.equal((xml.match(/<lastmod>/g) ?? []).length, 2);
});

test("lastmod: trackPageDates dates a page when its text changes and keeps the entry of a page it cannot read; trackRenderedPageDates reads a rendered page", async () => {
  const { trackPageDates, kvPageRecord } = await import("../lastmod.mjs");
  /** @type {Map<string, string>} */
  const store = new Map();
  const kv = {
    get: async (/** @type {string} */ k) => store.get(k) ?? null,
    put: async (/** @type {string} */ k, /** @type {string} */ v) => void store.set(k, v),
  };
  const { load, save } = kvPageRecord(kv, "dates");
  /** @type {Record<string, string>} */
  const pages = { "/a": "one", "/b": "two" };
  const read = async (/** @type {string} */ path) => pages[path] ?? null;
  const first = await trackPageDates({
    paths: ["/a", "/b"],
    read,
    load,
    save,
    today: "2026-01-01",
  });
  assert.equal(first.changed, true);
  pages["/a"] = "one, edited";
  delete pages["/b"];
  const second = await trackPageDates({
    paths: ["/a", "/b"],
    read,
    load,
    save,
    today: "2026-02-02",
  });
  assert.deepEqual(
    Object.fromEntries(Object.entries(second.record).map(([k, v]) => [k, v.lastmod])),
    { "/a": "2026-02-02", "/b": "2026-01-01" },
  );
  const third = await trackPageDates({
    paths: ["/a", "/b"],
    read,
    load,
    save,
    today: "2026-03-03",
  });
  assert.equal(third.changed, false);
  const { trackRenderedPageDates, setPageRenderer } = await import("../lastmod.mjs");
  /** @type {import("../lastmod.mjs").PageRecord | undefined} */
  let record;
  const options = {
    paths: ["/a", "/missing"],
    origin: "https://example.com/",
    load: async () => record,
    save: async (/** @type {import("../lastmod.mjs").PageRecord} */ next) => void (record = next),
    today: "2026-01-01",
  };
  await assert.rejects(trackRenderedPageDates(options), /no page renderer/);
  setPageRenderer(async (path) =>
    path === "/a"
      ? "<html><head><title>A</title></head><body><main><p>Hello</p></main></body></html>"
      : null,
  );
  const result = await trackRenderedPageDates(options);
  assert.deepEqual(Object.keys(result.record), ["/a"]);
  assert.equal(result.record["/a"].lastmod, "2026-01-01");
});

test("siteMapSections: a merged count goes on its index's line, an unmerged one is plain text", () => {
  const sections = [
    { id: "writing", heading: "Writing", to: "/writing", roots: ["/writing"] },
    { id: "site", heading: "Site", to: null, roots: [] },
  ];
  const posts = { key: "posts", label: "Posts", to: "/writing", merge: true };
  const tags = { key: "tags", label: "Tags", to: "/writing", merge: false };
  const out = siteMapSections(
    [
      { path: "/writing/a", title: "A", tally: posts },
      { path: "/privacy", title: "Privacy" },
      { path: "/writing", title: "Writing" },
      { path: "/writing/b", title: "B", tally: posts },
      { path: "/tags/x", title: "x", tally: tags },
    ],
    sections,
  );
  assert.deepEqual(out[0].lines, [
    { to: "/writing", label: "Writing", count: 2 },
    { to: "/writing", label: "Tags", count: 1, plain: true },
  ]);
  assert.deepEqual(out[1].lines, [{ to: "/privacy", label: "Privacy" }]);
});

test("storedRender: a body that no longer renders keeps its last stored HTML", async () => {
  const errors = [];
  const shown = await storedRender(
    { body: "# x", html: "<p>old</p>", version: "1", meta: {} },
    {
      render: async () => {
        throw new Error("bad");
      },
      onError: (error) => errors.push(error),
    },
  );
  assert.equal(shown.html, '<div data-render-version="1"><p>old</p></div>');
  assert.equal(shown.fresh, false);
  assert.equal(errors.length, 1);
  const current = await storedRender(
    { body: "# x", html: "<p>now</p>", version: RENDER_VERSION, meta: {} },
    { render: async () => assert.fail("a current render is not rendered again") },
  );
  assert.equal(current.fresh, true);
});

test("rerenderEach: a throwing onError does not stop the rows after it", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const result = await rerenderEach([1, 2], {
    render: async (row) => (row === 1 ? assert.fail("bad") : row),
    save: async () => {},
    onError: () => {
      throw new Error("reporter down");
    },
  });
  assert.deepEqual(result, { done: 1, failed: 1 });
  assert.equal(logged.mock.callCount(), 1);
});

test("chartBlock keeps a data row that starts with three backticks", () => {
  const block = chartBlock({
    type: "bar",
    x: "a",
    y: ["b"],
    alt: "z",
    csv: "a,b\n```x,1\ny,2",
  });
  assert.ok(block.includes("````csv\na,b\n```x,1\ny,2\n````"), block);
  assert.equal(imagesWithoutAlt(`${block}\n![](/a.png)`).length, 1);
});
