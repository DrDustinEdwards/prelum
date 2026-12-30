import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { recentSitemapUrls, submitIndexNow, submitIndexNowIfChanged } from "../indexnow.mjs";

test("recentSitemapUrls: only pages changed within the window, or every page when the sitemap carries no lastmod", () => {
  const now = new Date("2026-10-25T12:00:00Z");
  const xml = `<urlset><url><loc>https://example.com/a?x=1&amp;y=2</loc><lastmod>2026-10-24</lastmod></url>
<url><loc>https://example.com/old</loc><lastmod>2026-01-01</lastmod></url><url><loc>https://example.com/undated</loc></url></urlset>`;
  assert.deepEqual(recentSitemapUrls(xml, { now }), ["https://example.com/a?x=1&y=2"]);
  assert.deepEqual(
    recentSitemapUrls("<urlset><url><loc>https://example.com/</loc></url></urlset>", { now }),
    ["https://example.com/"],
  );
});

test("submitIndexNowIfChanged: one ping per changed set, and a failed ping is tried again", async () => {
  /** @type {Map<string, string>} */
  const store = new Map();
  const kv = {
    /** @param {string} k */
    get: async (k) => store.get(k) ?? null,
    /** @param {string} k @param {string} v */
    put: async (k, v) => void store.set(k, v),
  };
  let calls = 0;
  let ok = false;
  const fetch = async () => (calls++, new Response(null, { status: ok ? 200 : 500 }));
  /** @param {string[]} urls */
  const input = (urls) => ({
    kv,
    hashKey: "h",
    origin: "https://example.com",
    key: "k",
    urls,
    fetch,
  });
  const urls = ["https://example.com/b", "https://example.com/a"];
  assert.equal(await submitIndexNowIfChanged(input(urls)), false);
  ok = true;
  assert.equal(await submitIndexNowIfChanged(input(urls)), true);
  assert.equal(await submitIndexNowIfChanged(input([...urls].reverse())), false);
  // The 500 tried both engines; the retry went through the first.
  assert.equal(calls, 3);
});

test("submitIndexNow tries the next endpoint when the first one answers 429 or fails", async () => {
  /** @type {string[]} */
  const hosts = [];
  const answers = [429, 202];
  const fetch = async (/** @type {any} */ url) => {
    hosts.push(new URL(String(url)).host);
    return new Response(null, { status: /** @type {number} */ (answers.shift()) });
  };
  const input = { origin: "https://example.com", key: "k", urls: ["https://example.com/a"], fetch };
  assert.equal(await submitIndexNow(input), true);
  assert.deepEqual(hosts, ["yandex.com", "search.seznam.cz"]);
  answers.push(500, 500);
  assert.equal(await submitIndexNow(input), false);
});

test("submitIndexNow sends 10,000 URLs a POST, and recentSitemapUrls decodes all five entities", async () => {
  /** @type {number[]} */
  const sizes = [];
  const fetcher = /** @type {typeof fetch} */ (
    async (_url, init) => {
      sizes.push(JSON.parse(String(init?.body)).urlList.length);
      return new Response("", { status: 200 });
    }
  );
  const urls = Array.from({ length: 10_001 }, (_, i) => `https://e.test/${i}`);
  assert.equal(
    await submitIndexNow({ origin: "https://e.test/", key: "k", urls, fetch: fetcher }),
    true,
  );
  assert.deepEqual(sizes, [10_000, 1]);
  assert.deepEqual(
    recentSitemapUrls(
      "<urlset><url><loc>https://e.test/?a=1&amp;b=&lt;&gt;&quot;&apos;</loc></url></urlset>",
    ),
    [`https://e.test/?a=1&b=<>"'`],
  );
});

test("submitIndexNow: when no engine takes the ping, log says what each answered", async () => {
  const answers = [new Response(null, { status: 429 }), null];
  /** @type {unknown[]} */
  const logged = [];
  const ok = await submitIndexNow({
    origin: "https://example.com",
    key: "k",
    urls: ["https://example.com/a"],
    fetch: async () => {
      const answer = answers.shift();
      if (!answer) throw new Error("connection reset");
      return answer;
    },
    log: (entry) => void logged.push(entry),
  });
  assert.equal(ok, false);
  assert.deepEqual(logged, [
    {
      urls: 1,
      attempts: [
        { endpoint: "https://yandex.com/indexnow", status: 429 },
        { endpoint: "https://search.seznam.cz/indexnow", error: "connection reset" },
      ],
    },
  ]);
  // A ping an engine took logs nothing.
  /** @type {unknown[]} */
  const quiet = [];
  assert.equal(
    await submitIndexNow({
      origin: "https://example.com",
      key: "k",
      urls: ["https://example.com/a"],
      fetch: async () => new Response(null, { status: 200 }),
      log: (entry) => void quiet.push(entry),
    }),
    true,
  );
  assert.deepEqual(quiet, []);
});

test("submitIndexNow: when every engine answers 429 it waits and tries the round again, and gives up after two waits", async () => {
  /** @type {number[]} */
  const waits = [];
  /** @type {number[]} */
  const answers = [429, 429, 429, 202];
  let calls = 0;
  const input = {
    origin: "https://example.com",
    key: "k",
    urls: ["https://example.com/a"],
    wait: async (/** @type {number} */ ms) => void waits.push(ms),
  };
  assert.equal(
    await submitIndexNow({
      ...input,
      fetch: async () => (calls++, new Response(null, { status: answers.shift() })),
    }),
    true,
  );
  assert.deepEqual(waits, [2_000]);
  assert.equal(calls, 4);
  waits.length = 0;
  /** @type {unknown[]} */
  const logged = [];
  assert.equal(
    await submitIndexNow({
      ...input,
      fetch: async () => new Response(null, { status: 429 }),
      log: (entry) => void logged.push(entry),
    }),
    false,
  );
  assert.deepEqual(waits, [2_000, 6_000]);
  assert.equal(/** @type {{ attempts: unknown[] }} */ (logged[0]).attempts.length, 6);
  // An answer that is not a rate limit is not waited out.
  waits.length = 0;
  assert.equal(
    await submitIndexNow({ ...input, fetch: async () => new Response(null, { status: 403 }) }),
    false,
  );
  assert.deepEqual(waits, []);
});

test("prelum-indexnow: a missing sitemap is a warning, not 'no page changed', and --days must be a number", () => {
  const bin = new URL("../bin/indexnow.mjs", import.meta.url).pathname;
  const run = (/** @type {string[]} */ ...extra) =>
    spawnSync(
      process.execPath,
      [bin, "--origin", "https://example.com", "--key", "k", "--sitemap", "/none.xml", ...extra],
      { encoding: "utf8" },
    );
  const missing = run();
  assert.equal(missing.status, 0, missing.stderr);
  assert.match(missing.stdout, /^::warning::prelum-indexnow: there is no sitemap at \/none\.xml/);
  assert.doesNotMatch(missing.stdout, /no page changed/);
  const bad = run("--days", "two");
  assert.equal(bad.status, 2, bad.stdout);
  assert.match(bad.stderr, /--days must be a number, not "two"/);
});
