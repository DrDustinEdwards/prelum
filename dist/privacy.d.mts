/**
 * A string as HTML: escaped, with `[words](address)` turned into a link and `code` into code. Only https:, mailto: and
 * root-relative addresses become links; any other text stays text.
 * @param {string} text
 * @returns {string}
 */
export function privacyInline(text: string): string;
/**
 * The privacy page for one site.
 * @param {PrivacyOptions} options
 * @returns {PrivacyPolicy}
 */
export function privacyPolicy(options: PrivacyOptions): PrivacyPolicy;
/**
 * A paragraph (a string) or a bullet list (an array of strings).
 * @typedef {string | string[]} PrivacyBlock
 */
/**
 * One numbered section of the page.
 * @typedef {object} PrivacySection
 * @property {string} id The anchor, `who`, `every-visit`, ...
 * @property {string} title
 * @property {PrivacyBlock[]} blocks
 * @property {string} html The blocks as HTML, for Capsomer's RichText.
 * @property {string} markdown The blocks as Markdown, under no heading, for a site that stores its pages as Markdown.
 */
/**
 * @typedef {object} PrivacyFeature A part of the site that takes something from a visitor, such as a mailing list, an
 *   account or a contact form. It is a section of its own, between "What every visit leaves" and "Cookies".
 * @property {string} id
 * @property {string} title
 * @property {PrivacyBlock[]} blocks What is taken, why, and who sees it.
 */
/**
 * @typedef {object} PrivacyStorage One cookie, or one value kept in the browser.
 * @property {string | string[]} name One name, or several that share what they do and how long they last.
 * @property {"cookie" | "local storage"} kind
 * @property {string} does What it holds, as a noun phrase with no full stop: "your light or dark choice".
 * @property {string} lasts How long the browser keeps it, after "Kept": "for a year" or "until you sign out".
 */
/**
 * @typedef {object} PrivacyRecipient Someone besides Cloudflare and Sentry who receives something.
 * @property {string} name
 * @property {string} does What it receives and does, as a sentence's end: "takes your card payment".
 * @property {string} [policy] The address of its own privacy policy.
 */
/**
 * @typedef {object} PrivacyOptions
 * @property {string} site The name the page uses for the site, "Germomics".
 * @property {string} host The domain, "germomics.com".
 * @property {string} [email] Where a person writes about their information.
 * @property {string} [contactPath] The site's contact page, `/contact`, for a site with no address to show. One of `email` and
 *   `contactPath` is required.
 * @property {string} updated The day the text last changed, YYYY-MM-DD.
 * @property {string} [operator] Who runs the site, "Foxing LLC". Leave out when the site does not say.
 * @property {string} [address] Its public mailing address; only with an operator.
 * @property {number} traces The share of requests Cloudflare traces, 0 to 1, from the site's wrangler config.
 * @property {{ except?: string } | false} [analytics] Cloudflare Web Analytics, on by default; `except` names the pages
 *   it is off on. `false` for a site that does not run it.
 * @property {boolean} [errorReports] Sentry's error reports, on by default.
 * @property {{ days: number } | false} [missingPages] The 404 count and how long it is kept (90 by default).
 * @property {boolean} [backups] The nightly backup of the site's database and files to Amazon S3 (capsid-backups), on by
 *   default for every site on it.
 * @property {boolean} [browserReports] The browser's CSP and slow-interaction reports (./csp-report), on by default.
 * @property {PrivacyFeature[]} [features]
 * @property {PrivacyStorage[]} [storage]
 * @property {PrivacyRecipient[]} [recipients]
 * @property {string[]} [retention] How long the site's own features keep things, one line each.
 * @property {string[]} [choices] The site's own ways to see, change or delete what it holds, one line each.
 * @property {boolean} [children] Whether the page says the site is not meant for children under 13: on when the site has
 *   features, since a site that takes something from visitors must say so, off for one that takes nothing.
 */
/**
 * @typedef {object} PrivacyPolicy
 * @property {string} title
 * @property {string} updated
 * @property {PrivacySection[]} sections
 * @property {string} markdown The whole page as Markdown, each section under an h2, for a site whose pages are Markdown.
 */
