/**
 * @param {string} text
 * @returns {{ columns: string[], rows: string[][] }}
 */
export function parseChartCsv(text: string): {
    columns: string[];
    rows: string[][];
};
/**
 * The figure's words beside the drawing, from the directive's attributes (Enarratio's options):
 * a subtitle, notes, a source (linked with `source-href`), a byline and axis units.
 *
 * @param {Record<string, string>} attrs
 * @param {string} [directive] the directive's name, for the refusal
 */
export function figureWords(attrs: Record<string, string>, directive?: string): {
    yUnit?: string | undefined;
    xUnit?: string | undefined;
    byline?: string | undefined;
    source?: string | {
        name: string;
        href: string;
    } | undefined;
    notes?: string | undefined;
    subtitle?: string | undefined;
};
/**
 * The drawing's frame (`div.enarratio-frame` and its SVG) out of a figure Enarratio wrote.
 *
 * @param {string} html
 */
export function frameOf(html: string): string;
/**
 * @param {Record<string, string>} attrs
 * @param {string} csv
 * @param {{ strict?: boolean }} [options] `strict` refuses the chart on an issue in STRICT_CHART_ISSUES, where
 *   the default only reports it, so an editor can block a publish on one
 */
export function buildChartModel(attrs: Record<string, string>, csv: string, { strict }?: {
    strict?: boolean;
}): {
    narrowHeight?: number | undefined;
    type: string;
    alt: string;
    title: string;
    columns: string[];
    rows: string[][];
    html: string;
    issues: string[];
    redraw: {
        chart: "bar" | "line" | "area";
        options: Record<string, unknown>;
    } | {
        narrow: string;
    };
};
/**
 * The figure Enarratio drew, as hast, in Capsomer's chart frame: the markup of its `frameHtml(figure)`,
 * `div.cap-chart > div.cap-chart-figure > figure.enarratio`, written here so Capsomer is not a dependency.
 * Parsed rather than allowDangerousHtml, which would open raw HTML in every post. Enarratio's figcaption
 * is the head (title and finding). The author's caption is the caption under the chart, where Enarratio
 * puts its own; the directive's figure takes Enarratio's classes and data attributes, so there is one figure.
 *
 * @param {{ html: string, redraw: Record<string, unknown>, narrowHeight?: number, narrowWidth?: number }} model a chart's model, or a map's
 * @param {import("hast").ElementContent[]} captionChildren hast for an author-written caption, may be empty
 * @param {import("hast").Element} figure the directive's figure node, which becomes the frame
 * @returns {import("hast").ElementContent[]}
 */
export function renderChartHast(model: {
    html: string;
    redraw: Record<string, unknown>;
    narrowHeight?: number;
    narrowWidth?: number;
}, captionChildren: import("hast").ElementContent[], figure: import("hast").Element): import("hast").ElementContent[];
export const CHART_TYPES: string[];
