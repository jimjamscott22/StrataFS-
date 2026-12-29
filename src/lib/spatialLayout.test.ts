import { describe, expect, test } from "vitest";
import { buildFileTree } from "./fsParser";
import { computeMonolithHeight, computeSceneLayout } from "./spatialLayout";

const treeOf = (paths: string[]) =>
  buildFileTree(
    paths.map((relativePath) => ({ relativePath, file: new File(["x"], "x") })),
    { ignoreBuildDirs: false }
  )!;

describe("computeMonolithHeight", () => {
  test.each(["log", "linear"] as const)("%s: stays between 0.34 and 5.2", (mode) => {
    expect(computeMonolithHeight(0, 1000, mode)).toBe(0.34);
    expect(computeMonolithHeight(10 ** 9, 10 ** 9, mode)).toBeCloseTo(5.2);
  });

  test("linear is proportional to size", () => {
    // halfway between 0.34 and 5.2
    expect(computeMonolithHeight(500, 1000, "linear")).toBeCloseTo(2.77);
  });
});

describe("computeSceneLayout", () => {
  test("places one plinth per directory, joined to its parent by a bridge", () => {
    const layout = computeSceneLayout(treeOf(["app/a/x", "app/b/y", "app/z"]), "log");
    expect(layout.directories).toHaveLength(3);
    expect(layout.bridges).toHaveLength(2);
    expect(layout.files).toHaveLength(3);
  });

  test("sibling plinths do not overlap", () => {
    const layout = computeSceneLayout(treeOf(["app/a/x", "app/b/y"]), "log");
    const [, a, b] = layout.directories;
    expect(a.x + a.width / 2).toBeLessThan(b.x - b.width / 2);
  });

  test("renders at most 96 files per plinth and counts the overflow", () => {
    const paths = Array.from({ length: 100 }, (_, i) => `app/f${i}`);
    const layout = computeSceneLayout(treeOf(paths), "log");
    expect(layout.files).toHaveLength(96);
    expect(layout.directories[0].overflowFileCount).toBe(4);
  });
});
