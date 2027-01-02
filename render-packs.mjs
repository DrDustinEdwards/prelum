// The editorial directives, registered as a pack so a site opts into them rather than inheriting them:
// :swatch, :pullquote, :::sidenote, :::chart, :::map and :::diagram. The core (render-nomath.mjs) knows nothing of these names. A site that needs a
// directive of its own writes a pack of the same shape: { name, directives, setup }.

import { visit } from "unist-util-visit";

import { buildChartModel, renderChartHast } from "./render-chart.mjs";
import { BASEMAP_LANG, buildMapModel } from "./render-map.mjs";
import {
  DIAGRAM_THEMES,
  buildDiagramModel,
  diagramAssetPath,
  diagramSize,
  renderDiagramHast,
} from "./render-diagram.mjs";
import { refuseHeading, rehypeModelMarker, remarkModelDirective } from "./render-directives.mjs";
import { attrsOf, where } from "./render-blocks.mjs";
import { ContentError } from "./render-error.mjs";

// Hex only: a named color, rgb() or color-mix() makes the render depend on the UA or the cascade.
// Anchored at both ends, or #6B4FBBZZ would pass on its prefix.
const SWATCH_HEX = /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;

/**
 * Uppercased so two spellings of one color render the same bytes. The chip is aria-hidden because the
 * code-span label is the second channel. The inline --swatch style is already permitted by
 * style-src-attr 'unsafe-inline' in the site's CSP, which a site using this pack must allow.
 *
 * @param {string} file
 */
function remarkSwatch(file) {
  return (/** @type {import("mdast").Root} */ tree) => {
    visit(tree, (node) => {
      if (node.type !== "textDirective" || node.name !== "swatch") return;

      const attrs = attrsOf(node);
      // Text children only: nested markup would put an element inside the <code> label.
      const label = (node.children ?? [])
        .map((child) => (child.type === "text" ? child.value : ""))
        .join("")
        .trim();
      // A line of the BODY: the tree is parsed without frontmatter, and the editor preview has no file.
      const at = where(node, ":swatch");

      const raw = (attrs.color ?? label).trim();
      if (raw.length === 0) {
        throw new ContentError(
          file,
          `${at} carries no color. Write :swatch[#RRGGBB], or ` +
            `:swatch[a label]{color=#RRGGBB} when the label is not the hex.`,
        );
      }
      if (!SWATCH_HEX.test(raw)) {
        throw new ContentError(
          file,
          `${at} cannot use ${JSON.stringify(raw)} as a color. Only #RGB, ` +
            `#RRGGBB and #RRGGBBAA are accepted: a named color, rgb() or ` +
            `color-mix() would make the rendered page depend on something ` +
            `outside this file.`,
        );
      }

      const hex = raw.toUpperCase();
      // Only a hex label is uppercased; a prose label stays as written.
      const text = attrs.color && label ? label : hex;

      node.data = {
        ...node.data,
        hName: "span",
        hProperties: { className: ["swatch"] },
      };
      node.children = /** @type {any} */ ([
        {
          // emphasis is only an inline carrier: hName replaces the tag before serialization.
          type: "emphasis",
          data: {
            hName: "span",
            hProperties: {
              className: ["swatch-chip"],
              style: `--swatch:${hex}`,
              "aria-hidden": "true",
            },
          },
          children: [],
        },
        {
          type: "inlineCode",
          value: text,
          data: { hProperties: { className: ["swatch-label"] } },
        },
      ]);
    });
  };
}

const PULL_QUOTE_LIMIT = 2;

/**
 * Stays in the prose flow and the site's stylesheet floats it into the rail: that aligns it with its paragraph
 * without measuring, on a plane that does not hydrate.
 *
 * @param {string} file
 */
