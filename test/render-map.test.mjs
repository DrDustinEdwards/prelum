// The :::map directive: what it draws, that the one drawing follows the site's theme, and what it refuses.

import assert from "node:assert/strict";
import test from "node:test";

import { editorialPack } from "../render-packs.mjs";
import { core, refuses } from "./render-config.mjs";

test("a map draws its places over the author's streets in the site's theme, with a phone drawing waiting, and is refused with a reason when misused", async () => {
  /** @type {string[]} */
  const asked = [];
  const streets = JSON.stringify({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { name: "Canal", tone: "water" },
        geometry: { type: "LineString", coordinates: [[30.3, 59.9245], [30.32, 59.929]] }, // prettier-ignore
      },
      {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: [[30.301, 59.9295], [30.319, 59.9262]] }, // prettier-ignore
      },
    ],
  });
  const options = {
    packs: [
      editorialPack({
        assetPrefix: "x-",
        chartData: async (/** @type {string} */ src) => {
          asked.push(src);
          return streets;
        },
      }),
    ],
  };
  const places =
    "```csv\nPlace,Longitude,Latitude,Note\nThe garret,30.311,59.9278,Fifth floor\nThe bridge,30.3136,59.9258,\n```";
  const map = (/** @type {string} */ attrs, body = places) =>
    core(`:::map{alt="Two places by a canal" ${attrs}}\n${body}\n:::`, options);

  const { html } = await map(
    'title="A walk" basemap="/media/streets.geojson" routes="The garret > The bridge"',
  );
  assert.deepEqual(asked, ["/media/streets.geojson"]);
  assert.match(
    html,
    /<div class="cap-chart" data-enarratio-redraw="[^"]*" data-keep-shape="fill" style="--cap-narrow-height: (\d+)px; --cap-narrow-ratio: 288 \/ \1">/,
  );
  assert.match(html, /data-enarratio="place-map"/);
  // The theme's properties, never a color of its own: the one drawing is right in light and in dark.
  assert.match(html, /var\(--enarratio-water, var\(--enarratio-grid\)\)/);
  assert.doesNotMatch(html, /(fill|stroke)="#/);
  assert.match(html, /The garret to The bridge is \d+ m in a straight line/);
  assert.match(html, /<td>Fifth floor<\/td>/);

  await refuses(
    map('routes="The garret > The mill"'),
    /route names "The mill", which is not a place/,
  );
  await refuses(map('units="leagues"'), /units is "metric" or "imperial"/);
  await refuses(map('extent="30.3, 59.93, 30.32, 59.92"'), /extent is "west, south, east, north"/);
  await refuses(
    map("", "```csv\nPlace,Lon,Lat\nA,1,2\n```"),
    /then Longitude and Latitude columns/,
  );
  await refuses(
    map("", "```csv\nPlace,Longitude,Latitude\nA,east,2\n```"),
    /row 1 Longitude is "east"/,
  );
  await refuses(
    map("", `${places}\n\n\`\`\`geojson\n{"type":"Point"}\n\`\`\``),
    /must be a GeoJSON FeatureCollection/,
  );
  await refuses(
    map('basemap="/media/streets.geojson"', `${places}\n\n\`\`\`geojson\n${streets}\n\`\`\``),
    /holds a geojson block; give the data one way/,
  );
  await refuses(
    core(`:::map{title="No alt"}\n${places}\n:::`, options),
    /requires an alt attribute/,
  );
  // One block of streets: a second is refused, not silently dropped.
  await refuses(
    map("", `${places}\n\n\`\`\`geojson\n${streets}\n\`\`\`\n\n\`\`\`geojson\n${streets}\n\`\`\``),
    /holds two ```geojson blocks; it takes one/,
  );
  // A chart that cites its data still takes no block of its own, whatever the block's language.
  await refuses(
    core(
      ':::chart{type="bar" x="a" y="b" alt="x" src="/media/a.csv"}\n```\na,b\n1,2\n```\n:::',
      options,
    ),
    /holds a CSV block; give the data one way/,
  );
});
