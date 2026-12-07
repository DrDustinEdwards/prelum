import { sha256Hex } from "@dustinedwards/site-runtime/encoding";

import { sitemapEntries } from "./sitemap.mjs";

// Any one engine shares a submission with the rest. Measured from a Worker (2026-12-07): Yandex accepts, Seznam accepts until a
// burst of pings, then answers 429, and api.indexnow.org and Bing answer 429 every time, so they are not asked.
const ENDPOINTS = ["https://yandex.com/indexnow", "https://search.seznam.cz/indexnow"];
// When every engine answers 429 (a rate limit), the round is tried again after each of these waits, in milliseconds.
const RETRY_AFTER_MS = [2_000, 6_000];
// The protocol takes at most 10,000 URLs in one POST.
const MAX_URLS = 10_000;

/**
 * @typedef {object} IndexNowInput
 * @property {string} origin the production origin; IndexNow refuses a URL on any other host, so those are dropped
 * @property {string} key the site's IndexNow key, served as the whole body of `keyLocation`
 * @property {string[]} urls the changed pages
 * @property {string} [keyLocation] defaults to `${origin}/${key}.txt`
 * @property {string} [from] the URL of the request that made the change; a request on any other origin (localhost, a
 *   workers.dev preview) sends nothing
 * @property {typeof fetch} [fetch]
 * @property {(ms: number) => Promise<void>} [wait] waits between rounds when every engine said 429; defaults to a timer
 * @property {(entry: { urls: number, attempts: Array<{ endpoint: string, status?: number, error?: string }> }) => void} [log]
 *   called when no engine took a submission, with each engine's answer (its HTTP status, or the network error), so a failed
 *   ping explains itself instead of only resolving false
 */

/**
 * Tell Bing, Yandex and the other IndexNow engines that pages changed, instead of waiting for their next crawl. Never throws:
 * a network error or a non-2xx answer resolves to false, since a missed ping only means the engine finds the page on its own
 * schedule. On Workers, hand the promise to `ctx.waitUntil` so the response never waits on it.
 *
 * @param {IndexNowInput} input
 * @returns {Promise<boolean>}
 */
export async function submitIndexNow({
  origin: givenOrigin,
  key,
  urls,
  keyLocation,
  from,
  fetch: fetcher = fetch,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log,
}) {
  try {
    const origin = givenOrigin.replace(/\/+$/, "");
    if (from !== undefined && new URL(from).origin !== origin) return false;
    const urlList = urls.filter((url) => url.startsWith(`${origin}/`));
    if (urlList.length === 0) return false;
    let ok = true;
    for (let i = 0; i < urlList.length; i += MAX_URLS) {
      const init = {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          host: new URL(origin).host,
          key,
          keyLocation: keyLocation ?? `${origin}/${key}.txt`,
          urlList: urlList.slice(i, i + MAX_URLS),
        }),
      };
      /** @type {Array<{ endpoint: string, status?: number, error?: string }>} */
      const attempts = [];
      let response;
      for (let round = 0; ; round++) {
        let limited = true;
        for (const endpoint of ENDPOINTS) {
          /** @type {string | undefined} */
          let error;
          response = await fetcher(endpoint, init).catch((e) => {
            error = String(e?.message ?? e);
            return null;
          });
          attempts.push(
            response
              ? { endpoint, status: response.status }
              : { endpoint, error: error ?? "no answer" },
          );
          if (response?.ok) break;
          if (response?.status !== 429) limited = false;
        }
        if (response?.ok || !limited || round >= RETRY_AFTER_MS.length) break;
        await wait(RETRY_AFTER_MS[round]);
      }
      if (!response?.ok) log?.({ urls: urlList.length, attempts });
      ok = !!response?.ok && ok;
    }
    return ok;
  } catch {
    return false;
  }
}

/**
 * Submit `urls` only when the set differs from the one last submitted, for a page that rebuilds the whole set on each
 * request (a sitemap): the sorted set's SHA-256 is kept in `kv` under `hashKey`, and it is written only once the
 * submission went, so a failed ping is tried again on the next request instead of being lost. Never throws, as
 * `submitIndexNow`; true when the set changed and was submitted.
 *
 * @param {IndexNowInput & { kv: { get(key: string): Promise<string | null>, put(key: string, value: string): Promise<void> }, hashKey: string }} input
 * @returns {Promise<boolean>}
 */
export async function submitIndexNowIfChanged({ kv, hashKey, ...input }) {
  try {
    const hash = await sha256Hex([...input.urls].sort().join("\n"));
    if (hash === (await kv.get(hashKey))) return false;
    if (!(await submitIndexNow(input))) return false;
    await kv.put(hashKey, hash);
    return true;
  } catch {
    return false;
  }
}

/**
 * The key file IndexNow fetches to prove the site owns its URLs: `/<key>.txt`, whose whole body is the key, with no
 * newline (IndexNow compares the body with the key and silently rejects a submission when they differ). The key is public
 * by the protocol's design, so a site commits it as a constant. `headers` adds to or replaces the Content-Type.
 *
 * @param {string} key
 * @param {HeadersInit} [headers]
 * @returns {Response}
 */
export function keyFileResponse(key, headers) {
  const merged = new Headers({ "Content-Type": "text/plain; charset=utf-8" });
  for (const [name, value] of new Headers(headers)) merged.set(name, value);
  return new Response(key, { headers: merged });
}

/**
 * The URLs of a sitemap whose `<lastmod>` falls within `days` of `now`, for a static site that tells IndexNow after a
 * deploy which pages changed. A sitemap with no lastmod at all gives every URL: a small static site sends its whole list.
 *
 * @param {string} xml
 * @param {{ days?: number, now?: Date }} [options]
 * @returns {string[]}
 */
export function recentSitemapUrls(xml, options = {}) {
  if (/<sitemapindex\b/i.test(xml))
    throw new Error(
      "recentSitemapUrls: this is a sitemap index; read its children (readSitemapTree) and pass the entries to recentEntryUrls",
    );
  return recentEntryUrls(sitemapEntries(xml), options);
}

/**
 * `recentSitemapUrls` for entries already read, such as the whole tree of a sitemap index from `readSitemapTree`.
 *
 * @param {Array<{ loc: string, lastmod: string | null }>} entries
 * @param {{ days?: number, now?: Date }} [options]
 * @returns {string[]}
 */
export function recentEntryUrls(entries, { days = 2, now = new Date() } = {}) {
  const dated = entries.some((entry) => entry.lastmod);
  const since = now.getTime() - days * 86_400_000;
  return entries
    .filter(
      (entry) => entry.loc && (!dated || (entry.lastmod && Date.parse(entry.lastmod) >= since)),
    )
    .map((entry) => /** @type {string} */ (entry.loc));
}