function remarkSidenote(file) {
  return (/** @type {import("mdast").Root} */ tree) => {
    let noteIndex = 0;
    visit(tree, (node) => {
      if (node.type !== "containerDirective" || node.name !== "sidenote") return;

      const kind = attrsOf(node).kind;
      if (!kind) {
        throw new ContentError(
          file,
          ':::sidenote requires a kind attribute, for example :::sidenote{kind="Fallback"}. ' +
            "The label is the reader's only cue about what the note is before they read it.",
        );
      }

      refuseHeading(
        file,
        node,
        ". A heading is a section of the argument: it lands in the table of contents and is a " +
          "link target, and the rail is not where a section goes. Keep a note to prose.",
      );

      // Numbered in source order so #sn-1 stays the first note for anyone linking to it.
      noteIndex += 1;
      node.data = {
        ...node.data,
        hName: "aside",
        hProperties: { className: ["post-note"], id: `sn-${noteIndex}` },
      };
      node.children = [
        {
          type: "paragraph",
          data: { hName: "b", hProperties: { className: ["post-note-kind"] } },
          children: [{ type: "text", value: String(kind) }],
        },
        .../** @type {any[]} */ (node.children ?? []),
      ];
    });
  };
}

const PULL_QUOTE_MAX_CHARS = 160;

/**
 * Marks a sentence already in the prose instead of duplicating it, so the .md twin, which serves the
 * source verbatim, has it once. The raised copy is aria-hidden so a screen reader hears it once.
 *
 * @param {string} file
 */
function remarkPullQuote(file) {
  return (/** @type {import("mdast").Root} */ tree) => {
    let raised = 0;
    visit(tree, (node, index, parent) => {
      if (node.type !== "paragraph" || parent?.type !== "root" || index === undefined) return;

      /** @type {any[]} */
      const marks = [];
      visit(node, "textDirective", (child) => {
        if (child.name === "pullquote") marks.push(child);
      });
      if (marks.length === 0) return;

      const said = where(marks[0], ":pullquote");

      if (marks.length > 1) {
        throw new ContentError(
          file,
          `${said}: one paragraph carries ${marks.length} pull quotes. A paragraph has one ` +
            "sentence worth raising, and two raised above the same paragraph read as a list.",
        );
      }

      const mark = marks[0];
      const text = (mark.children ?? [])
        .map((/** @type {any} */ child) => (child.type === "text" ? child.value : ""))
        .join("")
        .trim();

      if (text.length === 0) {
        throw new ContentError(
          file,
          `${said} is empty. Wrap the sentence it should raise: :pullquote[the sentence].`,
        );
      }
      if (text.length > PULL_QUOTE_MAX_CHARS) {
        throw new ContentError(
          file,
          `${said} is ${text.length} characters and the limit is ${PULL_QUOTE_MAX_CHARS}. ` +
            "A pull quote is read at a glance; mark the clause rather than the sentence.",
        );
      }

      const at = (node.children ?? []).indexOf(mark);
      if (at === -1) {
        throw new ContentError(
          file,
          `${said} is nested inside other markup. It must sit directly in the paragraph, so the ` +
            "sentence it raises is the sentence a reader reads.",
        );
      }

      raised += 1;
      if (raised > PULL_QUOTE_LIMIT) {
        throw new ContentError(
          file,
          `${said} is pull quote number ${raised} and the limit is ${PULL_QUOTE_LIMIT}. ` +
            "A third one is a page with no emphasis left to spend.",
        );
      }

      node.children.splice(at, 1, .../** @type {any[]} */ (mark.children ?? []));

      parent.children.splice(index, 0, {
        type: "paragraph",
        data: {
          hName: "p",
          hProperties: { className: ["pull-quote"], "aria-hidden": "true" },
        },
        children: [{ type: "text", value: text }],
      });

      // Skip the quote just inserted and the paragraph it came from.
      return index + 2;
    });

    // Every mark handled above was spliced out of its paragraph, so one still in the tree sits where the pull quote cannot be raised
    // (a list item, a quote, a table cell). Left alone it renders as a bare <div> in the middle of a sentence.
    visit(tree, "textDirective", (node) => {
      if (node.name !== "pullquote") return;
      throw new ContentError(
        file,
        `${where(node, ":pullquote")} is not in a top-level paragraph. A pull quote is raised above its ` +
          "paragraph, so it cannot sit inside a list, a quote or a table.",
      );
    });
  };
}

