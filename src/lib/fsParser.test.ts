import { describe, expect, test } from "vitest";
import {
  buildFileTree,
  classifyFile,
  formatBytes,
  formatDate,
  getAncestorTrail,
  readLocalFilePreview,
  type RawFileEntry,
} from "./fsParser";
import type { FileNode } from "../types/fs";

const entry = (relativePath: string, size = 1): RawFileEntry => ({
  relativePath,
  file: new File([new Uint8Array(size)], relativePath.split("/").pop()!),
});

const build = (paths: Array<[string, number]>, ignoreBuildDirs = true) =>
  buildFileTree(paths.map(([p, s]) => entry(p, s)), { ignoreBuildDirs });

describe("classifyFile", () => {
  test.each([
    ["main.TS", "ts", "code"],
    ["Dockerfile", "dockerfile", "code"],
    ["photo.jpeg", "jpeg", "media"],
    ["README", "txt", "docs"],
    ["package.json", "json", "data"],
    [".env", "cfg", "data"],
    ["app.exe", "exe", "other"],
    ["noext", "bin", "other"],
  ])("%s is .%s / %s", (name, extension, category) => {
    expect(classifyFile(name)).toEqual({ extension, category });
  });
});

describe("formatBytes", () => {
  test.each([
    [0, "0 B"],
    [-5, "0 B"],
    [Number.NaN, "0 B"],
    [512, "512 B"],
    [1536, "1.5 KB"],
    [204_800, "200 KB"],
    [5 * 1024 ** 2, "5.0 MB"],
  ])("%d bytes reads %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

test("formatDate reports a missing timestamp as Unknown", () => {
  expect(formatDate(0)).toBe("Unknown");
});

describe("buildFileTree", () => {
  test("returns null when there is nothing to show", () => {
    expect(build([])).toBeNull();
    expect(build([["app/.DS_Store", 1]])).toBeNull();
  });

  test("names the root after the shared folder and totals sizes recursively", () => {
    const tree = build([
      ["app/a.txt", 10],
      ["app/src/b.ts", 20],
      ["app/src/lib/c.ts", 30],
    ])!;
    expect(tree.root.name).toBe("app");
    expect(tree.root.directSize).toBe(10);
    expect(tree.totalSize).toBe(60);
    expect(tree.totalFiles).toBe(3);
    expect(tree.totalDirectories).toBe(3);
    expect(tree.maxFileSize).toBe(30);
  });

  test("uses a generic root for loose files", () => {
    const tree = build([["a.txt", 1], ["b.txt", 1]])!;
    expect(tree.root.name).toBe("Selected Folder");
    expect(tree.totalFiles).toBe(2);
  });

  test("normalises Windows separators and leading slashes", () => {
    const tree = build([["/app\\src\\b.ts", 1]])!;
    expect(tree.allFiles[0].relativePath).toBe("app/src/b.ts");
  });

  test("orders directories by name and files by size, then name", () => {
    const tree = build([
      ["app/zeta/x", 1],
      ["app/alpha/x", 1],
      ["app/small", 1],
      ["app/b-big", 9],
      ["app/a-big", 9],
    ])!;
    expect(tree.root.directories.map((d) => d.name)).toEqual(["alpha", "zeta"]);
    expect(tree.root.files.map((f) => f.name)).toEqual(["a-big", "b-big", "small"]);
  });

  test("skips build folders only when asked", () => {
    const paths: Array<[string, number]> = [["app/a.ts", 1], ["app/node_modules/x.js", 1]];
    expect(build(paths, true)!.totalFiles).toBe(1);
    expect(build(paths, true)!.ignoredCount).toBe(1);
    expect(build(paths, false)!.totalFiles).toBe(2);
  });

  test("getAncestorTrail lists directories from root to the node's folder", () => {
    const tree = build([["app/src/lib/c.ts", 1]])!;
    const trail = getAncestorTrail(tree.allFiles[0].id, tree.nodesById);
    expect(trail.map((d) => d.name)).toEqual(["app", "src", "lib"]);
    expect(getAncestorTrail(null, tree.nodesById)).toEqual([]);
  });
});

describe("readLocalFilePreview", () => {
  const node = (content: string, extension: string): FileNode => ({
    id: "f",
    kind: "file",
    name: `f.${extension}`,
    relativePath: `f.${extension}`,
    parentId: "d",
    depth: 1,
    size: content.length,
    lastModified: 0,
    extension,
    category: "other",
    file: new File([content], `f.${extension}`),
  });

  test("returns text for source files", async () => {
    expect(await readLocalFilePreview(node("hi", "ts"))).toEqual({
      kind: "text",
      textContent: "hi",
      truncated: false,
    });
  });

  test("truncates text at 32 KB", async () => {
    const preview = await readLocalFilePreview(node("x".repeat(40_000), "txt"));
    expect(preview.textContent).toHaveLength(32_768);
    expect(preview.truncated).toBe(true);
  });

  test("reports unknown formats as binary", async () => {
    expect((await readLocalFilePreview(node("x", "exe"))).kind).toBe("binary");
  });
});

describe("regressions", () => {
  test("opening a folder that has a build-folder name still shows its contents", () => {
    const tree = build([["venv/a.py", 1], ["venv/__pycache__/a.pyc", 1]]);
    expect(tree?.root.name).toBe("venv");
    expect(tree?.totalFiles).toBe(1);
  });

  test("an ignored folder dropped alongside others is still skipped", () => {
    expect(build([["node_modules/x.js", 1], ["app/a.ts", 1]])!.totalFiles).toBe(1);
  });

  test("sizes just under a unit boundary roll over to the next unit", () => {
    expect(formatBytes(1024 ** 2 - 1)).toBe("1.0 MB");
  });
});

describe("dotfile previews", () => {
  const previewOf = (path: string) =>
    readLocalFilePreview(build([[path, 3]])!.allFiles[0]);

  test(".gitignore is shown as text", async () => {
    expect((await previewOf("app/.gitignore")).kind).toBe("text");
  });

  test(".env is not previewed, so its secrets stay out of blueprint requests", async () => {
    expect((await previewOf("app/.env")).kind).toBe("binary");
  });
});

test("files with a .gitignore extension are shown as text", async () => {
  const tree = build([["app/Node.gitignore", 3]])!;
  expect((await readLocalFilePreview(tree.allFiles[0])).kind).toBe("text");
});
