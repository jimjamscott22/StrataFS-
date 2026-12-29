// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { buildFileTree } from "./fsParser";
import {
  buildLocalArchitecturalBlueprintSvg,
  normalizeAndIndexSvg,
  sanitizeSvgMarkup,
} from "./svgLayers";

const svgOf = (inner: string, attrs = ""): SVGSVGElement => {
  const host = document.createElement("div");
  host.innerHTML = `<svg ${attrs}>${inner}</svg>`;
  return host.querySelector("svg")!;
};

test("sanitizeSvgMarkup strips scripts and event handlers but keeps layers", () => {
  const clean = sanitizeSvgMarkup(
    `<svg><g data-layer-label="A" onload="x()"><script>x()</script><rect/></g></svg>`
  );
  expect(clean).not.toMatch(/script|onload/);
  expect(clean).toContain('data-layer-label="A"');
  expect(clean).toContain("<rect");
});

describe("normalizeAndIndexSvg", () => {
  test("describes each top-level group", () => {
    const { layers } = normalizeAndIndexSvg(
      svgOf(`<g id="layer-grid" opacity="0.5" display="none"><rect fill="#abc" stroke="#112233"/></g>`)
    );
    expect(layers).toEqual([
      {
        id: "layer-grid",
        domId: "layer-grid",
        label: "Layer Grid",
        visible: false,
        opacity: 0.5,
        fillColor: "#aabbcc",
        strokeColor: "#112233",
        elementCount: 1,
      },
    ]);
  });

  test("wraps flat artwork in one layer, leaving defs outside", () => {
    const svg = svgOf(`<defs></defs><rect/><circle/>`);
    const { layers } = normalizeAndIndexSvg(svg);
    expect(layers.map((l) => l.label)).toEqual(["Primary Artwork"]);
    expect(layers[0].elementCount).toBe(2);
    expect(svg.querySelector("g defs")).toBeNull();
  });

  test("derives a viewBox from width and height", () => {
    const svg = svgOf(`<g></g>`, `width="300" height="200"`);
    normalizeAndIndexSvg(svg);
    expect(svg.getAttribute("viewBox")).toBe("0 0 300 200");
  });

  test("indexes text with its layer", () => {
    const { texts } = normalizeAndIndexSvg(svgOf(`<g id="notes"><text fill="#000"> Hello </text></g>`));
    expect(texts).toEqual([
      { index: 0, id: "svg-text-1", layerLabel: "notes", content: "Hello", fill: "#000000" },
    ]);
  });
});

test("local blueprint has five layers and escapes file names", () => {
  const tree = buildFileTree(
    [{ relativePath: "app/<img onerror=x>&.txt", file: new File(["x"], "x") }],
    { ignoreBuildDirs: false }
  )!;
  for (const node of [tree.root, tree.allFiles[0]]) {
    const markup = buildLocalArchitecturalBlueprintSvg(node);
    const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    expect(doc.querySelectorAll("svg > g")).toHaveLength(5);
    expect(doc.querySelector("img")).toBeNull();
  }
});

test("gives every layer and text a unique id", () => {
  const { layers, texts } = normalizeAndIndexSvg(
    svgOf(`<g><text>a</text></g><g id="layer-1"><text id="svg-text-1">b</text></g>`)
  );
  expect(new Set(layers.map((l) => l.id)).size).toBe(2);
  expect(new Set(texts.map((t) => t.id)).size).toBe(2);
  expect(layers[1].id).toBe("layer-1"); // author's ids are preserved
});
