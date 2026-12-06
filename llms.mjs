import { plainTextResponse } from "./robots.mjs";

/**
 * @typedef {object} LlmsLink
 * @property {string} title
 * @property {string} url
 * @property {string} [description]
 */

/**
 * @typedef {object} LlmsLinkSection
 * @property {string} heading
 * @property {LlmsLink[]} links
 */

/**
 * @typedef {object} LlmsProseSection
 * @property {string} heading
 * @property {string[]} body paragraphs, kept as written and separated by a blank line
 */

/** @typedef {LlmsLinkSection | LlmsProseSection} LlmsSection */

/**
 * The llms.txt skeleton (llmstxt.org): title, a blockquote summary, optional intro paragraphs, then H2 sections of link lists.
 * A link's title is Markdown link text, so `[` and `]` are escaped; everything else is kept as written, because the titles are
 * prose and the sites' own files carry quotes and ampersands in them. A section with no links is dropped rather than left a
 * bare heading. A prose section (`body` in place of `links`) is its heading, a blank line, then its paragraphs as written, for a
 * file that mixes prose with its lists; one with no paragraphs is dropped the same way.
 *
 * @param {{ title: string, summary: string, intro?: string[], sections: LlmsSection[] }} doc
 * @returns {string}
 */
export function llmsDocument(doc) {
  const blocks = llmsHeader(doc);
  for (const section of doc.sections) {
    if ("body" in section) {
      if (section.body.length > 0) blocks.push(`## ${section.heading}`, ...section.body);
    } else if (section.links.length > 0) {
      blocks.push(`## ${section.heading}\n${section.links.map(llmsLink).join("\n")}`);
    }
  }
  return `${blocks.join("\n\n")}\n`;
}

/** The title, summary and intro llms.txt and llms-full.txt both open with. @param {{ title: string, summary: string, intro?: string[] }} doc */
function llmsHeader(doc) {
  const summary = oneLine(doc.summary).trim();
  return [`# ${oneLine(doc.title)}`, ...(summary ? [`> ${summary}`] : []), ...(doc.intro ?? [])];
}

/** @param {string} text */
const oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, " ");

/**
 * @param {LlmsLink} link
 * @returns {string}
 */
export function llmsLink(link) {
  // One line per link: a newline in the title or description would end the list item, and a ")" in the URL would end the link.
  const title = oneLine(link.title).replace(/[[\]]/g, (bracket) => "\\" + bracket);
  const url = link.url.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
  return `- [${title}](${url})${link.description ? `: ${oneLine(link.description)}` : ""}`;
}

/*
 * llms-full.txt and the Markdown copy of each page, after Cloudflare's Nimbus (https://github.com/cloudflare/nimbus,
 * packages/nimbus-docs/src/_internal/llms-full.ts and markdown-negotiation.ts). `prefersMarkdown` is Nimbus's code; the rest
 * follows its format. Nimbus is MIT licensed:
 *
 *   MIT License Copyright (c) 2025 Cloudflare, Inc.
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
 *   files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
 *   modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 *   Software is furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
 *   Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 *   WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 *   COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
 *   ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

/**
 * @typedef {object} LlmsPage
 * @property {string} title
 * @property {string} url the page's absolute URL
 * @property {string} [description]
 * @property {string} markdown the page's body as Markdown, frontmatter already stripped; its headings start at `##`
 */

/**
 * One page as Markdown: its title as the `#` heading, the description as a blockquote, the page's URL, then the body. The
 * same text is the page's `.md` copy and its part of llms-full.txt, so the two cannot disagree. A line break in the title or
 * description becomes a space, so neither can end its line early.
 *
 * @param {LlmsPage} page
 * @returns {string}
 */
export function markdownPage(page) {
  const blocks = [`# ${oneLine(page.title)}`];
  if (page.description) blocks.push(`> ${oneLine(page.description)}`);
  blocks.push(`Source: ${page.url}`);
  if (page.markdown.trim()) blocks.push(page.markdown.trim());
  return `${blocks.join("\n\n")}\n`;
}

