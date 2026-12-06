import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { htmlToMarkdown } from "./markdown-html.mjs";

/**
 * @typedef {Record<string, { hash: string, lastmod: string }>} PageRecord each page's content hash and the day it last changed
 */

/**
 * When each page of a static build last changed, for the sitemap's `lastmod`. Google uses `lastmod` only when it is consistently
 * accurate (https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), and a build date on every page is
 * not that. So a page whose text is the same as in the record of the live build keeps the date that record gave it, a changed one
 * gets `today`, and a page the record has never seen gets `today` too, the day it was first published. The record is written to the
 * build (a `build.json`) and read back from the live site on the next one: `readPageRecord`.
 *
 * @param {Array<[string, string]>} pages each page's path and HTML
 * @param {PageRecord | undefined} previous the live build's record, or undefined when there is none yet
 * @param {string} today `YYYY-MM-DD`
 * @param {{ ignore?: string[] }} [options] text to leave out before hashing, such as a build date the pages print
 * @returns {PageRecord}
 */
export function pageDates(pages, previous, today, options = {}) {
  /** @type {PageRecord} */
  const record = {};
  for (const [path, html] of pages) {
    let text = html;
    for (const part of options.ignore ?? []) if (part) text = text.replaceAll(part, "");
    const hash = createHash("sha256").update(text).digest("hex");
    const before = previous?.[path];
    // A date from the earlier record is kept only when it is a day: the sitemap writes it as it is.
    const kept = before && before.hash === hash && /^\d{4}-\d{2}-\d{2}$/.test(before.lastmod);
    record[path] = {
      hash,
      lastmod: kept ? /** @type {{ lastmod: string }} */ (before).lastmod : today,
    };
  }
  return record;
}

/**
 * The live build's page record: `undefined` when there is none (a 404, a missing file, a first deploy), and an error when the
 * record cannot be read, since a build that carried on would date every page today.
 *
 * @param {string} source an https address or a file path
 * @returns {Promise<PageRecord | undefined>}
 */
export async function readPageRecord(source) {
  let text;
  if (source.startsWith("https://")) {
    const response = await fetch(source, { headers: { accept: "application/json" } });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${source}: ${response.status}`);
    text = await response.text();
  } else {
    try {
      text = readFileSync(source, "utf8");
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return undefined;
      throw error;
    }
  }
  const pages = JSON.parse(text)?.pages;
  return pages && typeof pages === "object" ? pages : undefined;
}

/**
 * A rendered site's pages that no database row dates (its code-backed marketing, docs and hub pages), tracked by what they say:
 * run it from a cron job. Each path is read as Markdown (`read`, such as the site's own handler answering `<path>.md`), hashed
 * and compared with the record `load` returns, and `pageDates` keeps the date of every page whose text is unchanged. A path
 * `read` cannot read (it returns null) keeps the record's entry, so a page that fails to render one night is not dated today.
 * `save` is called only when the record changed.
 *
 * @param {{ paths: string[], read: (path: string) => Promise<string | null>, load: () => Promise<PageRecord | undefined>, save: (record: PageRecord) => Promise<void>, today?: string }} options
 * @returns {Promise<{ record: PageRecord, changed: boolean }>}
 */
export async function trackPageDates({ paths, read, load, save, today }) {
  const day = today ?? new Date().toISOString().slice(0, 10);
  const previous = await load();
  /** @type {Array<[string, string]>} */
  const pages = [];
  /** @type {PageRecord} */
  const kept = {};
  for (const path of paths) {
    const text = await read(path);
    if (text !== null) pages.push([path, text]);
    else if (previous?.[path]) kept[path] = previous[path];
  }
  const record = { ...kept, ...pageDates(pages, previous, day) };
  const changed = JSON.stringify(record) !== JSON.stringify(previous);
  if (changed) await save(record);
  return { record, changed };
}

/**
 * A page record in one KV key, as `trackPageDates` loads and saves it.
 *
 * @param {{ get(key: string): Promise<string | null>, put(key: string, value: string): Promise<unknown> }} kv
 * @param {string} key
 */
export function kvPageRecord(kv, key) {
  return {
    /** @returns {Promise<PageRecord | undefined>} */
    async load() {
      const text = await kv.get(key);
      return text ? JSON.parse(text) : undefined;
    },
    /** @param {PageRecord} record */
    async save(record) {
      await kv.put(key, JSON.stringify(record));
    },
  };
}

/** @type {((path: string, env: any) => Promise<string | null>) | undefined} */
let pageRenderer;

/**
 * Registers how the Worker renders one of its own pages (`(path, env)` to its HTML, or null when the path is not a page), set
 * once where the page handler is built (workers/app.ts) so the cron job can read the pages the way a visitor is served.
 *
 * @param {(path: string, env: any) => Promise<string | null>} renderer
 */
export function setPageRenderer(renderer) {
  pageRenderer = renderer;
}

/**
 * `trackPageDates` for a rendered site: each path is rendered (`render`, which defaults to the `setPageRenderer` one, given
 * `env`) and read as the Markdown copy is made, its title, description and text, so the day a page's own text last changed is
 * what the sitemap says.
 *
 * @param {{ paths: string[], origin: string, load: () => Promise<PageRecord | undefined>, save: (record: PageRecord) => Promise<void>, env?: unknown, render?: (path: string) => Promise<string | null>, today?: string }} options
 * @returns {Promise<{ record: PageRecord, changed: boolean }>}
 */
export function trackRenderedPageDates({ paths, origin, load, save, env, render, today }) {
  const renderPath =
    render ??
    ((/** @type {string} */ path) => {
      if (!pageRenderer) throw new Error("page-dates: no page renderer is set");
      return pageRenderer(path, env);
    });
  return trackPageDates({
    paths,
    read: async (path) => {
      const html = await renderPath(path);
      if (html === null) return null;
      const facts = htmlToMarkdown(html, { base: `${origin.replace(/\/$/, "")}${path}` });
      return `${facts.title}\n${facts.description}\n${facts.markdown}`;
    },
    load,
    save,
    today,
  });
}
