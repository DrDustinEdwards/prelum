import assert from "node:assert/strict";
import { test } from "node:test";

import { privacyInline, privacyPolicy } from "../privacy.mjs";

const base = {
  site: "Example",
  host: "example.org",
  email: "privacy@example.org",
  updated: "2026-12-12",
  traces: 0.1,
};
const titles = (/** @type {import("../privacy.mjs").PrivacyPolicy} */ policy) =>
  policy.sections.map((s) => s.title);
const text = (/** @type {import("../privacy.mjs").PrivacyPolicy} */ policy) =>
  policy.sections.map((s) => s.html).join("\n");

test("every site gets the same sections in the same order, with its features between the first two and the rest", () => {
  const bare = privacyPolicy(base);
  assert.deepEqual(titles(bare), [
    "Who Runs This Site",
    "What Every Visit Leaves",
    "Cookies and What Your Browser Keeps",
    "Who Else Handles Your Information",
    "How Long It Is Kept",
    "Your Choices",
    "Changes to This Page",
  ]);
  const withList = privacyPolicy({
    ...base,
    features: [{ id: "list", title: "The mailing list", blocks: ["Your email address."] }],
  });
  assert.deepEqual(titles(withList).slice(0, 3), [
    "Who Runs This Site",
    "What Every Visit Leaves",
    "The Mailing List",
  ]);
  assert.equal(titles(withList).length, 8);
  const ownTitles = ["What you read and write", "The iPhone app", "Who we write to"].map(
    (title, i) => ({
      id: `own-${i}`,
      title,
      blocks: ["x"],
    }),
  );
  assert.deepEqual(titles(privacyPolicy({ ...base, features: ownTitles })).slice(2, 5), [
    "What You Read and Write",
    "The iPhone App",
    "Who We Write To",
  ]);
});

test("the baseline says what the code does: 7-day logs, one trace in ten, a cookieless count, scrubbed error reports", () => {
  const html = text(privacyPolicy(base));
  assert.match(html, /log of each request for 7 days/);
  assert.match(html, /One request in ten also gets a trace/);
  assert.match(html, /sets no cookie/);
  assert.match(html, /Sentry/);
  assert.match(html, /deleted after 90 days/);
});

test("the trace share is worded for none, every request and one in n, and refuses a share it cannot word", () => {
  assert.doesNotMatch(text(privacyPolicy({ ...base, traces: 0 })), /trace/);
  assert.match(text(privacyPolicy({ ...base, traces: 1 })), /Every request also gets a trace/);
  assert.match(
    text(privacyPolicy({ ...base, traces: 0.5 })),
    /One request in two also gets a trace/,
  );
  assert.throws(() => privacyPolicy({ ...base, traces: 0.15 }), RangeError);
  assert.throws(() => privacyPolicy({ ...base, traces: 0.01 }), RangeError);
});

test("a part the site does not run is left out by its option, and its retention line goes with it", () => {
  const html = text(
    privacyPolicy({
      ...base,
      analytics: false,
      errorReports: false,
      missingPages: false,
      browserReports: false,
    }),
  );
  assert.doesNotMatch(html, /Web Analytics|Sentry|does not exist|blocked something|missing-page/);
  assert.match(
    text(privacyPolicy({ ...base, analytics: { except: "the sign-in pages" } })),
    /It is off on the sign-in pages\./,
  );
  assert.match(
    text(privacyPolicy({ ...base, missingPages: { days: 30 } })),
    /deleted after 30 days[\s\S]*missing-page count: 30 days/,
  );
});

