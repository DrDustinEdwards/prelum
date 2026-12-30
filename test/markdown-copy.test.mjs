// The Markdown copies every site serves through one wrapper: a mistake here ships silently on every site at once.

import assert from "node:assert/strict";
import test from "node:test";

import { annotation } from "../annotation.mjs";
import { htmlToMarkdown, markdownCopies } from "../markdown-copy.mjs";

const ORIGIN = "https://example.com";

const page = (
  /** @type {string} */ title,
  /** @type {string} */ body,
  /** @type {string} */ extra = "",
) => `<!doctype html>
<html><head><title>${title} | Sample</title><meta property="og:title" content="${title}"><meta name="description" content="About ${title}.">
<link rel="canonical" href="${ORIGIN}/${title.toLowerCase()}">${extra}<script>var secret = 1;</script></head>
<body><header><nav><a href="/">Home</a></nav></header><main><h1>${title}</h1>${body}</main><footer>Footer</footer></body></html>`;

/** A site with two pages, its own copy of one, a redirect, and a sitemap. @type {(request: Request) => Promise<Response>} */
const site = async (request) => {
  const { pathname } = new URL(request.url);
  const html = (/** @type {string} */ body) =>
    new Response(body, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=60",
        "X-Frame-Options": "DENY",
        Vary: "Cookie",
      },
    });
  if (pathname === "/about")
    return html(
      page(
        "About",
        '<p>Read <a href="/notes">the notes</a>.</p><button>Menu</button><div hidden>gone</div>',
      ),
    );
  if (pathname === "/private")
    return html(page("Private", "<p>Hush.</p>", '<meta name="robots" content="noindex">'));
  if (pathname === "/old")
    return new Response(null, { status: 301, headers: { Location: "/about" } });
  if (pathname === "/own.md")
    return new Response("# Own\n", { headers: { "Content-Type": "text/markdown" } });
  if (pathname === "/llms.txt")
    return new Response(
      "# Sample\n\n> A sample site.\n\nIntro line.\n\n## Pages\n\n- [About](https://example.com/about)\n",
    );
  if (pathname === "/sitemap.xml")
    return new Response(
      `<urlset><url><loc>${ORIGIN}/about</loc></url><url><loc>${ORIGIN}/private</loc></url></urlset>`,
    );
  return new Response("Not found", { status: 404 });
};
const wrapped = markdownCopies(site, { origin: ORIGIN });
const get = (/** @type {string} */ path, /** @type {Record<string, string>} */ headers = {}) =>
  wrapped(new Request(`${ORIGIN}${path}`, { headers }));

test("a page's copy is its main text only, with absolute links, fenced code kept whole, and the title as its one top heading", () => {
  const copy = htmlToMarkdown(
    page(
      "About",
      '<h2>Part</h2><p>See <a href="/notes">notes</a>.</p><nav>skip</nav><svg><text>chart</text></svg>',
    ),
    { base: ORIGIN },
  );
  assert.equal(copy.title, "About");
  assert.equal(copy.description, "About About.");
  assert.equal(copy.canonical, `${ORIGIN}/about`);
  assert.equal(copy.markdown, `## Part\n\nSee [notes](${ORIGIN}/notes).`);

  // Blank lines in fenced code stay, and a malformed canonical is ignored.
  const code = htmlToMarkdown(
    `<html><head><title>T</title><link rel="canonical" href="http://[bad"></head><body><main><p>a</p><pre><code>x\n\n\n\ny</code></pre></main></body></html>`,
    { base: "https://e.test/p" },
  );
  assert.ok(code.markdown.includes("x\n\n\n\ny"));
  assert.equal(code.canonical, undefined);
});

