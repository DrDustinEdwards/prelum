// prelum-chart-audit against a local site with one clean page and one page of planted mistakes, in a real browser: a check that
// misses a planted mistake calls a site clean that is not, and one that flags the clean page fails every site that does it right.
// The clean page is a :::chart Prelum rendered, redrawn by Enarratio at 320 px, so the check's exceptions and the redraw are
// proven together.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { rolldown } from "rolldown";

import { barChart } from "enarratio/lite";
import { defaultTheme } from "enarratio/themes";
import { baseStylesheet, sparkline, stylesheet, tableChart, uptimeStrip } from "enarratio";
import { heatmap, pieChart } from "enarratio/plot";

import { render } from "../render.mjs";
import { editorialPack } from "../render-packs.mjs";

const bin = new URL("../bin/chart-audit.mjs", import.meta.url).pathname;
const chart = (/** @type {string} */ title, /** @type {object} */ extra = {}) =>
  barChart({
    data: [
      { year: "2024", posts: 3 },
      { year: "2025", posts: 5 },
      { year: "2026", posts: 4 },
    ],
    x: "year",
    y: "posts",
    alt: `${title}: posts rose from 3 in 2024 to 5 in 2025.`,
    title,
    caption: "Counted from the archive.",
    source: { name: "the archive", href: "/archive" },
    ...extra,
  });
const frame = (/** @type {string} */ id, /** @type {string} */ body) =>
  `<div class="cap-chart" id="${id}"><div class="cap-chart-figure">${body}</div></div>`;