test("backups are named as a recipient and a retention line, and a site without them says neither", () => {
  const html = text(privacyPolicy(base));
  assert.match(html, /Amazon Web Services stores a nightly backup copy/);
  assert.match(html, /Backup copies: 14 days for each night&#39;s, 56 days/);
  assert.doesNotMatch(text(privacyPolicy({ ...base, backups: false })), /Amazon|Backup copies/);
});

test("storage lists each cookie and value, with several names sharing one line, or says there is none", () => {
  assert.match(text(privacyPolicy(base)), /sets no cookies and keeps nothing on your device/);
  const html = text(
    privacyPolicy({
      ...base,
      storage: [
        { name: "theme", kind: "cookie", does: "your light or dark choice", lasts: "for a year" },
        {
          name: ["a-rate", "a-volume"],
          kind: "local storage",
          does: "the player's settings",
          lasts: "until you clear your browser's data",
        },
      ],
    }),
  );
  assert.match(
    html,
    /<code>theme<\/code> \(cookie\): your light or dark choice\. Kept for a year\./,
  );
  assert.match(
    html,
    /<code>a-rate<\/code>, <code>a-volume<\/code> \(local storage\): the player&#39;s settings\. Kept until you clear/,
  );
  assert.match(html, /Nothing else is stored on your device/);
});

test("a site that takes things from visitors says how to ask and that it is not for children; one that does not, does not", () => {
  const without = text(privacyPolicy(base));
  assert.match(without, /no account to look up/);
  assert.doesNotMatch(without, /children/);
  const withFeature = text(
    privacyPolicy({ ...base, features: [{ id: "f", title: "Form", blocks: ["x"] }] }),
  );
  assert.match(withFeature, /ask what this site holds about you/);
  assert.match(withFeature, /children under 13/);
  assert.doesNotMatch(
    text(
      privacyPolicy({
        ...base,
        features: [{ id: "f", title: "Form", blocks: ["x"] }],
        children: false,
      }),
    ),
    /children/,
  );
  assert.match(text(privacyPolicy({ ...base, children: true })), /children under 13/);
  assert.match(withFeature, /Do Not Track/);
});

test("recipients name what they do and link their own policy", () => {
  const html = text(
    privacyPolicy({
      ...base,
      recipients: [
        { name: "Stripe", does: "takes your card payment", policy: "https://stripe.com/privacy" },
      ],
    }),
  );
  assert.match(
    html,
    /Stripe takes your card payment\. Its <a href="https:\/\/stripe\.com\/privacy">privacy policy<\/a> covers what it keeps\./,
  );
});

test("a site with no address to show points to its contact page, and one with neither is refused", () => {
  const { email: _email, ...noEmail } = base;
  const html = text(
    privacyPolicy({
      ...noEmail,
      contactPath: "/contact",
      features: [{ id: "f", title: "Form", blocks: ["x"] }],
    }),
  );
  assert.match(html, /Use <a href="\/contact">the contact page<\/a> with any question/);
  assert.match(html, /ask to delete it\. Use <a href="\/contact">the contact page<\/a>\./);
  assert.throws(() => privacyPolicy(noEmail), RangeError);
});

test("the operator line names who runs the site, and an address needs an operator", () => {
  assert.match(text(privacyPolicy(base)), /This is Example \(example\.org\)\./);
  const run = text(
    privacyPolicy({
      ...base,
      operator: "Foxing LLC",
      address: "5900 Balcones Drive #35308, Austin, TX 78731, USA",
    }),
  );
  assert.match(run, /is run by Foxing LLC, 5900 Balcones Drive #35308/);
  assert.throws(() => privacyPolicy({ ...base, address: "1 Main St" }), RangeError);
  assert.throws(() => privacyPolicy({ ...base, updated: "12/12/2026" }), RangeError);
});

test("the whole page is also Markdown: an h2 per section, paragraphs, and a dash for each list item", () => {
  const { markdown } = privacyPolicy(base);
  assert.match(markdown, /^## Who Runs This Site\n\nThis is Example/);
  assert.match(markdown, /\n\n## What Every Visit Leaves\n\n- Cloudflare, which serves this site/);
  assert.match(markdown, /\[privacy@example\.org\]\(mailto:privacy@example\.org\)/);
  assert.equal((markdown.match(/^## /gm) ?? []).length, 7);
});

test("text is escaped and the only markup is a link to https, mailto or a path", () => {
  assert.equal(privacyInline('a <b> & "c"'), "a &lt;b&gt; &amp; &quot;c&quot;");
  assert.equal(
    privacyInline("[x](https://a.test/p?q=1&r=2)"),
    '<a href="https://a.test/p?q=1&amp;r=2">x</a>',
  );
  assert.equal(
    privacyInline("[x](/privacy) [y](mailto:a@b.test)"),
    '<a href="/privacy">x</a> <a href="mailto:a@b.test">y</a>',
  );
  assert.equal(privacyInline("[x](javascript:alert(1))"), "[x](javascript:alert(1))");
});
