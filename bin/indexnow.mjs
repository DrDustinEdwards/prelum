#!/usr/bin/env node
// prelum-indexnow: after a static site deploys, tell IndexNow which pages changed, from the built sitemap.
//
//   prelum-indexnow --origin https://example.com --key <key> --sitemap dist/sitemap.xml [--days 2]
//
// The pages whose <lastmod> is within --days go (every page when the sitemap has none). The site serves its key as
// /<key>.txt, a static file whose whole body is the key. Never fails the deploy: a refused or failed submission is a
// warning, since a missed ping only means the engines find the pages on their own schedule.

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { recentEntryUrls, submitIndexNow } from "../indexnow.mjs";
import { readSitemapTree } from "../sitemap.mjs";

const { values } = parseArgs({
  options: {
    origin: { type: "string" },
    key: { type: "string" },
    sitemap: { type: "string" },
    days: { type: "string", default: "2" },
  },
});
if (!values.origin || !values.key || !values.sitemap) {
  console.error(
    "usage: prelum-indexnow --origin https://example.com --key <key> --sitemap dist/sitemap.xml [--days 2]",
  );
  process.exit(2);
}
// A window that is not a number would leave out every dated page, and read as nothing having changed.
if (!/^\d+(\.\d+)?$/.test(values.days)) {
  console.error(`prelum-indexnow: --days must be a number, not "${values.days}"`);
  process.exit(2);
}
const origin = values.origin.replace(/\/$/, "");
// A sitemap index is followed one level; each child is the file of that name beside the index.
const sitemapDir = dirname(values.sitemap);
let missing = false;
const readLocal = async (/** @type {string} */ url) => {
  const file = url === values.sitemap ? url : join(sitemapDir, basename(new URL(url).pathname));
  if (existsSync(file)) return readFileSync(file, "utf8");
  missing = true;
  console.log(
    `::warning::prelum-indexnow: there is no sitemap at ${file}, so its pages were not sent.`,
  );
  return "";
};
const urls = recentEntryUrls(await readSitemapTree(readLocal, values.sitemap), {
  days: Number(values.days),
});
if (urls.length === 0) {
  if (!missing) console.log("prelum-indexnow: no page changed; nothing sent.");
} else if (await submitIndexNow({ origin, key: values.key, urls }))
  console.log(`prelum-indexnow: sent ${urls.length} URL(s) to IndexNow.`);
else
  console.log(
    `::warning::prelum-indexnow: IndexNow did not take the ${urls.length} URL(s); the engines will crawl them on their own schedule.`,
  );
