import { readSitemapTree } from "./sitemap.mjs";
import { internalLinks, isRedirect, normalize, resolve, sameOrigin } from "./audit-read.mjs";

/** @typedef {import("./audit.mjs").AuditPage} AuditPage */

/** How long one request may take, its body included, before it counts as not answering. */
const TIMEOUT_MS = 30_000;

/** How many redirects `crawlSite` follows from one URL, so a chain is seen hop by hop and a loop ends. */
const MAX_HOPS = 5;

/**
 * @typedef {object} CrawlInput
 * @property {string} origin the production origin; only its URLs are fetched
 * @property {typeof fetch} fetch every request goes through it, so a scheduled job can pass its own (and a test a fake)
 * @property {number} [maxPages] the most pages fetched in all, redirect hops and link checks included (200)
 * @property {string} [sitemapPath] where the sitemap is (`/sitemap.xml`); a sitemap index is followed one level
 */

/** The CLIs' `--from`: a URL on `origin` is fetched from `from` (a preview) at `served(url)`. @param {string} origin @param {string} [from] */
export function fetchFrom(origin, from) {
  const served = (/** @type {string} */ url) => {
    const parsed = new URL(url);
    return from && parsed.origin === origin ? from + parsed.pathname + parsed.search : url;
  };
  /** @type {typeof fetch} */
  const fetcher = (input, init) =>
    fetch(served(input instanceof Request ? input.url : String(input)), init);
  return { served, fetch: fetcher };
}

/**
 * Fetch a site the way an audit crawler does, for `auditPages`: every sitemap URL with `redirect: "manual"`, following up to
 * five redirects itself so each hop is a page and a chain shows; then each same-origin link target those pages name that
 * the sitemap did not, its HTML kept so `auditPages` can tell an indexable page the sitemap left out. Sequential, and never throws: a fetch that fails is a
 * page with status 0 and its error, and each request is given 30 seconds. A browser's fetch hides a manual redirect's status, so run it in a Worker or Node.
 *
 * @param {CrawlInput} input
 * @returns {Promise<{ pages: AuditPage[], sitemap: string[], robots: string | null, lastmods: Record<string, string | null>, truncated: boolean, failedSitemaps: string[] }>}
 *   `robots` is `/robots.txt`'s text, null when it did not load as text; `lastmods` each sitemap URL's `lastmod` (null for
 *   none); pass both to `auditPages`. `truncated` is true when `maxPages` left a URL unfetched, and `failedSitemaps` names the
 *   sitemap files that did not load, so a caller can say which pages were not audited
 */
export async function crawlSite({
  origin,
  fetch: fetcher,
  maxPages = 200,
  sitemapPath = "/sitemap.xml",
}) {
  /** @type {string[]} */
  const failedSitemaps = [];
  const entries = (
    await readSitemapTree(
      (url) => readSitemap(fetcher, url, origin, failedSitemaps),
      new URL(sitemapPath, origin).href,
    )
  ).filter((entry) => sameOrigin(entry.loc, origin));
  const sitemap = [...new Set(entries.map((entry) => entry.loc))];
  /** @type {Record<string, string | null>} */
  const lastmods = {};
  for (const entry of entries) lastmods[entry.loc] ??= entry.lastmod;
  const robots = await readRobots(fetcher, origin);
  /** @type {AuditPage[]} */
  const pages = [];
  const seen = new Set();
  let truncated = false;

  for (let url of sitemap) {
    /** @type {string[]} */
    const chain = [];
    for (
      let hop = 0;
      hop <= MAX_HOPS && pages.length < maxPages && !seen.has(normalize(url));
      hop++
    ) {
      seen.add(normalize(url));
      const page = await fetchPage(fetcher, url);
      if (chain.length > 0) page.redirectedFrom = [...chain];
      pages.push(page);
      const next = isRedirect(page) ? resolve(page.location, url) : null;
      if (!next || new URL(next).origin !== origin) break;
      chain.push(url);
      url = next;
    }
    if (pages.length >= maxPages && !seen.has(normalize(url))) truncated = true;
  }

  for (const page of pages.filter((each) => each.html !== undefined)) {
    for (const url of internalLinks(/** @type {string} */ (page.html), page.url, origin)) {
      if (seen.has(normalize(url))) continue;
      if (pages.length >= maxPages)
        return { pages, sitemap, robots, lastmods, truncated: true, failedSitemaps };
      seen.add(normalize(url));
      pages.push(await fetchPage(fetcher, url));
    }
  }
  return { pages, sitemap, robots, lastmods, truncated, failedSitemaps };
}

/** @param {typeof fetch} fetcher @param {string} origin @returns {Promise<string | null>} */
async function readRobots(fetcher, origin) {
  try {
    const response = await fetcher(`${origin}/robots.txt`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok || !/text\/plain/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}

/** A same-origin sitemap's text, or "" when it is not on `origin` or does not load (added to `failed`). @param {typeof fetch} fetcher @param {string} url @param {string} origin @param {string[]} failed */
async function readSitemap(fetcher, url, origin, failed) {
  if (!sameOrigin(url, origin)) return "";
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) return await response.text();
    await response.body?.cancel();
  } catch {
    // An unreachable sitemap lists nothing.
  }
  failed.push(url);
  return "";
}

/** @param {typeof fetch} fetcher @param {string} url @returns {Promise<AuditPage>} */
async function fetchPage(fetcher, url) {
  try {
    const response = await fetcher(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    /** @type {Record<string, string>} */
    const headers = {};
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
    /** @type {AuditPage} */
    const page = { url, status: response.status, headers };
    if (headers.location) page.location = headers.location;
    // A page with no Content-Type is not known to be HTML: only text/html and application/xhtml+xml are read as pages.
    if (
      response.status === 200 &&
      /^(?:text\/html|application\/xhtml\+xml)\b/i.test(headers["content-type"] ?? "")
    )
      page.html = await response.text();
    else await response.body?.cancel();
    return page;
  } catch (error) {
    return { url, status: 0, error: error instanceof Error ? error.message : String(error) };
  }
}
