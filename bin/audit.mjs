#!/usr/bin/env node
// prelum-audit: crawl a live site from its sitemap and run auditPages over every page, so a page that lost its title,
// description, canonical or structured data shows up the day it ships rather than when someone looks. `auditIcons` adds the
// site's favicon, touch icon and manifest.
//
//   prelum-audit --origin https://example.com [--from https://preview.example.workers.dev] [--max-pages 3000]
//
// --from fetches the pages from another host (a preview) while the canonicals are still checked against --origin.
// Each finding is printed as a GitHub annotation. Exits 1 when any finding is an error, so a scheduled job goes red, 2 when the
// site does not answer at all, so an outage is never read as findings, and 3 when nothing failed but some pages were not measured.

import { parseArgs } from "node:util";

import { annotation } from "../annotation.mjs";
import { fetchFrom } from "../audit-crawl.mjs";
import { auditPages, crawlSite } from "../audit.mjs";
import { auditIcons } from "../icons.mjs";

const { values } = parseArgs({
  options: {
    origin: { type: "string" },
    from: { type: "string" },
    "max-pages": { type: "string", default: "3000" },
  },
});
if (!values.origin) {
  console.error(
    "usage: prelum-audit --origin https://example.com [--from https://preview.example] [--max-pages 3000]",
  );
  process.exit(2);
}
const origin = new URL(values.origin).origin;
const from = values.from && new URL(values.from).origin;
const { fetch: fetcher } = fetchFrom(origin, from);

const home = await fetcher(`${origin}/`).catch((error) => error);
if (!(home instanceof Response) || home.status >= 500) {
  console.error(
    `prelum-audit: ${origin} did not answer: ${home instanceof Response ? home.status : home.message}`,
  );
  process.exit(2);
}
const { pages, sitemap, robots, lastmods, truncated, failedSitemaps } = await crawlSite({
  origin,
  fetch: fetcher,
  maxPages: Number(values["max-pages"]),
});
const preview = new URL(from || origin).hostname.endsWith(".workers.dev");
const report = auditPages(pages, { origin, sitemap, robots, lastmods, preview });
const unread = failedSitemaps.map((url) => ({
  url,
  check: "sitemap-unread",
  detail: "the sitemap did not load, so the pages it lists were not audited",
}));
if (truncated)
  unread.push({
    url: origin,
    check: "max-pages",
    detail: `--max-pages ${values["max-pages"]} was reached, so the rest of the pages were not audited`,
  });
const missed = unread.map((each) => ({ ...each, severity: /** @type {const} */ ("unmeasured") }));
for (const finding of [...missed, ...(await auditIcons({ origin, fetch: fetcher }))]) {
  report.findings.push(finding);
  report.summary[finding.check] = (report.summary[finding.check] ?? 0) + 1;
}
for (const finding of report.findings) {
  // What could not be measured is a notice in devkit-live's form, never a pass or a failure; exit 3 when nothing failed.
  console.log(
    finding.severity === "unmeasured"
      ? annotation("notice", finding.check, `${finding.url} could not measure: ${finding.detail}`)
      : annotation(finding.severity, finding.check, `${finding.url} ${finding.detail}`),
  );
}
const errors = report.findings.filter((finding) => finding.severity === "error").length;
const counts =
  Object.entries(report.summary)
    .map(([check, n]) => `${check} ${n}`)
    .join(", ") || "no findings";
const unmeasured = report.findings.filter((finding) => finding.severity === "unmeasured").length;
console.log(`prelum-audit: ${report.pages} pages on ${origin}; ${counts}.`);
// exitCode, not process.exit: exiting at once drops the output a pipe has not taken yet, and the report is thousands of lines.
process.exitCode = errors > 0 ? 1 : unmeasured > 0 ? 3 : 0;
