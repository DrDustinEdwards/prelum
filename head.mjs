import { scriptJson } from "@dustinedwards/site-runtime/html";

import { SERP_DESCRIPTION, searchTitle, truncateForSerp } from "./serp.mjs";
import { escapeXml, isoTime } from "./xml.mjs";

/**
 * The shortest trail that gets a BreadcrumbList: home, a section, the page. A top-level page (home and itself) shows no
 * trail on any site, since breadcrumbs belong to pages inside a section (https://www.nngroup.com/articles/breadcrumbs/,
 * https://design-system.service.gov.uk/components/breadcrumbs/), and markup must describe what a visitor sees
 * (https://developers.google.com/search/docs/appearance/structured-data/sd-policies), so it carries none either.
 */
export const BREADCRUMB_MIN_ITEMS = 3;

/**
 * @typedef {{ title: string }
 *   | { name: string, content: string }
 *   | { property: string, content: string }
 *   | { tagName: "link", rel: string, href: string, type?: string, title?: string }
 *   | { "script:ld+json": Record<string, unknown> }} HeadTag
 * The descriptor shapes React Router's `meta` export takes, so a route returns `headTags(...)` as it is.
 */

/** X cuts `twitter:image:alt` at 420 characters, so a longer alt is cut at a word to fit. */
const TWITTER_ALT_LIMIT = 420;

/**
 * @typedef {object} HeadImage
 * @property {string} url absolute https, or a path on `origin`
 * @property {number} [width] in pixels; with `height`, a crawler can draw the card before it has fetched the image
 * @property {number} [height]
 * @property {string} [type] the media type the URL is served as, e.g. `image/webp`. Without it the type is read from the file's
 *   extension, but only for a URL with no query: a resized size (`/media/photo.jpg?w=1200`) is served as WebP or AVIF whatever
 *   its name says, so a site passes the type it serves, and none is written rather than a wrong one
 * @property {string} [alt] what the image shows, for a reader who cannot see it
 */

/**
 * @typedef {object} HeadVideo A video the page plays, as `og:video` (render's `videos` gives a body's)
 * @property {string} url the file, or for an embed its player (`embedUrl`); absolute https, or a path on `origin`
 * @property {string} [type] `video/mp4`, or `text/html` for a player; read from a file's extension when not given
 * @property {number} [width]
 * @property {number} [height]
 */

/**
 * @typedef {object} ArticleFacts
 * @property {Date | number | string | null} [published]
 * @property {Date | number | string | null} [modified] falls back to `published`
 * @property {string} [author]
 * @property {string[]} [tags]
 */

/**
 * @typedef {object} HeadInput
 * @property {string} origin the site's production origin, never the request's: a workers.dev copy must not claim to be the page
 * @property {string} path
 * @property {string} title the `<title>`, with any site suffix already on it
 * @property {string} description
 * @property {HeadImage | string} image the page's card, or the site's default: a card is always sent. Pass the object with its
 *   size and alt; a bare URL is still read, but writes a card without them, and the audit flags it
 * @property {string} [siteName]
 * @property {string} [socialTitle] `og:title` and `twitter:title`, where they differ from `title`
 * @property {string} [socialDescription]
 * @property {"website" | "article" | "book" | "profile"} [type]
 * @property {string} [canonical] an absolute `http:` or `https:` URL without a user name or password, where it is not
 *   `origin` + `path`. Anything else (a path, a protocol-relative `//host/x`, another scheme, one with credentials) is
 *   ignored and the canonical is `origin` + `path`, so a bad value cannot name another host's page. A different host
 *   is still accepted: a page syndicated from elsewhere names its source
 * @property {string} [locale] e.g. `en_US`
 * @property {boolean} [noindex]
 * @property {ArticleFacts} [article] `article:*` tags; pass the same facts to the schema's `article` so the two agree
 * @property {HeadVideo[]} [videos] the page's videos, each as `og:video` with its type and size; pass the same to the schema's
 *   `videoObject`
 * @property {string} [markdown] the page's Markdown copy (`markdownPath(path)` from `llms`), absolute or a path on `origin`, linked as
 *   `<link rel="alternate" type="text/markdown">` so an agent can find it
 * @property {HeadFeed[]} [feeds] the site's or the page's feeds, each linked as `<link rel="alternate">` so a reader finds it
 * @property {boolean} [keepTrailingSlash] keep a trailing slash on `path` in the canonical and `og:url`; by default
 *   `/about/` is written `/about` (the home page stays `/`), so one page has one canonical URL. A route served only with its
 *   slash (a feed's page at `/feed/news/`) keeps it.
 */