/**
 * llms-full.txt (llmstxt.org): the same title, summary and intro as llms.txt, then every page in full, each as `markdownPage`
 * writes it. Pages keep the caller's order, so the file is byte for byte the same on every build of the same pages.
 *
 * @param {{ title: string, summary: string, intro?: string[], pages: LlmsPage[] }} doc
 * @returns {string}
 */
export function llmsFullDocument(doc) {
  return [`${llmsHeader(doc).join("\n\n")}\n`, ...doc.pages.map(markdownPage)].join("\n");
}

/**
 * Where a page's Markdown copy lives: `/writing/post` is `/writing/post.md`, and the home page is `/index.md`.
 *
 * @param {string} path
 * @returns {string}
 */
export function markdownPath(path) {
  const bare = path.replace(/\/+$/, "");
  return bare ? `${bare}.md` : "/index.md";
}

/** `markdownPath` read back: `/writing/post.md` is `/writing/post`, `/index.md` is `/`. @param {string} path */
export const pageOfMarkdown = (path) => (path === "/index.md" ? "/" : path.slice(0, -3));

/** A page's HTML with `Vary: Accept` and a `Link` naming its Markdown copy. @param {Response} response @param {string} origin no trailing slash @param {string} path */
export function withMarkdownLink(response, origin, path) {
  const out = new Response(response.body, response);
  out.headers.append("Vary", "Accept");
  out.headers.append(
    "Link",
    `<${origin}${markdownPath(path)}>; rel="alternate"; type="text/markdown"`,
  );
  return out;
}

/**
 * Whether a request's Accept header prefers Markdown over HTML (RFC 9110). Markdown wins only when `text/markdown` is
 * acceptable and outranks every HTML and wildcard range; a tie or an unreadable header keeps HTML, so a browser never gets
 * Markdown by accident. Nimbus's `prefersMarkdown`. Takes the header's value or the request itself.
 *
 * @param {Request | string | null | undefined} accept
 * @returns {boolean}
 */
export function prefersMarkdown(accept) {
  if (accept && typeof accept !== "string") accept = accept.headers.get("Accept");
  if (!accept) return false;
  let markdown = 0;
  let html = 0;
  for (const range of accept.split(",")) {
    const [rawType = "", ...params] = range.toLowerCase().split(";");
    const type = rawType.trim();
    if (!/^[\w.+-]+\/[\w.+*-]+$|^\*\/\*$/.test(type)) continue;
    const q = params
      .map((param) => param.trim())
      .find((param) => /^q\s*=/.test(param))
      ?.replace(/^q\s*=\s*/, "");
    if (q !== undefined && !/^(0(\.\d{0,3})?|1(\.0{0,3})?)$/.test(q)) return false;
    const weight = q === undefined ? 1 : Number(q);
    if (type === "text/markdown") markdown = Math.max(markdown, weight);
    else if (type === "text/html" || type === "text/*" || type === "*/*")
      html = Math.max(html, weight);
  }
  return markdown > 0 && markdown > html;
}

/**
 * @typedef {object} MarkdownResponseOptions
 * @property {string} [canonical] the HTML page's absolute URL, sent as `Link: <url>; rel="canonical"`
 * @property {string[]} [links] more `Link` values, written after the canonical one (a license, say)
 * @property {boolean} [vary] `Vary: Accept`, true by default; false for a copy served only at its own `.md` URL, so a cache
 *   keeps it as one entry
 * @property {Record<string, string>} [headers] added, e.g. the site's cache policy
 */

/**
 * The response for a page's Markdown copy, from its `.md` route or from the page's own route when `prefersMarkdown` is true.
 * `Vary: Accept` tells a cache the page's URL has two forms; the page's HTML response needs it too. A copy that only its `.md`
 * URL serves has one form, so a site that stores it in a cache keyed without Accept passes `vary: false`. With `canonical`, a
 * `Link: rel="canonical"` header points search engines at the HTML page, so the copy never competes with it.
 *
 * @param {string} markdown what `markdownPage` wrote
 * @param {MarkdownResponseOptions} [options]
 * @returns {Response}
 */
export function markdownResponse(markdown, options = {}) {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  if (options.vary !== false) headers.append("Vary", "Accept");
  const links = [
    ...(options.canonical ? [`<${options.canonical}>; rel="canonical"`] : []),
    ...(options.links ?? []),
  ];
  if (links.length > 0) headers.set("Link", links.join(", "));
  return new Response(markdown, { headers });
}