/**
 * A basic guard on a chart `src` before it reaches the site's loader: no `..` segment (plain or percent-encoded), no backslash, no
 * control character and no scheme but http(s). It is not validation: the loader is handed the author's text and must itself allow only
 * what the site means to serve (its own media paths, its own hosts).
 *
 * @param {string} src
 * @returns {string | null} why it is refused, or null
 */
function chartSrcRefusal(src) {
  if (src.includes("\\")) return "holds a backslash";
  for (let i = 0; i < src.length; i += 1) {
    const code = src.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return "holds a control character";
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(src)?.[1]?.toLowerCase();
  if (scheme && scheme !== "http" && scheme !== "https")
    return `uses the ${scheme}: scheme; only http(s) or a path is read`;
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    // Left as written: a malformed escape is the loader's to refuse.
  }
  const path = decoded.split(/[?#]/)[0] ?? "";
  if (decoded.includes("\\")) return "holds a backslash";
  if (path.split("/").includes("..")) return "has a .. segment";
  return null;
}

/**
 * `:::chart{src="..."}` and `:::map{src="..." basemap="..."}`: the CSV, and a map's streets, come from the site's
 * `chartData(src, { file })`, called at render time, in place of the fenced block. Prelum fetches nothing itself, so without the hook a
 * cited file is refused; with it, the text it returns is the block. The path is the author's text and reaches the loader after only a
 * basic guard (chartSrcRefusal): the loader must validate it itself.
 *
 * @param {string} file
 * @param {((src: string, context: { file: string }) => string | Promise<string>) | undefined} chartData
 */
function remarkChartSource(file, chartData) {
  const CITES = [
    { directive: "chart", attribute: "src", lang: "csv", what: "a CSV block" },
    { directive: "map", attribute: "src", lang: "csv", what: "a CSV block" },
    { directive: "map", attribute: "basemap", lang: BASEMAP_LANG, what: `a ${BASEMAP_LANG} block` },
  ];
  return async (/** @type {import("mdast").Root} */ tree) => {
    /** @type {Array<{ node: any, cite: typeof CITES[number] }>} */
    const cited = [];
    visit(tree, (node) => {
      if (node.type !== "containerDirective") return;
      for (const cite of CITES) {
        if (node.name === cite.directive && typeof node.attributes?.[cite.attribute] === "string")
          cited.push({ node, cite });
      }
    });
    for (const { node, cite } of cited) {
      const src = node.attributes[cite.attribute].trim();
      const name = `:::${cite.directive} "${node.attributes.title ?? node.attributes.type ?? src}"`;
      const cites = `cites ${cite.attribute}="${src}"`;
      if (!src) throw new ContentError(file, `${name} has an empty ${cite.attribute}`);
      // A block with no language is data too, as the directive reads it.
      const held = (/** @type {any} */ child) =>
        child.type === "code" &&
        (cite.lang === BASEMAP_LANG ? child.lang === BASEMAP_LANG : child.lang !== BASEMAP_LANG);
      if ((node.children ?? []).some(held)) {
        throw new ContentError(
          file,
          `${name} ${cites} and holds ${cite.what}; give the data one way`,
        );
      }
      const refusal = chartSrcRefusal(src);
      if (refusal) throw new ContentError(file, `${name} ${cites}, which ${refusal}`);
      if (!chartData) {
        throw new ContentError(
          file,
          `${name} ${cites}, but this site passes no chartData loader to editorialPack, so there is nothing to read it with`,
        );
      }
      /** @type {unknown} */
      let text;
      try {
        text = await chartData(src, { file });
      } catch (error) {
        throw new ContentError(
          file,
          `${name}: ${cite.attribute}="${src}" did not load: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (typeof text !== "string")
        throw new ContentError(
          file,
          `${name}: the chartData loader returned no text for ${cite.attribute}="${src}"`,
        );
      node.children = [
        ...(node.children ?? []),
        { type: "code", lang: cite.lang, value: text.replace(/\r\n?/g, "\n").replace(/\n$/, "") },
      ];
    }
  };
}

const rehypeChart = rehypeModelMarker("data-chart", renderChartHast);

const remarkMap = remarkModelDirective({
  name: "map",
  marker: "data-map",
  className: "chart-figure",
  what: "places",
  beside: [BASEMAP_LANG],
  build: buildMapModel,
});
// A map is framed as a chart is: Enarratio's figure in Capsomer's chart frame, with a phone drawing waiting.
const rehypeMap = rehypeModelMarker("data-map", renderChartHast);

const remarkDiagram = remarkModelDirective({
  name: "diagram",
  marker: "data-diagram",
  className: "diagram-figure",
  what: "mermaid source",
  lang: "mermaid",
  build: buildDiagramModel,
});

/**
 * @typedef {object} RenderPack
 * @property {string} name
 * @property {readonly string[]} directives every directive name the pack handles, so the unknown-directive guard allows them
 * @property {(context: { file: string, body: string, warn: (warning: { line: number | null, message: string }) => void }) => {
 *   remark: Array<[unknown, ...unknown[]]>,
 *   rehype: Array<[unknown, ...unknown[]]>,
 *   result?: () => Record<string, unknown>,
 * }} setup called once per render; `result` is merged into what render returns, and `warn` adds to its warnings
 */

/**
 * The editorial directives, in a fixed order so the output is the same bytes.
 *
 * @param {object} options
 * @param {string} options.assetPrefix the prefix of the site's diagram assets, for example "example-"
 * @param {(src: string, context: { file: string }) => string | Promise<string>} [options.chartData] reads the CSV a
 *   `:::chart{src="..."}` or `:::map{src="..."}` cites and the streets a `:::map{basemap="..."}` cites (a URL or a media path), at render
 *   time; without it a cited file is refused
 * @param {boolean} [options.strictCharts] refuse a chart with no title or too many series, where the default renders it with a warning
 * @param {Record<string, { width: number, height: number }>} [options.diagramSizes] the DIAGRAM_SIZES_FILE drawDiagrams writes
 *   beside the drawings, which sizes each diagram's images; a diagram it does not list is rendered unsized, with a warning
 * @returns {RenderPack}
 */
export function editorialPack({ assetPrefix, chartData, strictCharts = false, diagramSizes = {} }) {
  const remarkChart = remarkModelDirective({
    name: "chart",
    marker: "data-chart",
    className: "chart-figure",
    what: "data",
    build: (/** @type {Record<string, string>} */ attrs, /** @type {string} */ csv) =>
      buildChartModel(attrs, csv, { strict: strictCharts }),
  });
  const rehypeDiagram = rehypeModelMarker(
    "data-diagram",
    renderDiagramHast(assetPrefix, diagramSizes),
  );
  return {
    name: "editorial",
    directives: ["chart", "diagram", "map", "pullquote", "sidenote", "swatch"],
    setup({ file, warn }) {
      /** @type {any[]} */
      const charts = [];
      /** @type {any[]} */
      const diagrams = [];
      /** @type {any[]} */
      const maps = [];
      return {
        remark: [
          [remarkPullQuote, file],
          [remarkSidenote, file],
          [remarkSwatch, file],
          [remarkChartSource, file, chartData],
          [remarkChart, file, charts],
          [remarkMap, file, maps],
          [remarkDiagram, file, diagrams],
        ],
        rehype: [
          [rehypeChart, charts],
          [rehypeMap, maps],
          [rehypeDiagram, diagrams],
        ],
        result: () => {
          for (const drawn of [...charts, ...maps]) {
            const directive = drawn.type === "map" ? "map" : "chart";
            for (const message of drawn.issues)
              warn({
                line: null,
                message: `:::${directive} "${drawn.title || drawn.type}": ${message}`,
              });
          }
          for (const diagram of diagrams) {
            if (
              DIAGRAM_THEMES.every((theme) =>
                diagramSize(diagramSizes, diagramAssetPath(diagram.key, theme, assetPrefix)),
              )
            )
              continue;
            warn({
              line: null,
              message: `:::diagram "${diagram.title || diagram.key}" is not drawn yet, so its images are unsized until it is and the body is rendered again`,
            });
          }
          return {
            diagrams: diagrams.map((/** @type {any} */ d) => ({ key: d.key, source: d.source })),
          };
        },
      };
    },
  };
}