const page = (/** @type {string} */ body, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Charts</title><meta name="color-scheme" content="light dark">` +
  `<link rel="stylesheet" href="/charts.css">${head}</head><body><main><h1>Charts</h1>${body}</main></body></html>`;

const post = await render({
  file: "post.md",
  body: ':::chart{type="bar" x="year" y="posts,talks" labels="Posts,Talks" alt="Posts rose from 3 in 2024 to 5 in 2025; talks stayed at 2." title="Posts and talks" source="the archive"}\n```csv\nyear,posts,talks\n2024,3,2\n2025,5,2\n2026,4,2\n```\n:::\n',
  resolveImage: async () => ({ width: 1, height: 1 }),
  options: { packs: [editorialPack({ assetPrefix: "test-" })] },
});
const entry = join(mkdtempSync(join(tmpdir(), "chart-audit-")), "charts.mjs");
writeFileSync(
  entry,
  `import { redrawCharts } from ${JSON.stringify(fileURLToPath(import.meta.resolve("enarratio/redraw")))};\nredrawCharts();\n`,
);
const bundle = await rolldown({ input: entry, platform: "browser", logLevel: "silent" });
const chartsJs = (await bundle.generate({ format: "esm" })).output[0].code;
await bundle.close();

const site = {
  "/": page("<p>No charts here.</p>"),
  "/good": page(
    [
      // In a closed fold (the Portal's trends), redrawn at 320 px only once the reader opens it.
      `<details><summary>Trends</summary>${post.html}</details>`,
      // A password field on a public page (Capsomer's field demo) is not a sign-in wall.
      // F: a diagram's wires, a port on each end (Capsomer's system map overlay), is not a chart.
      `<svg width="300" height="120" aria-hidden="true">${[10, 30, 50, 70, 90].map((y, i) => `<path d="M 10 ${y} C 100 ${y} 200 ${110 - y} ${290 - i * 20} ${110 - y}" fill="none" stroke="currentColor"/><circle cx="10" cy="${y}" r="2.5"/><circle cx="${290 - i * 20}" cy="${110 - y}" r="2.5"/>`).join("")}</svg>`,
      '<label>Password <input type="password"></label>',
      // F: a wireframe's panels and a waveform's centered bars share no baseline; a Prelum diagram is not a chart.
      `<svg width="300" height="120" role="img" aria-label="A page with parts">${[
        [10, 10, 80, 30],
        [100, 10, 60, 70],
        [10, 50, 80, 60],
        [170, 20, 90, 40],
        [170, 70, 40, 30],
      ]
        .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`)
        .join("")}</svg>`,
      `<svg width="300" height="60" aria-hidden="true">${[10, 16, 7, 22, 14, 9].map((h, i) => `<rect x="${10 + i * 12}" y="${30 - h}" width="8" height="${h * 2}"/>`).join("")}</svg>`,
      `<div aria-hidden="true"><svg width="300" height="60">${[10, 16, 7, 22, 14, 9].map((h, i) => `<rect x="${10 + i * 12}" y="${60 - h}" width="8" height="${h}"/>`).join("")}</svg></div>`,
      `<figure class="blog-diagram" role="img" aria-label="Steps"><svg width="300" height="60">${[1, 2, 3, 4, 5, 6].map((i) => `<circle cx="${i * 40}" cy="30" r="6"/>`).join("")}</svg></figure>`,
      // B28: an enhanced chart's SVG is a group described as a chart (WAI-ARIA APG), drawn narrow enough for 320 px.
      frame(
        "enhanced",
        chart("Talks per year", { width: 300 }).replace(
          / role="img"/,
          ' role="group" aria-roledescription="chart"',
        ),
      ),
      // Inline primitives: one named with its values, in a stat tile; one hidden beside the numbers, in a table row.
      `<dl><div class="cap-chart" data-variant="tile"><dt class="cap-chart-title">Posts</dt><dd>12 ${sparkline({ values: [3, 5, 4], alt: "Posts per year, 2024 to 2026: most in 2025, with 5.", inline: true })}</dd></div></dl>`,
      // B1's ground, not marks: a donut's hole in the background color, and the edge round a pale ramp step's swatch.
      frame(
        "donut",
        pieChart({
          data: [
            { answer: "Yes", n: 60 },
            { answer: "No", n: 40 },
          ],
          label: "answer",
          value: "n",
          donut: true,
          centerLabel: "100",
          width: 300,
          alt: "Yes 60, no 40.",
          title: "Answers",
          source: { name: "the survey" },
        }),
      ),
      frame(
        "cohorts",
        heatmap({
          data: [1, 2, 3].flatMap((m) =>
            ["A", "B"].map((c) => ({
              month: `M${m}`,
              cohort: c,
              kept: m * 20 + (c === "A" ? 5 : 0),
            })),
          ),
          x: "month",
          y: "cohort",
          value: "kept",
          width: 300,
          alt: "Cohort A kept more each month.",
          title: "Kept",
          source: { name: "the log" },
        }),
      ),
      // A table chart is its table: no SVG to find with scripts off (B2), and the frame and source line it carries.
      frame(
        "handoffs",
        tableChart({
          data: [
            { title: "Cut the rules", open: 3 },
            { title: "Move the board", open: 1 },
          ],
          columns: [
            { field: "title", label: "Handoff" },
            { field: "open", label: "Open items" },
          ],
          title: "Open handoffs",
          alt: "Two open handoffs: cut the rules has 3 items open, move the board 1.",
          caption: "Counted from the handoffs.",
          source: { name: "the handoffs" },
        }),
      ),
      `<table><caption>Uptime</caption><tr><th scope="row">API</th><td>99.9% ${uptimeStrip({ slots: ["up", "up", "down"], label: "API, last 3 hours", inline: true }).replace("<svg ", '<svg aria-hidden="true" ')}</td></tr></table>`,
    ].join(""),
    '<script type="module" src="/charts.js"></script>',
  ),
  "/bad": page(
    [
      // B30, B28 and F: no data table, an SVG with no role or name, and Enarratio's bare figure outside the frame.
      chart("No table", { csv: false })
        // The data table, visually hidden after the drawing.
        .replace(/<div class="enarratio-data[\s\S]*?<\/table><\/div>/, "")
        .replace(/ role="img" aria-label="[^"]*"/, ""),
      // B1 in dark only, and B3: the caption drawn at 10 px.
      frame("dim", chart("Dim in dark")),
      // B27: a link with no name inside the chart.
      frame(
        "unnamed-link",
        chart("Unnamed link").replace("</figcaption>", '<a href="/more"></a></figcaption>'),
      ),
      // D6: a drawing over the 100 kB budget.
      // The toolbar's icons are inline SVG too (Enarratio 0.12.2), so the weight goes into the drawing, in the frame.
      frame(
        "heavy",
        chart("Heavy").replace(
          /(class="enarratio-frame[ "][^]*?)<\/svg>/,
          `$1<desc>${"x".repeat(110_000)}</desc></svg>`,
        ),
      ),
      // F: an SVG chart drawn by hand.
      '<svg width="200" height="40" role="img" aria-label="Visits"><polyline fill="none" stroke="#333" points="0,40 50,20 100,30 150,5 200,12"/></svg>',
      '<div id="later"></div><script>document.getElementById("later").innerHTML = LATER;</script>',
      // B18: an inline primitive whose name gives no values.
      `<p>${sparkline({ values: [3, 5, 4], alt: "Trend", inline: true })}</p>`,
    ].join(""),
    `<style>@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } #dim text { fill: #333 } } #dim figcaption { font-size: 10px }</style>` +
      `<script>const LATER = ${JSON.stringify(chart("Only with scripts"))};</script><script src="/vendor/chart.umd.js"></script>`,
  ),
  "/charts.js": chartsJs,
  // Reached only through --pages, and drawn only after --start set the demo cookie.
  "/demo/start": page("<p>Demo session started.</p>"),
  "/demo/charts": page(
    chart("Demo only", { csv: false }).replace(
      /<div class="enarratio-data[\s\S]*?<\/table><\/div>/,
      "",
    ),
  ),
  "/charts.css": `${baseStylesheet}\n${stylesheet(defaultTheme)}\nbody { background: #fff; color: #111 } @media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }`,
  "/vendor/chart.umd.js":
    "/*! Chart.js v4.4.1 | (c) Chart.js Contributors */ window.Chart = function Chart() {};",
};