/**
 * @typedef {object} HeadFeed
 * @property {"rss" | "atom" | "json" | (string & {})} type `rss`, `atom` and `json` name the usual media types; any other
 *   value is written as the type
 * @property {string} href absolute, or a path on `origin`
 * @property {string} [title] e.g. "Example Co (RSS)"
 */

/** @type {Record<string, string>} */
const IMAGE_TYPES = {
  avif: "image/avif",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
};

/** @type {Record<string, string>} */
const VIDEO_TYPES = {
  m4v: "video/mp4",
  mov: "video/quicktime",
  mp4: "video/mp4",
  ogv: "video/ogg",
  webm: "video/webm",
};

/** @type {Record<string, string>} */
const FEED_TYPES = {
  rss: "application/rss+xml",
  atom: "application/atom+xml",
  json: "application/feed+json",
};

/**
 * The full head of a public page: title, description, canonical, Open Graph and Twitter. `twitter:card` is always
 * `summary_large_image`, because the image is required: a card without one renders as a bare link. The image's type is the one
 * passed, else its extension's when the URL has no query, and `twitter:image:alt` is cut to X's 420 characters. An absent date writes no tag,
 * since an empty `article:published_time` claims there is no date.
 *
 * @param {HeadInput} input
 * @returns {HeadTag[]}
 */
export function headTags(input) {
  const {
    origin,
    title,
    description,
    siteName,
    type = "website",
    locale,
    noindex,
    article,
  } = input;
  const url = canonicalUrl(input);
  const image = typeof input.image === "string" ? { url: input.image } : input.image;
  const imageUrl = absoluteUrl(origin, image.url);
  const socialTitle = input.socialTitle ?? title;
  const socialDescription = input.socialDescription ?? description;

  /** @type {HeadTag[]} */
  const tags = [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: url },
  ];
  if (input.markdown)
    tags.push({
      tagName: "link",
      rel: "alternate",
      type: "text/markdown",
      href: absoluteUrl(origin, input.markdown),
    });
  for (const feed of input.feeds ?? []) {
    /** @type {HeadTag} */
    const link = {
      tagName: "link",
      rel: "alternate",
      type: FEED_TYPES[feed.type] ?? feed.type,
      href: absoluteUrl(origin, feed.href),
    };
    if (feed.title) link.title = feed.title;
    tags.push(link);
  }
  // Without max-image-preview:large, Google shows only a thumbnail of the card in Discover and image results.
  tags.push({ name: "robots", content: noindex ? "noindex, follow" : "max-image-preview:large" });
  if (siteName) tags.push({ property: "og:site_name", content: siteName });
  tags.push(
    { property: "og:type", content: type },
    { property: "og:title", content: socialTitle },
    { property: "og:description", content: socialDescription },
    { property: "og:url", content: url },
  );
  if (locale) tags.push({ property: "og:locale", content: locale });
  tags.push({ property: "og:image", content: imageUrl });
  const imageType = image.type ?? typeOf(imageUrl, IMAGE_TYPES);
  if (imageType) tags.push({ property: "og:image:type", content: imageType });
  if (image.width) tags.push({ property: "og:image:width", content: String(image.width) });
  if (image.height) tags.push({ property: "og:image:height", content: String(image.height) });
  if (image.alt) tags.push({ property: "og:image:alt", content: image.alt });
  for (const video of input.videos ?? []) {
    const videoUrl = absoluteUrl(origin, video.url);
    tags.push({ property: "og:video", content: videoUrl });
    if (videoUrl.startsWith("https:"))
      tags.push({ property: "og:video:secure_url", content: videoUrl });
    const videoType = video.type ?? typeOf(videoUrl, VIDEO_TYPES);
    if (videoType) tags.push({ property: "og:video:type", content: videoType });
    if (video.width) tags.push({ property: "og:video:width", content: String(video.width) });
    if (video.height) tags.push({ property: "og:video:height", content: String(video.height) });
  }
  if (article) tags.push(...articleTags(article));
  tags.push(
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: socialTitle },
    { name: "twitter:description", content: socialDescription },
    { name: "twitter:image", content: imageUrl },
  );
  if (image.alt)
    tags.push({
      name: "twitter:image:alt",
      content: truncateForSerp(image.alt, TWITTER_ALT_LIMIT),
    });
  return tags;
}

