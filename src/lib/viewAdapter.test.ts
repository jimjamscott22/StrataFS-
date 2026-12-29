import { describe, expect, it } from "vitest";
import type { ViewDir, ViewResponse } from "../types/fsApi";
import { describePlinth, getAncestorTrail, isFolderGroup } from "./fsParser";
import { computeSceneLayout } from "./spatialLayout";
import { nativeNodeId, parseNativeNodeId, viewToTree } from "./viewAdapter";

const dir = (id: number, name: string, size: number, extra: Partial<ViewDir> = {}): ViewDir => ({
  id, name, size, fileCount: 1, dirCount: 0, directSize: size, directFileCount: 1,
  directDirCount: 0, errors: 0, files: [], dirs: [], ...extra,
});

const view: ViewResponse = {
  scanId: "s1",
  partial: false,
  separator: "\\",
  path: "C:\\Users",
  ancestors: [{ id: 0, name: "C:\\", path: "C:\\", size: 2000, fileCount: 9, dirCount: 5 }],
  focus: dir(4, "Users", 1000, {
    fileCount: 8, dirCount: 4, directFileCount: 500, directDirCount: 4,
    files: [{ id: 9, name: "video.mp4", size: 300, mtime: 1 }],
    dirs: [dir(5, "me", 600)],
    folded: { folders: 3, size: 4, fileCount: 2, dirCount: 3 },
  }),
};

describe("viewToTree", () => {
  const tree = viewToTree(view);

  it("roots the scene at the focused folder but keeps the trail above it", () => {
    expect(tree.root.name).toBe("Users");
    expect(tree.root.depth).toBe(0);
    const child = tree.root.directories[0];
    expect(child.relativePath).toBe("C:\\Users\\me");
    expect(getAncestorTrail(child.id, tree.nodesById).map((d) => d.name)).toEqual(["C:\\", "Users", "me"]);
    expect(computeSceneLayout(tree, "log").directories.map((d) => d.node.name)).toEqual([
      "Users", "me", "3 smaller folders",
    ]);
  });

  it("reports true counts, not the number of items sent", () => {
    expect(tree.totalFiles).toBe(8);
    expect(computeSceneLayout(tree, "log").directories[0].overflowFileCount).toBe(499);
  });

  it("labels folders with their share of the focused folder", () => {
    const [me, rest] = tree.root.directories;
    expect(describePlinth(me)).toBe("600 B · 60%");
    expect(describePlinth(rest)).toBe("4 B · <1%");
  });

  it("marks merged folders so they cannot be opened or found by search", () => {
    const rest = tree.root.directories[1];
    expect(isFolderGroup(rest)).toBe(true);
    expect(parseNativeNodeId(rest.id, "s1")).toBeNull();
    expect(tree.allDirectories).not.toContain(rest);
  });

  it("only recognises ids from the same scan", () => {
    expect(parseNativeNodeId(nativeNodeId("s1", 7), "s1")).toBe(7);
    expect(parseNativeNodeId(nativeNodeId("s1", 7), "s2")).toBeNull();
    expect(parseNativeNodeId("dir::root", "s1")).toBeNull();
  });
});

describe("drive layout", () => {
  it("fans a full view out without plinths touching", () => {
    const full: ViewResponse = {
      ...view,
      focus: dir(4, "Users", 1000, {
        directFileCount: 48, directDirCount: 40,
        files: Array.from({ length: 48 }, (_, i) => ({ id: 100 + i, name: `f${i}`, size: 1, mtime: 0 })),
        dirs: Array.from({ length: 12 }, (_, i) =>
          dir(10 + i, `d${i}`, 50, {
            files: Array.from({ length: 6 }, (_, j) => ({ id: 1000 + i * 10 + j, name: "x", size: 1, mtime: 0 })),
          })
        ),
        folded: { folders: 28, size: 4, fileCount: 2, dirCount: 28 },
      }),
    };
    const { directories } = computeSceneLayout(viewToTree(full), "log");
    expect(directories).toHaveLength(14);
    for (const [i, a] of directories.entries()) {
      for (const b of directories.slice(i + 1)) {
        const apartX = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
        const apartZ = Math.abs(a.z - b.z) - (a.depth + b.depth) / 2;
        expect(Math.max(apartX, apartZ), `${a.node.name} / ${b.node.name}`).toBeGreaterThan(0.3);
      }
    }
  });
});