/**
 * Wraps a static site's Worker so it serves the Markdown copies `writeMarkdownCopies` (`./markdown-files`) wrote at build
 * time, with no HTML parser in the Worker: `/path.md` gets `Content-Type: text/markdown; charset=utf-8` and a
 * `Link: rel="canonical"` to its page; a page asked for with `Accept: text/markdown` preferred answers its `.md` file, with
 * `Vary: Accept`, or its HTML when it has none; and every HTML page gains `Vary: Accept` and a
 * `Link: rel="alternate"; type="text/markdown"` naming its copy. llms-full.txt is a file like any other. A rendered site,
 * whose pages are not files, uses `markdownCopies` from `./markdown-copy` instead.
 *
 * @template {(request: Request, ...rest: any[]) => Promise<Response> | Response} F
 * @param {F} fetch
 * @param {{ origin: string, skip?: (path: string) => boolean }} options
 * @returns {F}
 */
export function serveMarkdownCopies(fetch, { origin, skip = () => false }) {
  const base = origin.replace(/\/$/, "");
  /** @param {Request} request @param {any[]} rest */
  const wrapped = async (request, ...rest) => {
    const response = await fetch(request, ...rest);
    if (request.method !== "GET" && request.method !== "HEAD") return response;
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.endsWith(".md")) {
      if (response.status !== 200) return response;
      // The page's own address is the copy's `Source:` line: the path alone cannot say whether it ends in a slash.
      const full =
        request.method === "HEAD"
          ? await fetch(new Request(request, { method: "GET" }), ...rest)
          : response.clone();
      const text = await full.text();
      // The `Source:` line is the page's address only when it is an http(s) address on this site; anything else could add links to the header.
      const claimed = /^Source: (\S+)$/m.exec(text)?.[1];
      const source = (() => {
        try {
          const url = new URL(claimed ?? "");
          return /^https?:$/.test(url.protocol) && url.origin === new URL(base).origin
            ? url.href
            : undefined;
        } catch {
          return undefined;
        }
      })();
      const out = new Response(response.body, response);
      out.headers.set("Content-Type", "text/markdown; charset=utf-8");
      out.headers.set("Link", `<${source ?? `${base}${pageOfMarkdown(path)}`}>; rel="canonical"`);
      return out;
    }
    if (
      response.status !== 200 ||
      !(response.headers.get("Content-Type") ?? "").startsWith("text/html") ||
      skip(path)
    )
      return response;
    if (prefersMarkdown(request)) {
      const headers = new Headers(request.headers);
      headers.set("Accept", "text/markdown");
      const copy = await fetch(
        new Request(new URL(markdownPath(path), url), { method: request.method, headers }),
        ...rest,
      );
      if (copy.status === 200) {
        void response.body?.cancel();
        const out = new Response(copy.body, copy);
        out.headers.set("Content-Type", "text/markdown; charset=utf-8");
        out.headers.append("Vary", "Accept");
        out.headers.set("Link", `<${base}${path}>; rel="canonical"`);
        return out;
      }
      void copy.body?.cancel();
    }
    return withMarkdownLink(response, base, path);
  };
  return /** @type {F} */ (/** @type {unknown} */ (wrapped));
}

/**
 * @typedef {{ title: string, summary: string, intro?: string[], sections: LlmsSection[] } | { body: string }} LlmsContent
 * the document's parts for `llmsDocument`, or a file the site already has (one written by hand, say) as `body`
 */

/**
 * /llms.txt as a whole response: `llmsDocument`, or the site's own text, with `plainTextResponse`'s headers from `robots`
 * (UTF-8, the shared cache lifetime, the TDMRep header, `no-store` on a preview) and `X-Robots-Tag: noindex`: the file is a
 * guide for machines, and search results should show the pages it lists.
 *
 * @param {LlmsContent & import("./robots.mjs").PlainTextOptions} input
 * @returns {Response}
 */
export function llmsResponse(input) {
  return plainTextResponse("body" in input ? input.body : llmsDocument(input), {
    ...input,
    noindex: true,
  });
}