/**
 * The media type a URL's extension names, or undefined for one it does not know or a URL with a query, whose response a transform
 * may serve as another type than its name.
 *
 * @param {string} url
 * @param {Record<string, string>} types
 */
function typeOf(url, types) {
  if (/[?]/.test(url)) return undefined;
  const extension = /\.([a-z0-9]+)$/i.exec(url.split("#")[0] ?? "")?.[1];
  return extension ? types[extension.toLowerCase()] : undefined;
}

/** @param {ArticleFacts} article @returns {HeadTag[]} */
function articleTags(article) {
  const { published, modified } = articleDates(article);
  /** @type {HeadTag[]} */
  const tags = [];
  if (published) tags.push({ property: "article:published_time", content: published });
  if (modified) tags.push({ property: "article:modified_time", content: modified });
  if (article.author) tags.push({ property: "article:author", content: article.author });
  for (const tag of article.tags ?? []) tags.push({ property: "article:tag", content: tag });
  return tags;
}

/**
 * The ISO dates both the Open Graph tags and the Article schema write, so the two cannot disagree. A missing or unreadable
 * date is undefined.
 *
 * @param {ArticleFacts} article
 * @returns {{ published: string | undefined, modified: string | undefined }}
 */
export function articleDates(article) {
  const published = isoTime(article.published) ?? undefined;
  return { published, modified: isoTime(article.modified) ?? published };
}

/**
 * A page path as a path on the site: an absolute URL is kept, and leading slashes collapse to one, so `//evil.example/a`
 * stays on the origin as `/evil.example/a` instead of becoming another host's address.
 *
 * @param {string} path
 */
function sitePath(path) {
  return /^https?:\/\//.test(path) ? path : path.replace(/^\/{2,}/, "/");
}

