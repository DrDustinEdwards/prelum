/**
 * @param {Record<string, string>} attrs
 * @param {string} csv
 * @param {Record<string, string>} [blocks] the directive's other fenced blocks by language; `geojson` is the basemap
 */
export function buildMapModel(attrs: Record<string, string>, csv: string, blocks?: Record<string, string>): {
    type: string;
    alt: string;
    title: string;
    html: any;
    issues: string[];
    redraw: {
        narrow: string;
    };
    narrowHeight: number;
    narrowWidth: number;
};
/** The language of the fenced block (or the loaded `basemap`) that holds the streets and water. */
export const BASEMAP_LANG: "geojson";
