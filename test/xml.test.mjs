// The edges of the XML helpers that the byte-for-byte fixtures do not reach: dates from every form a site stores, on a
// machine in any time zone; absolute URLs left as they are; and KaTeX in the places it actually turns up in a post.

import assert from "node:assert/strict";
import test from "node:test";

import {
  absolutizeUrls,
  atomEntry,
  cdata,
  escapeXml,
  isoDay,
  mathToTex,
  rfc822,
  rssItem,
  sitemapDocument,
  unescapeXml,
} from "../index.mjs";

/** Runs `body` with the process in another time zone, so a date read as local time shows up as wrong. */
function inZone(/** @type {string} */ zone, /** @type {() => void} */ body) {
  const saved = process.env.TZ;
  process.env.TZ = zone;
  try {
    body();
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
}

/** One KaTeX expression as KaTeX renders it, inline or display, with `tex` as its annotation. */
function katex(/** @type {string} */ tex, display = false) {
  const inner = `<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true"><span class="base"><span class="mord">x</span></span></span></span>`;
  return display ? `<span class="katex-display">${inner}</span>` : inner;
}

test("xml: CDATA wraps empty text, and every ]]> in long text, so the text reads back whole", () => {
  assert.equal(cdata(""), "<![CDATA[]]>");
  const text = "a]]>b]]]>c".repeat(1000);
  const wrapped = cdata(text);
  const sections = [...wrapped.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map((m) => m[1]);
  assert.equal(sections.join(""), text);
  assert.equal(wrapped.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ""), "");
});

test("xml: a stored date, and the feeds and datetime sitemap that use it, read as UTC whatever zone the machine is in", () => {
  const post = {
    slug: "a",
    title: "A",
    html: "",
    description: null,
    publishAt: "2026-06-21 09:30:00",
    updatedAt: null,
    tags: /** @type {string[]} */ ([]),
  };
  inZone("America/Chicago", () => {
    assert.equal(rfc822("2026-06-21 09:30:00"), "Sun, 21 Jun 2026 09:30:00 GMT");
    assert.equal(rfc822("2026-06-21T09:30:00"), "Sun, 21 Jun 2026 09:30:00 GMT");
    assert.match(
      rssItem(post, "https://x.test"),
      /<pubDate>Sun, 21 Jun 2026 09:30:00 GMT<\/pubDate>/,
    );
    assert.match(
      atomEntry(post, "https://x.test"),
      /<published>2026-06-21T09:30:00.000Z<\/published>/,
    );
    const sitemap = sitemapDocument([{ loc: "https://x.test/a", lastmod: "2026-06-21 09:30:00" }], {
      lastmodFormat: "datetime",
    });
    assert.match(sitemap, /<lastmod>2026-06-21T09:30:00.000Z<\/lastmod>/);
    assert.equal(isoDay("2026-06-21 23:30:00"), "2026-06-21");
  });
  inZone("Asia/Tokyo", () => {
    assert.equal(rfc822("2026-06-21 09:30:00"), "Sun, 21 Jun 2026 09:30:00 GMT");
    assert.equal(isoDay("2026-06-21 00:30:00"), "2026-06-21");
  });
});

test("xml: a Date, an epoch and both stored string forms are the same instant, and a missing or invalid date is the epoch in a feed and nothing in a sitemap", () => {
  const expected = "Sun, 21 Jun 2026 09:30:00 GMT";
  assert.equal(rfc822(new Date("2026-06-21T09:30:00Z")), expected);
  assert.equal(rfc822(Date.UTC(2026, 5, 21, 9, 30)), expected);
  assert.equal(rfc822("2026-06-21T09:30:00Z"), expected);
  assert.equal(rfc822("2026-06-21 09:30:00"), expected);
  assert.equal(rfc822("2026-06-21 09:30:00+02:00"), "Sun, 21 Jun 2026 07:30:00 GMT");
  assert.equal(isoDay(Date.UTC(2026, 5, 21, 23, 59)), "2026-06-21");
  assert.equal(isoDay(new Date("2026-06-21T23:59:00Z")), "2026-06-21");
  assert.equal(isoDay("2026-06-21 00:30:00+02:00"), "2026-06-20");
  const epoch = "Thu, 01 Jan 1970 00:00:00 GMT";
  for (const none of [null, undefined, "", new Date("nope")]) {
    assert.equal(rfc822(none), epoch);
    assert.equal(isoDay(none), null);
  }
});

test("xml: absolute, protocol-relative and document-relative URLs are left alone, in links and in a srcset", () => {
  const srcset = `<img srcset="https://cdn.test/a.png 1x, //cdn.test/b.png 2x, /c.png 3x">`;
  assert.equal(
    absolutizeUrls(srcset, "https://x.test"),
    `<img srcset="https://cdn.test/a.png 1x, //cdn.test/b.png 2x, https://x.test/c.png 3x">`,
  );
  const html = `<a href="https://y.test/a">a</a><a href="b/c">b</a><img src="http://y.test/i.png">`;
  assert.equal(absolutizeUrls(html, "https://x.test"), html);
  assert.equal(absolutizeUrls("", "https://x.test"), "");
  // Single-quoted attributes are read, and escaped code samples are not.
  assert.equal(
    absolutizeUrls(
      `<a href='/x'>&lt;a href="/y"&gt;</a><img src="/i.png" srcset='/i.png 1x, /j.png 2x'>`,
      "https://e.test",
    ),
    `<a href='https://e.test/x'>&lt;a href="/y"&gt;</a><img src="https://e.test/i.png" srcset='https://e.test/i.png 1x, https://e.test/j.png 2x'>`,
  );
});

test("xml: characters XML 1.0 forbids are dropped, and numeric references decode only when XML allows them", () => {
  assert.equal(escapeXml("a\u0000b\u0008c\u000bd\u001fe\uffff\ufffe"), "abcde");
  assert.equal(cdata("a\u000cb"), "<![CDATA[ab]]>");
  assert.equal(escapeXml("a\tb\nc😀"), "a\tb\nc😀");
  assert.equal(unescapeXml("a&amp;lt;&quot;&apos;&gt;"), `a&lt;"'>`);
  assert.equal(
    unescapeXml("&#38;&#x26;&#x1F600;&#0;&#xD800;&#x110000;&#38"),
    "&&\u{1F600}&#0;&#xD800;&#x110000;&#38",
  );
});

test("xml: KaTeX becomes its TeX with its own delimiter, trimmed and escaped as written, and anything it cannot read is left as it was", () => {
  assert.equal(
    mathToTex(` ${katex("a")} then ${katex("b", true)} then ${katex("c")}`),
    " $a$ then $$b$$ then $c$",
  );
  assert.equal(mathToTex(katex("  a &lt; b\n")), "$a &lt; b$");
  const noAnnotation = `<p>${`<span class="katex"><span class="katex-html">x</span></span>`}</p>`;
  assert.equal(mathToTex(noAnnotation), noAnnotation);
  const empty = `<p>${katex("")}</p>`;
  assert.equal(mathToTex(empty), empty);
  const unclosed = `<p>Unclosed: <span class="katex"><span><annotation encoding="application/x-tex">x</annotation></span> and on</p>`;
  assert.equal(mathToTex(unclosed), unclosed);
  const unclosedAtEnd = `ab<span class="katex"><span><annotation encoding="application/x-tex">x</annotation></span>`;
  assert.equal(mathToTex(unclosedAtEnd), unclosedAtEnd);
  assert.equal(mathToTex(`${noAnnotation}${katex("y")}`), `${noAnnotation}$y$`);
});

test("an unterminated tag takes linear time to absolutize, not quadratic", () => {
  const started = Date.now();
  absolutizeUrls(`<a${"x".repeat(80_000)}"`, "https://x.test");
  absolutizeUrls("<a ".repeat(40_000), "https://x.test");
  assert.ok(Date.now() - started < 5000);
});

test("absolutizeUrls still rewrites real tags, and skips a stray `<` or an unterminated quote", () => {
  const o = "https://x.test";
  assert.equal(
    absolutizeUrls('<a class="k" href="/x">t</a>', o),
    `<a class="k" href="${o}/x">t</a>`,
  );
  assert.equal(
    absolutizeUrls("<img src='/i.png' alt=\"a > b\">", o),
    `<img src='${o}/i.png' alt="a > b">`,
  );
  assert.equal(absolutizeUrls('<a <b href="/x">', o), `<a <b href="${o}/x">`);
  assert.equal(absolutizeUrls('<a href="/x', o), '<a href="/x');
});