/** `/about/` is `/about`; `/` and an absolute URL are kept. @param {string} path */
function withoutTrailingSlash(path) {
  const clean = sitePath(path);
  if (/^https?:\/\//.test(clean)) return clean;
  const bare = clean.replace(/\/+(?=$|[?#])/, "");
  return bare === "" || /^[?#]/.test(bare) ? `/${bare}` : bare;
}

/** The size every share card is drawn at, the one Facebook, X and LinkedIn all show without cropping. */
const SHARE_CARD_SIZE = Object.freeze(/** @type {const} */ ({ width: 1200, height: 630 }));

/**
 * A drawn share card as `defineHead` reads it, so og:image carries its size and alt text.
 *
 * @param {string} url absolute https, or a path on `origin`
 * @param {string} alt
 * @returns {HeadImage}
 */
export function shareCard(url, alt) {
  return { url, ...SHARE_CARD_SIZE, alt };
}

/**
 * The page's canonical URL: `canonical` when it parses as an absolute `http:` or `https:` URL with no user name or
 * password, else `origin` + `path` (without a trailing slash unless `keepTrailingSlash`).
 *
 * @param {{ origin: string, path: string, canonical?: string, keepTrailingSlash?: boolean }} input
 * @returns {string}
 */
export function canonicalUrl({ origin, path, canonical, keepTrailingSlash }) {
  if (typeof canonical === "string" && /^https?:\/\//i.test(canonical)) {
    try {
      const parsed = new URL(canonical);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        !parsed.username &&
        !parsed.password
      )
        return canonical;
    } catch {
      // Not a URL: fall through to the page's own address.
    }
  }
  return absoluteUrl(origin, keepTrailingSlash ? sitePath(path) : withoutTrailingSlash(path));
}

/**
 * A path on `origin` made absolute; an absolute URL is kept as it is.
 *
 * @param {string} origin
 * @param {string} path
 */
export function absoluteUrl(origin, path) {
  if (/^https?:\/\//.test(path)) return path;
  if (path.startsWith("//")) return `https:${path}`;
  return `${origin.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * The tags as HTML, for a page built without React Router (a static build). Attribute values are escaped, and JSON-LD is
 * written by `scriptJson`, so a title holding `</script>` cannot end the script element.
 *
 * @param {HeadTag[]} tags
 * @returns {string}
 */
export function headHtml(tags) {
  return tags
    .map((tag) => {
      // A link first, as React Router reads them: a feed's link carries a `title` too.
      if ("tagName" in tag) {
        const type = tag.type ? ` type="${escapeXml(tag.type)}"` : "";
        const title = tag.title ? ` title="${escapeXml(tag.title)}"` : "";
        return `<link rel="${escapeXml(tag.rel)}"${type}${title} href="${escapeXml(tag.href)}">`;
      }
      if ("title" in tag) return `<title>${escapeXml(tag.title)}</title>`;
      if ("script:ld+json" in tag) {
        return `<script type="application/ld+json">${scriptJson(tag["script:ld+json"])}</script>`;
      }
      const [key, value] = "property" in tag ? ["property", tag.property] : ["name", tag.name];
      return `<meta ${key}="${escapeXml(value)}" content="${escapeXml(tag.content)}">`;
    })
    .join("\n");
}

/**
 * @typedef {object} SiteHead
 * @property {string} origin the site's production origin
 * @property {string} siteName `og:site_name`
 * @property {HeadImage | string} image the site's default card, for a page without its own: `{ url, width, height, alt }`,
 *   as `HeadInput`'s `image`
 * @property {string} [suffix] what follows a page's title in `<title>`, e.g. " | Example Co"; `searchTitle` drops it where the
 *   two do not fit
 * @property {string} [locale] `og:locale`, e.g. `en_US`
 * @property {HeadFeed[]} [feeds] the site's feeds, linked from every page
 * @property {Record<string, string>} [sections] the names of the section pages a breadcrumb trail passes through, by path
 *   (`{ "/blog": "Blog" }`); a path not named here is left out of the trail
 * @property {string} [description] the site's own description, for a page that passes none
 * @property {boolean} [wholeHomeTitle] the home page's `title` is already the whole `<title>`, so it takes no suffix
 */

/**
 * @typedef {Omit<HeadInput, "origin" | "siteName" | "image" | "locale" | "description"> & {
 *   description?: string,
 *   image?: HeadImage | string | null,
 *   imageAlt?: string,
 *   fullTitle?: boolean,
 *   pageType?: string,
 *   breadcrumbs?: Array<{ name: string, path: string }> | false,
 * }} PageHead
 * One page's head: `title` is the page's own title, without the suffix, unless `fullTitle` says it is already the whole
 * `<title>`, in which case the site's suffix is taken off it for the page's name in the graph and its breadcrumb. `feeds`
 * are added to the site's. `pageType` is the WebPage subtype (`CollectionPage` for a list, `AboutPage`,
 * `ProfilePage`, `SearchResultsPage`); `breadcrumbs` is the trail from the home page down, in place of the one built from
 * `sections`, or false for none. `description` falls back to the site's. `imageAlt` is the alt of the page's own `image` when
 * that is a URL or has none; the site's default card keeps its own. A path's trailing slash is dropped (`keepTrailingSlash`
 * keeps it), and with the site's `wholeHomeTitle` the home page's title is the whole `<title>`.
 */

/**
 * The per-site head builder around `headTags`: the site's facts once, then a function a route's `meta`
 * calls with the page's. The `<title>` is `searchTitle(title, suffix)` (the suffix dropped and the title cut where both do
 * not fit) and the share card keeps the whole title as `socialTitle`; the description is cut at a word to
 * `SERP_DESCRIPTION`'s width, and the share card keeps it whole. An indexable page also gets its WebPage and BreadcrumbList
 * as one JSON-LD graph, joined to the site's `website` node by its `@id`, so no page goes without them.
 *
 * @param {SiteHead} site
 * @returns {(page: PageHead) => HeadTag[]}
 */
export function defineHead(site) {
  return ({ fullTitle: whole, image, imageAlt, feeds, pageType, breadcrumbs, ...input }) => {
    const path = input.keepTrailingSlash ? sitePath(input.path) : withoutTrailingSlash(input.path);
    const fullTitle = whole ?? (site.wholeHomeTitle && path === "/" ? true : undefined);
    const description = input.description ?? site.description ?? "";
    const page = { ...input, path, description };
    const card =
      image && imageAlt
        ? typeof image === "string"
          ? { url: image, alt: imageAlt }
          : { ...image, alt: image.alt ?? imageAlt }
        : image;
    const title = fullTitle ? page.title : searchTitle(page.title, site.suffix ?? "");
    const tags = headTags({
      ...page,
      origin: site.origin,
      siteName: site.siteName,
      locale: site.locale,
      image: card ?? site.image,
      title,
      socialTitle: page.socialTitle ?? (title === page.title ? undefined : page.title),
      description: truncateForSerp(page.description, SERP_DESCRIPTION),
      socialDescription: page.socialDescription ?? page.description,
      feeds: [...(site.feeds ?? []), ...(feeds ?? [])],
    });
    if (page.noindex) return tags;
    const url = canonicalUrl({ ...page, origin: site.origin });
    const name =
      fullTitle && site.suffix && page.title.endsWith(site.suffix)
        ? page.title.slice(0, -site.suffix.length)
        : page.title;
    const trail =
      breadcrumbs === false
        ? []
        : (breadcrumbs ?? sectionTrail(site, page.path, name, page.keepTrailingSlash));
    /** @type {Record<string, unknown>[]} */
    const nodes = [
      {
        "@type": pageType ?? "WebPage",
        "@id": `${url}#webpage`,
        url,
        name,
        description: page.description,
        isPartOf: { "@id": `${site.origin}/#website` },
        ...(trail.length >= BREADCRUMB_MIN_ITEMS
          ? { breadcrumb: { "@id": `${url}#breadcrumb` } }
          : {}),
      },
    ];
    if (trail.length >= BREADCRUMB_MIN_ITEMS) {
      nodes.push({
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: trail.map((crumb, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: crumb.name,
          item: absoluteUrl(site.origin, crumb.path),
        })),
      });
    }
    tags.push({ "script:ld+json": { "@context": "https://schema.org", "@graph": nodes } });
    return tags;
  };
}

/**
 * Home, each section above the page that `site.sections` names, then the page. The home page's trail is itself alone.
 *
 * @param {SiteHead} site
 * @param {string} path
 * @param {string} title
 * @param {boolean} [keepSlash] a site whose pages live at a trailing slash keeps it on every crumb, as on the canonical
 */
function sectionTrail(site, path, title, keepSlash) {
  const bare = withoutTrailingSlash(path).replace(/[?#].*$/, "");
  if (bare === "/") return [{ name: site.siteName, path: "/" }];
  const at = (/** @type {string} */ p) => (keepSlash ? `${p}/` : p);
  const parts = bare.split("/").filter(Boolean);
  const sections = parts
    .slice(0, -1)
    .map((_, i) => `/${parts.slice(0, i + 1).join("/")}`)
    .filter((p) => site.sections?.[p]);
  return [
    { name: site.siteName, path: "/" },
    ...sections.map((p) => ({ name: site.sections?.[p] ?? "", path: at(p) })),
    { name: title, path: at(bare) },
  ];
}

/**
 * The root route's loader data, read from a route's `meta` matches: the one place a page's title suffix, the site's
 * settings or the request origin are loaded once for every page. Undefined when the root has no loader data (an error
 * page). React Router 8 names it `loaderData`.
 *
 * @template T
 * @param {ReadonlyArray<{ id: string, loaderData?: unknown } | undefined>} matches
 * @returns {T | undefined}
 */
export function rootLoaderData(matches) {
  return /** @type {T | undefined} */ (matches.find((match) => match?.id === "root")?.loaderData);
}

/**
 * A signed-in, admin or other private page's whole head: its title and `robots: noindex`, and nothing a share card or a
 * search result would read. The Worker also sends `X-Robots-Tag: noindex` on these paths, which covers their redirects
 * and resource routes, where no meta can go.
 *
 * @param {string} title
 * @returns {Array<{ title: string } | { name: string, content: string }>}
 */
export function privateMeta(title) {
  return [{ title }, { name: "robots", content: "noindex" }];
}

export {
  SERP_DESCRIPTION,
  SERP_TITLE,
  metaText,
  searchTitle,
  serpWidth,
  truncateForSerp,
} from "./serp.mjs";
