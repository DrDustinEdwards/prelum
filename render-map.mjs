// The :::map directive: named places from a CSV block, drawn by Enarratio's placeMap over the author's own streets and
// water. One drawing serves light and dark, because its colors are the site's theme properties, as a chart's are.

// The namespace, not the name: a site on an Enarratio older than 0.20.0 has no placeMap, and must still load its charts.
// The subpath itself is in every version the peer range allows (0.7.3 exports ./map).
import * as maps from "enarratio/map";

import { figureWords, frameOf, parseChartCsv } from "./render-chart.mjs";

/** The language of the fenced block (or the loaded `basemap`) that holds the streets and water. */
export const BASEMAP_LANG = "geojson";

const DEFAULT_WIDTH = 700;
// The phone drawing, put in under 30rem: the width of the column a 320 px phone leaves, so its text keeps 12 px there.
const NARROW_WIDTH = 288;
// Streets for a town are a few hundred kilobytes; over this the page would carry more map than words.
const MAX_BASEMAP_CHARS = 1024 * 1024;
const LINES_AND_AREAS = ["LineString", "MultiLineString", "Polygon", "MultiPolygon"];

/** @param {string} raw @param {string} what */
function degrees(raw, what) {
  const value = Number(raw);
  if (raw === "" || !Number.isFinite(value))
    throw new Error(`:::map ${what} is "${raw}", which is not a number`);
  return value;
}

/**
 * The places: the first column names each, `Longitude` and `Latitude` place it, and an optional `Note` says a few words.
 *
 * @param {string} csv
 */
function readPlaces(csv) {
  const { columns, rows } = parseChartCsv(csv);
  const at = (/** @type {string} */ name) =>
    columns.findIndex((column) => column.toLowerCase() === name);
  const [lon, lat, note] = [at("longitude"), at("latitude"), at("note")];
  if (lon < 1 || lat < 1) {
    throw new Error(
      `:::map data needs the place's name in the first column, then Longitude and Latitude columns (have ${columns.join(", ")})`,
    );
  }
  const data = rows.map((row, i) => ({
    name: row[0] ?? "",
    longitude: degrees(row[lon] ?? "", `row ${i + 1} Longitude`),
    latitude: degrees(row[lat] ?? "", `row ${i + 1} Latitude`),
    ...(note > 0 && row[note] ? { note: row[note] } : {}),
  }));
  return { placeHeader: columns[0] ?? "Place", data };
}

/**
 * `routes="A > B; C > D"`: a measured straight line between two named places.
 *
 * @param {string} raw
 * @param {string[]} names
 */
function readRoutes(raw, names) {
  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [from, to, ...rest] = part.split(">").map((name) => name.trim());
      if (!from || !to || rest.length > 0) {
        throw new Error(`:::map route "${part}" is not "one place > another place"`);
      }
      for (const name of [from, to]) {
        if (!names.includes(name)) {
          throw new Error(`:::map route names "${name}", which is not a place in the data`);
        }
      }
      return { from, to };
    });
}

/**
 * `extent="west, south, east, north"`: the box to show, when the places alone would crop the streets that matter.
 *
 * @param {string} raw
 * @returns {[[number, number], [number, number]]}
 */
function readExtent(raw) {
  const parts = raw.split(",").map((part) => degrees(part.trim(), "extent"));
  const [west, south, east, north] = parts;
  if (
    parts.length !== 4 ||
    west === undefined ||
    south === undefined ||
    east === undefined ||
    north === undefined ||
    west >= east ||
    south >= north
  ) {
    throw new Error(':::map extent is "west, south, east, north" in degrees');
  }
  return [
    [west, south],
    [east, north],
  ];
}

/**
 * The streets and water, a GeoJSON FeatureCollection of lines and areas in longitude and latitude. A feature with the
 * property `tone: "water"` is drawn as water; a `name` property is printed along it where there is room.
 *
 * @param {string} text
 */
function readBasemap(text) {
  if (text.length > MAX_BASEMAP_CHARS) {
    throw new Error(
      `:::map basemap is ${text.length} characters and the limit is ${MAX_BASEMAP_CHARS}; keep only the streets the map shows`,
    );
  }
  /** @type {any} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(":::map basemap is not JSON");
  }
  if (parsed?.type !== "FeatureCollection" || !Array.isArray(parsed.features)) {
    throw new Error(":::map basemap must be a GeoJSON FeatureCollection");
  }
  /** @type {any[]} */
  const water = [];
  /** @type {any[]} */
  const land = [];
  for (const feature of parsed.features) {
    const type = feature?.geometry?.type;
    if (feature?.type !== "Feature" || !LINES_AND_AREAS.includes(type)) {
      throw new Error(
        `:::map basemap holds a ${type ?? feature?.type ?? "feature with no geometry"}; it draws only ${LINES_AND_AREAS.join(", ")}`,
      );
    }
    (feature.properties?.tone === "water" ? water : land).push(feature);
  }
  const layer = (/** @type {any[]} */ features) => ({
    geometry: { type: "FeatureCollection", features },
    labels: "name",
  });
  return [
    ...(water.length > 0 ? [{ ...layer(water), tone: /** @type {const} */ ("water") }] : []),
    ...(land.length > 0 ? [layer(land)] : []),
  ];
}

/**
 * @param {Record<string, string>} attrs
 * @param {string} csv
 * @param {Record<string, string>} [blocks] the directive's other fenced blocks by language; `geojson` is the basemap
 */
export function buildMapModel(attrs, csv, blocks = {}) {
  const title = (attrs.title ?? "").trim();
  const alt = (attrs.alt ?? "").trim();
  if (!alt) throw new Error(`:::map "${title || "map"}" requires an alt attribute`);
  const units = (attrs.units ?? "").trim();
  if (units && units !== "metric" && units !== "imperial") {
    throw new Error(':::map units is "metric" or "imperial"');
  }

  const { placeHeader, data } = readPlaces(csv);
  const routes = readRoutes(
    attrs.routes ?? "",
    data.map((place) => place.name),
  );
  const basemap = blocks[BASEMAP_LANG];
  /** @type {string[]} */
  const issues = [];
  // Cast: Enarratio's GeoJSON type is checked by its own reader, which throws for what it cannot draw.
  const options = /** @type {any} */ ({
    alt,
    ...(title ? { title } : {}),
    ...figureWords(attrs, "map"),
    data,
    placeHeader,
    ...(routes.length > 0 ? { routes } : {}),
    ...(basemap ? { basemap: readBasemap(basemap) } : {}),
    ...(units ? { units } : {}),
    ...(attrs.extent ? { extent: readExtent(attrs.extent) } : {}),
  });
  const draw = /** @type {any} */ (maps).placeMap;
  if (typeof draw !== "function") throw new Error(":::map needs enarratio 0.20.0 or later");
  const html = draw({
    ...options,
    width: DEFAULT_WIDTH,
    onIssue: (/** @type {{ message: string }} */ issue) => issues.push(issue.message),
  });
  const narrow = frameOf(draw({ ...options, width: NARROW_WIDTH, onIssue: () => {} }));
  const narrowHeight = Number(/ height="([\d.]+)"/.exec(narrow)?.[1]);
  if (!Number.isFinite(narrowHeight)) throw new Error("Enarratio returned a map with no height");
  return {
    type: "map",
    alt,
    title,
    html,
    issues,
    redraw: { narrow },
    narrowHeight,
    narrowWidth: NARROW_WIDTH,
  };
}
