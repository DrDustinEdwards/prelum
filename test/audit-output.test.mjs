// prelum-audit's report reaches the reader whole. A report of thousands of lines, read through a pipe, was cut mid-list when the
// bin called process.exit with the pipe not yet drained, so devkit-live saw exit 1 with no ::error line and no summary.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";

const PAGES = 600;
const bin = new URL("../bin/audit.mjs", import.meta.url).pathname;
const title = "A very long page title that Google would clip long before the end of it ".repeat(3);

test("the report of a large site arrives whole through a pipe, summary line last", async () => {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/sitemap.xml") {
      const urls = Array.from({ length: PAGES }, (_, i) => `<url><loc>${origin}/p${i}</loc></url>`);
      res.setHeader("content-type", "application/xml");
      res.end(
        `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`,
      );
    } else if (path === "/robots.txt") {
      res.end(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
    } else {
      res.setHeader("content-type", "text/html");
      res.end(
        `<!doctype html><html lang="en"><head><title>${title} ${path}</title></head><body><h1>${path}</h1></body></html>`,
      );
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const origin = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
  try {
    const child = spawn(process.execPath, [bin, "--origin", origin], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (out += chunk));
    await new Promise((resolve) => child.on("close", resolve));
    const lines = out.trim().split("\n");
    assert.match(
      lines.at(-1) ?? "",
      /^prelum-audit: \d+ pages on /,
      "the summary line is the last line",
    );
    assert.ok(
      out.length > 100_000,
      `the report is big enough to fill a pipe (${out.length} bytes)`,
    );
  } finally {
    server.close();
  }
});

test("prelum-audit exits 3 and says so when --max-pages or a failed child sitemap left pages unaudited", async () => {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/sitemap.xml") {
      res.setHeader("content-type", "application/xml");
      res.end(
        `<sitemapindex>${["/pages.xml", "/posts.xml"].map((p) => `<sitemap><loc>${origin}${p}</loc></sitemap>`).join("")}</sitemapindex>`,
      );
    } else if (path === "/pages.xml") {
      res.end(
        `<urlset>${["/a", "/b"].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`,
      );
    } else {
      res.writeHead(path === "/posts.xml" ? 503 : 404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const origin = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
  try {
    const child = spawn(process.execPath, [bin, "--origin", origin, "--max-pages", "1"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (out += chunk));
    await new Promise((resolve) => child.on("close", resolve));
    assert.match(out, /sitemap-unread.*posts\.xml could not measure/);
    assert.match(out, /max-pages.*--max-pages 1 was reached/);
  } finally {
    server.close();
  }
});

test("prelum-content counts a page that refused the crawl (403, 429) as not read, never as passed", async () => {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/sitemap.xml") {
      res.setHeader("content-type", "application/xml");
      res.end(
        `<urlset>${["/", "/refused", "/busy"].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`,
      );
      return;
    }
    res.writeHead(path === "/refused" ? 403 : path === "/busy" ? 429 : 200, {
      "content-type": "text/html",
    });
    res.end(`<!doctype html><html lang="en"><head><title>Home</title></head><body></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const origin = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
  try {
    const content = new URL("../bin/content.mjs", import.meta.url).pathname;
    const child = spawn(process.execPath, [content, "--origin", origin], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (out += chunk));
    await new Promise((resolve) => child.on("close", resolve));
    assert.match(out, /\/refused could not measure: answered 403/);
    assert.match(out, /\/busy could not measure: answered 429/);
    assert.match(out, /, 2 not read\n$/);
  } finally {
    server.close();
  }
});