test("/path.md and Accept: text/markdown answer the copy; a browser gets the HTML, told where the copy is", async () => {
  const md = await get("/old.md");
  assert.equal(md.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(md.headers.get("Link"), `<${ORIGIN}/about>; rel="canonical"`);
  assert.equal(md.headers.get("Vary"), "Cookie");
  assert.equal(md.headers.get("X-Frame-Options"), "DENY");
  const text = await md.text();
  assert.match(
    text,
    /^# About\n\n> About About\.\n\nSource: https:\/\/example\.com\/about\n\nRead \[the notes\]\(https:\/\/example\.com\/notes\)\.\n$/,
  );

  const negotiated = await get("/about", { Accept: "text/markdown, text/html;q=0.5" });
  assert.equal(negotiated.headers.get("Vary"), "Cookie, Accept");
  assert.equal(await negotiated.text(), text);

  const browser = await get("/about", { Accept: "text/html,*/*;q=0.8" });
  assert.match(browser.headers.get("Content-Type") ?? "", /^text\/html/);
  assert.match(
    browser.headers.get("Link") ?? "",
    /<https:\/\/example\.com\/about\.md>; rel="alternate"; type="text\/markdown"/,
  );
  assert.equal((await get("/own.md")).headers.get("Content-Type"), "text/markdown");
  assert.equal((await get("/missing.md")).status, 404);
});

test("llms-full.txt is built from llms.txt and the sitemap, without noindex pages", async () => {
  const full = await (await get("/llms-full.txt")).text();
  assert.ok(full.startsWith("# Sample\n\n> A sample site.\n\nIntro line.\n"), full);
  assert.match(full, /# About\n/);
  assert.doesNotMatch(full, /Private|Hush/);
});

test("llms-full.txt leaves out a page whose header says noindex, and a build with a part unread is not cached", async () => {
  /** @type {Response[]} */
  const kept = [];
  const globals = /** @type {any} */ (globalThis);
  globals.caches = {
    default: {
      match: async () => undefined,
      put: async (/** @type {Request} */ _, /** @type {Response} */ response) =>
        kept.push(response),
    },
  };
  try {
    let down = "";
    const flaky = markdownCopies(
      async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === down) return new Response("Down", { status: 503 });
        const response = await site(request);
        if (pathname === "/about") response.headers.set("X-Robots-Tag", "noindex");
        return response;
      },
      { origin: ORIGIN },
    );
    const full = () => flaky(new Request(`${ORIGIN}/llms-full.txt`));
    assert.doesNotMatch(await (await full()).text(), /# About\n/);
    assert.equal(kept.length, 1);
    for (const path of ["/llms.txt", "/sitemap.xml", "/about"]) {
      down = path;
      assert.equal((await full()).headers.get("Cache-Control"), "no-store", path);
      assert.equal(kept.length, 1, path);
    }
  } finally {
    delete globals.caches;
  }
});

test("llms-full.txt is built without the first visitor's Cookie or language, and a sitemap index that lists itself ends", async () => {
  /** @type {(string | null)[]} */
  const seen = [];
  const looping = markdownCopies(
    async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname !== "/llms-full.txt")
        seen.push(request.headers.get("Cookie") ?? request.headers.get("Accept-Language"));
      if (pathname === "/sitemap.xml")
        return new Response(
          `<sitemapindex><sitemap><loc>${ORIGIN}/sitemap.xml</loc></sitemap></sitemapindex>`,
        );
      return site(request);
    },
    { origin: ORIGIN },
  );
  const response = await looping(
    new Request(`${ORIGIN}/llms-full.txt`, {
      headers: { Cookie: "session=1", "Accept-Language": "fr" },
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(seen.filter(Boolean), []);
});

test("an annotation carries a crawled newline as text, never as a second workflow command", () => {
  const line = annotation("error", "a:b", "https://x.test/ 100% x\n::stop-commands::tok");
  assert.ok(!line.includes("\n"));
  assert.equal(line, "::error title=a%3Ab::https://x.test/ 100%25 x%0A::stop-commands::tok");
});

test("llmsFullSkip keeps a page's copy but leaves it out of llms-full.txt, and siteMarkdown: false makes the copy without asking the site for the .md path", async () => {
  const skipping = markdownCopies(site, {
    origin: ORIGIN,
    llmsFullSkip: (path) => path === "/about",
  });
  const full = await (await skipping(new Request(`${ORIGIN}/llms-full.txt`))).text();
  assert.doesNotMatch(full, /# About\n/);
  assert.match(await (await skipping(new Request(`${ORIGIN}/about.md`))).text(), /^# About\n/);

  /** @type {string[]} */
  const asked = [];
  const quiet = markdownCopies(
    /** @param {Request} request */
    (request) => {
      asked.push(new URL(request.url).pathname);
      return site(request);
    },
    { origin: ORIGIN, siteMarkdown: false },
  );
  const made = await quiet(new Request(`${ORIGIN}/about.md`));
  assert.match(await made.text(), /^# About\n/);
  assert.deepEqual(asked, ["/about"]);
});

test("a static site's copies are written at build and served as files, with no parser in the Worker", async () => {
  const { mkdtemp, readFile, writeFile, mkdir } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "prelum-md-"));
  await mkdir(join(dir, "guide"));
  await writeFile(join(dir, "index.html"), page("Home", "<p>Welcome.</p>"));
  await writeFile(join(dir, "guide", "index.html"), page("Guide", "<p>Steps.</p>"));
  await writeFile(
    join(dir, "private.html"),
    page("Private", "<p>Hush.</p>", '<meta name="robots" content="noindex">'),
  );
  await writeFile(join(dir, "404.html"), page("Missing", "<p>None.</p>"));
  await writeFile(join(dir, "llms.txt"), "# Sample\n\n> A sample site.\n");
  await writeFile(
    join(dir, "sitemap.xml"),
    `<urlset><url><loc>${ORIGIN}/guide</loc></url><url><loc>${ORIGIN}/</loc></url></urlset>`,
  );
  const { writeMarkdownCopies } = await import("../markdown-files.mjs");
  assert.deepEqual(await writeMarkdownCopies({ dir, origin: ORIGIN }), ["/guide", "/"]);
  assert.match(await readFile(join(dir, "guide.md"), "utf8"), /^# Guide\n[\s\S]*Steps\.\n$/);
  assert.ok(
    (await readFile(join(dir, "llms-full.txt"), "utf8")).indexOf("# Guide") <
      (await readFile(join(dir, "llms-full.txt"), "utf8")).indexOf("# Home"),
  );

  const { serveMarkdownCopies } = await import("../llms.mjs");
  const files = serveMarkdownCopies(
    async (/** @type {Request} */ request) => {
      const { pathname } = new URL(request.url);
      const name =
        pathname === "/"
          ? "index.html"
          : pathname.endsWith(".md")
            ? pathname.slice(1)
            : `${pathname.slice(1)}/index.html`;
      try {
        return new Response(await readFile(join(dir, name)), {
          headers: {
            "Content-Type": name.endsWith(".html") ? "text/html" : "application/octet-stream",
          },
        });
      } catch {
        return new Response("nf", { status: 404 });
      }
    },
    { origin: ORIGIN },
  );
  const md = await files(new Request(`${ORIGIN}/guide.md`));
  assert.equal(md.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(md.headers.get("Link"), `<${ORIGIN}/guide>; rel="canonical"`);
  const slashed = serveMarkdownCopies(
    async (/** @type {Request} */ request) =>
      new Response(request.method === "HEAD" ? null : `# A\n\nSource: ${ORIGIN}/a/\n`),
    { origin: ORIGIN },
  );
  for (const method of ["GET", "HEAD"])
    assert.equal(
      (await slashed(new Request(`${ORIGIN}/a.md`, { method }))).headers.get("Link"),
      `<${ORIGIN}/a/>; rel="canonical"`,
    ); // the page's own address, slash kept
  const negotiated = await files(
    new Request(`${ORIGIN}/guide`, { headers: { Accept: "text/markdown" } }),
  );
  assert.equal(negotiated.headers.get("Vary"), "Accept");
  assert.match(await negotiated.text(), /^# Guide/);
  const browser = await files(new Request(`${ORIGIN}/`, { headers: { Accept: "text/html" } }));
  assert.match(browser.headers.get("Link") ?? "", /index\.md>; rel="alternate"/);
});

test("writeMarkdownCopies and writeSitemapLastmod: a file that is there and cannot be read is an error, not a missing one", async () => {
  const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "prelum-md-"));
  await mkdir(join(dir, "sitemap.xml"));
  const { writeMarkdownCopies, writeSitemapLastmod } = await import("../markdown-files.mjs");
  await assert.rejects(writeMarkdownCopies({ dir, origin: ORIGIN }), { code: "EISDIR" });

  // A page's copy, which the lastmod step would otherwise leave undated.
  const site = await mkdtemp(join(tmpdir(), "prelum-md-"));
  await writeFile(
    join(site, "sitemap.xml"),
    `<urlset><url><loc>${ORIGIN}/guide</loc></url></urlset>`,
  );
  await mkdir(join(site, "guide.md"));
  await assert.rejects(writeSitemapLastmod({ dir: site, origin: ORIGIN }), { code: "EISDIR" });
});