test("prelum-chart-audit finds every planted mistake, as an error with the page as proof, and nothing on the clean chart", async () => {
  const server = createServer((request, response) => {
    const origin = `http://${request.headers.host}`;
    const path = new URL(request.url ?? "/", origin).pathname;
    if (path === "/sitemap.xml") {
      response.writeHead(200, { "content-type": "application/xml" });
      response.end(
        `<urlset>${["/", "/good", "/bad"].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`,
      );
      return;
    }
    // A page behind Cloudflare Access: a 302 to its sign-in page, which has no chart.
    if (path === "/private") {
      response.writeHead(302, {
        location: "/cdn-cgi/access/login/desk.example.com?redirect_url=%2Fprivate",
      });
      response.end();
      return;
    }
    if (path.startsWith("/cdn-cgi/access/login")) {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(
        page(
          '<form><label>Email <input type="email"></label><label>Code <input type="password"></label></form>',
        ),
      );
      return;
    }
    const demo = /(?:^|;\s*)demo=1/.test(request.headers.cookie ?? "");
    const body =
      path === "/demo/charts" && !demo
        ? page("<p>Start a demo first.</p>")
        : /** @type {Record<string, string>} */ (site)[path];
    const type = path.endsWith(".css")
      ? "text/css"
      : path.endsWith(".js")
        ? "text/javascript"
        : "text/html";
    response.writeHead(body === undefined ? 404 : 200, {
      "content-type": type,
      ...(path === "/demo/start" ? { "set-cookie": "demo=1; Path=/" } : {}),
    });
    response.end(body ?? "not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  try {
    /** @type {{ code: number | null, output: string }} */
    const { code, output } = await new Promise((resolve) => {
      let output = "";
      const child = spawn(
        process.execPath,
        [bin, "--origin", origin, "--pages", "/demo/charts,/private", "--start", "/demo/start"],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", (code) => resolve({ code, output }));
    });
    const lines = output.split("\n").filter((line) => line.startsWith("::"));
    const on = (/** @type {string} */ path) =>
      lines.filter((line) => line.includes(`::${origin}${path} `));
    assert.equal(code, 1, output);
    assert.deepEqual(on("/good"), [], output);
    const bad = on("/bad");
    for (const [severity, item, detail] of [
      ["error", "B30", '"No table" (bar): no data table'],
      ["error", "B28", '"No table" (bar): the SVG has role="none"'],
      ["error", "B28", '"No table" (bar): the SVG has no accessible name'],
      ["error", "F", '"No table" (bar): not in Capsomer'],
      ["error", "C1", '"No table" (bar): no CSV link'],
      ["error", "C12", "320 px: the drawing is"],
      [
        "error",
        "B18",
        '"Trend" (inline sparkline): an inline primitive whose name states no values',
      ],
      ["error", "B1", "#dim (bar), dark:"],
      ["error", "B3", 'text under 12 px, smallest "Dim in dark"'],
      ["error", "B27", "#unnamed-link (bar), light: axe link-name"],
      ["error", "D6", "kB of inline SVG, over the 100 kB budget"],
      ["error", "B2", '"Only with scripts" (bar): drawn only with scripts on'],
      ["error", "F", "loads Chart.js"],
      ["error", "F", 'an SVG chart drawn outside Enarratio: "Visits" (a polyline)'],
    ]) {
      assert.ok(
        bad.some(
          (line) => line.startsWith(`::${severity} title=${item}::`) && line.includes(detail),
        ),
        `${severity} ${item} ${detail}\n${output}`,
      );
    }
    assert.ok(
      !bad.some((line) => line.includes("#dim (bar), light: ") && line.includes("title=B1")),
      `#dim passes in light\n${output}`,
    );
    assert.ok(
      on("/private").some(
        (line) => line.startsWith("::error title=G::") && line.includes("redirected to sign-in"),
      ),
      output,
    );
    assert.ok(
      on("/demo/charts").some(
        (line) => line.startsWith("::error title=B30::") && line.includes('"Demo only"'),
      ),
      output,
    );
  } finally {
    server.close();
  }
});

test("prelum-chart-audit fails a run whose every page is behind sign-in, and does not call it a run that could not start", async () => {
  // Its one page went to Access, nothing "opened", and the run exited 2 without the G error.
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path === "/private") {
      response.writeHead(302, { location: "/cdn-cgi/access/login/desk.example.com" });
      response.end();
      return;
    }
    response.writeHead(path.startsWith("/cdn-cgi/access/login") ? 200 : 404, {
      "content-type": "text/html",
    });
    response.end(page('<form><label>Code <input type="password"></label></form>'));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  try {
    /** @type {{ code: number | null, output: string }} */
    const { code, output } = await new Promise((resolve) => {
      let output = "";
      const child = spawn(process.execPath, [bin, "--origin", origin, "--pages", "/private"], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", (code) => resolve({ code, output }));
    });
    assert.equal(code, 1, output);
    assert.ok(
      output.includes(`::error title=G::${origin}/private `) &&
        output.includes("redirected to sign-in"),
      output,
    );
  } finally {
    server.close();
  }
});

/** Runs the bin to its end. @param {string[]} args @returns {Promise<{ code: number | null, output: string }>} */
const run = (args) =>
  new Promise((resolve) => {
    let output = "";
    const child = spawn(process.execPath, [bin, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => resolve({ code, output }));
  });

test("prelum-chart-audit reports what it could not read as not measured, never as a pass", async () => {
  // Pages the crawl could not fetch were dropped, and a second load that failed read as a chart that did not shift.
  let loads = 0;
  const server = createServer((request, response) => {
    const origin = `http://${request.headers.host}`;
    const path = new URL(request.url ?? "/", origin).pathname;
    if (path === "/sitemap.xml") {
      response.writeHead(200, { "content-type": "application/xml" });
      response.end(
        `<urlset>${["/", "/down", "/busy", "/refused"].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`,
      );
      return;
    }
    if (path === "/charts.css") {
      response.writeHead(200, { "content-type": "text/css" });
      response.end(site["/charts.css"]);
      return;
    }
    // Its second chart changes size far below the screen, so the page is loaded again, and that load fails.
    const resizes = page(
      `${frame("a", chart("First"))}<div style="height:3000px"></div>${frame("b", chart("Second"))}`,
      `<script>addEventListener("load", () => setTimeout(() => { document.getElementById("b").style.minHeight = "900px"; }, 100));</script>`,
    );
    const status =
      { "/": 200, "/down": 503, "/busy": 429, "/refused": 403 }[path] ??
      (path === "/resizes" ? (++loads === 2 ? 500 : 200) : 404);
    response.writeHead(status, { "content-type": "text/html" });
    response.end(path === "/resizes" ? resizes : page("<p>No charts here.</p>"));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  try {
    const { output } = await run(["--origin", origin, "--pages", "/resizes"]);
    for (const [path, detail] of [
      ["/down", "answered 503"],
      ["/busy", "answered 429"],
      ["/refused", "answered 403"],
    ])
      assert.ok(
        output.includes(`::notice title=G::${origin}${path} could not measure`) &&
          output.includes(detail),
        output,
      );
    assert.ok(
      output.includes(`::notice title=D5::${origin}/resizes could not measure: at 1280 px`),
      output,
    );
    const passing = await run(["--origin", origin]);
    assert.equal(passing.code, 3, passing.output);
  } finally {
    server.close();
  }
});

test("prelum-chart-audit refuses a --chart-kb that is not a number, rather than turning D6 off", async () => {
  const { code, output } = await run(["--origin", "http://127.0.0.1:1", "--chart-kb", "100kb"]);
  assert.equal(code, 2, output);
  assert.match(output, /--chart-kb must be a number, not "100kb"/);
});