/** How long Cloudflare keeps Workers Logs and traces on the paid Workers plan (developers.cloudflare.com/workers/observability/logs/workers-logs). */
export const LOG_RETENTION_DAYS: 7;
/**
 * A paragraph (a string) or a bullet list (an array of strings).
 */
export type PrivacyBlock = string | string[];
/**
 * One numbered section of the page.
 */
export type PrivacySection = {
    /**
     * The anchor, `who`, `every-visit`, ...
     */
    id: string;
    title: string;
    blocks: PrivacyBlock[];
    /**
     * The blocks as HTML, for Capsomer's RichText.
     */
    html: string;
    /**
     * The blocks as Markdown, under no heading, for a site that stores its pages as Markdown.
     */
    markdown: string;
};
/**
 * A part of the site that takes something from a visitor, such as a mailing list, an
 *   account or a contact form. It is a section of its own, between "What every visit leaves" and "Cookies".
 */
export type PrivacyFeature = {
    id: string;
    title: string;
    /**
     * What is taken, why, and who sees it.
     */
    blocks: PrivacyBlock[];
};
/**
 * One cookie, or one value kept in the browser.
 */
export type PrivacyStorage = {
    /**
     * One name, or several that share what they do and how long they last.
     */
    name: string | string[];
    kind: "cookie" | "local storage";
    /**
     * What it holds, as a noun phrase with no full stop: "your light or dark choice".
     */
    does: string;
    /**
     * How long the browser keeps it, after "Kept": "for a year" or "until you sign out".
     */
    lasts: string;
};
/**
 * Someone besides Cloudflare and Sentry who receives something.
 */
export type PrivacyRecipient = {
    name: string;
    /**
     * What it receives and does, as a sentence's end: "takes your card payment".
     */
    does: string;
    /**
     * The address of its own privacy policy.
     */
    policy?: string | undefined;
};
export type PrivacyOptions = {
    /**
     * The name the page uses for the site, "Germomics".
     */
    site: string;
    /**
     * The domain, "germomics.com".
     */
    host: string;
    /**
     * Where a person writes about their information.
     */
    email?: string | undefined;
    /**
     * The site's contact page, `/contact`, for a site with no address to show. One of `email` and
     * `contactPath` is required.
     */
    contactPath?: string | undefined;
    /**
     * The day the text last changed, YYYY-MM-DD.
     */
    updated: string;
    /**
     * Who runs the site, "Foxing LLC". Leave out when the site does not say.
     */
    operator?: string | undefined;
    /**
     * Its public mailing address; only with an operator.
     */
    address?: string | undefined;
    /**
     * The share of requests Cloudflare traces, 0 to 1, from the site's wrangler config.
     */
    traces: number;
    /**
     * Cloudflare Web Analytics, on by default; `except` names the pages
     * it is off on. `false` for a site that does not run it.
     */
    analytics?: false | {
        except?: string;
    } | undefined;
    /**
     * Sentry's error reports, on by default.
     */
    errorReports?: boolean | undefined;
    /**
     * The 404 count and how long it is kept (90 by default).
     */
    missingPages?: false | {
        days: number;
    } | undefined;
    /**
     * The nightly backup of the site's database and files to Amazon S3 (capsid-backups), on by
     * default for every site on it.
     */
    backups?: boolean | undefined;
    /**
     * The browser's CSP and slow-interaction reports (./csp-report), on by default.
     */
    browserReports?: boolean | undefined;
    features?: PrivacyFeature[] | undefined;
    storage?: PrivacyStorage[] | undefined;
    recipients?: PrivacyRecipient[] | undefined;
    /**
     * How long the site's own features keep things, one line each.
     */
    retention?: string[] | undefined;
    /**
     * The site's own ways to see, change or delete what it holds, one line each.
     */
    choices?: string[] | undefined;
    /**
     * Whether the page says the site is not meant for children under 13: on when the site has
     * features, since a site that takes something from visitors must say so, off for one that takes nothing.
     */
    children?: boolean | undefined;
};
export type PrivacyPolicy = {
    title: string;
    updated: string;
    sections: PrivacySection[];
    /**
     * The whole page as Markdown, each section under an h2, for a site whose pages are Markdown.
     */
    markdown: string;
};
