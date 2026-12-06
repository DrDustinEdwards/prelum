// A page's `canonical` is used only when it is an absolute http(s) URL without credentials.

import assert from "node:assert/strict";
import test from "node:test";

import { defineHead, headTags } from "../head.mjs";

const ORIGIN = "https://example.com";

test("a canonical that is not an absolute http(s) URL without credentials is ignored", () => {
  const base = { origin: ORIGIN, path: "/p/", title: "T", description: "D", image: "/c.png" };
  const hrefOf = (/** @type {string | undefined} */ canonical) => {
    const tags = headTags({ ...base, canonical });
    const link = tags.find((tag) => "rel" in tag && tag.rel === "canonical");
    const og = tags.find((tag) => "property" in tag && tag.property === "og:url");
    assert.equal(
      link && "href" in link ? link.href : undefined,
      og && "content" in og ? og.content : undefined,
    );
    return link && "href" in link ? link.href : undefined;
  };
  assert.equal(hrefOf("https://source.example/x"), "https://source.example/x");
  assert.equal(hrefOf("http://source.example/x"), "http://source.example/x");
  for (const bad of [
    "//other.example/x",
    "/x",
    "x",
    "",
    "javascript:alert(1)",
    "ftp://other.example/x",
    "https://user:pw@other.example/x",
    "https://user@other.example/x",
    "https://",
    "http://[bad",
  ])
    assert.equal(hrefOf(bad), `${ORIGIN}/p`, bad);
  assert.equal(hrefOf(undefined), `${ORIGIN}/p`);
});

test("defineHead's JSON-LD address ignores a protocol-relative canonical too", () => {
  const head = defineHead({ origin: ORIGIN, siteName: "S", image: "/c.png" });
  const json = JSON.stringify(
    head({ path: "/p", title: "T", description: "D", canonical: "//other.example/x" }),
  );
  assert.ok(!json.includes("other.example"));
});
