import { chmod, link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ViewDir } from "../../src/types/fsApi";
import { parseLinuxMounts } from "./roots";
import { largestFiles, resolvePaths, search } from "./queries";
import { ScanIndex } from "./scanIndex";
import { ScanManager, scanStatus } from "./scanManager";
import { buildView } from "./views";
import { isVirtualPath } from "./walker";

let root: string;
const manager = (options = {}) => new ScanManager({ log: () => {}, ...options });

async function put(rel: string, bytes = 5000): Promise<void> {
  const full = path.join(root, rel);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, "x".repeat(bytes));
}

async function scanAll(m = manager()) {
  const { scan } = await m.start(root);
  await scan.done;
  return scan;
}

/** Recomputes every directory total from its children. */
function expectConsistentTotals(index: ScanIndex): void {
  for (let id = 0; id < index.length; id++) {
    if (!index.isDir(id)) continue;
    const d = index.dir(id);
    let bytes = 0;
    let files = 0;
    let dirs = 0;
    for (let c = d.childStart; c < d.childStart + d.childCount; c++) {
      expect(index.parent[c]).toBe(id);
      bytes += index.weight(c);
      files += index.isDir(c) ? index.dir(c).totalFiles : 1;
      dirs += index.isDir(c) ? 1 + index.dir(c).totalDirs : 0;
    }
    expect([d.totalBytes, d.totalFiles, d.totalDirs]).toEqual([bytes, files, dirs]);
  }
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "stratafs-")));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("scanning", () => {
  it("rolls file sizes and counts up to every ancestor", async () => {
    await put("a/b/c/deep.txt", 9000);
    await put("a/one.txt");
    await put("top.txt");
    const scan = await scanAll();
    expect(scan.state).toBe("complete");
    expect(scanStatus(scan)).toMatchObject({ files: 3, directories: 3, errors: 0 });
    expect(scan.index.dir(0).totalBytes).toBeGreaterThanOrEqual(9000 + 5000 + 5000);
    expectConsistentTotals(scan.index);
  });

  it("lists symlinks without following them, even in a loop", async () => {
    await put("dir/file.txt");
    await symlink(root, path.join(root, "dir", "loop"));
    const scan = await scanAll();
    expect(scanStatus(scan)).toMatchObject({ state: "complete", files: 2, directories: 1 });
  });

  it("counts the space of hard-linked files once", async () => {
    await put("original.bin", 100_000);
    const alone = (await scanAll()).index.dir(0).totalBytes;
    await link(path.join(root, "original.bin"), path.join(root, "copy.bin"));
    const scan = await scanAll();
    expect(scanStatus(scan)).toMatchObject({ files: 2, bytes: alone });
  });

  it.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
    "counts an unreadable folder and carries on",
    async () => {
      await put("locked/secret.txt");
      await put("open/file.txt");
      await chmod(path.join(root, "locked"), 0);
      const scan = await scanAll();
      await chmod(path.join(root, "locked"), 0o700);
      expect(scanStatus(scan)).toMatchObject({ state: "complete", files: 1, errors: 1 });
    }
  );

  it("stops at the entry cap and says so", async () => {
    for (let i = 0; i < 10; i++) await put(`d${i}/file.txt`);
    const scan = await scanAll(manager({ maxEntries: 15 }));
    expect(scan.progress.truncated).toBe(true);
    expect(scan.index.length).toBeLessThanOrEqual(15);
    expectConsistentTotals(scan.index);
  });

  it("keeps a consistent partial index when cancelled", async () => {
    for (let i = 0; i < 60; i++) await put(`d${i}/sub/file.txt`, 10);
    const m = manager();
    const { scan } = await m.start(root);
    while (scan.index.length < 80) await new Promise((r) => setImmediate(r));
    m.cancel();
    const atCancel = scan.index.length;
    await scan.done;
    expect(scan.state).toBe("cancelled");
    expect(scan.index.length).toBe(atCancel);
    expect(atCancel).toBeLessThan(181);
    expectConsistentTotals(scan.index);
  });

  it("reuses a running scan of the same root and replaces any other", async () => {
    await put("sub/file.txt");
    const m = manager();
    const [first, again] = await Promise.all([m.start(root), m.start(root)]);
    expect(again.scan).toBe(first.scan);
    expect([first.created, again.created].sort()).toEqual([false, true]);
    const other = await m.start(path.join(root, "sub"));
    expect(first.scan.state).toBe("cancelled");
    expect(() => m.get(first.scan.id)).toThrowError(expect.objectContaining({ code: "SCAN_STALE" }));
    await other.scan.done;
  });

  it("rejects roots it cannot scan, keeping the current scan", async () => {
    await put("file.txt");
    const m = manager();
    const scan = await scanAll(m);
    const cases: Array<[unknown, string]> = [
      ["relative/path", "INVALID_PATH"],
      [42, "INVALID_PATH"],
      [path.join(root, "missing"), "ROOT_NOT_FOUND"],
      [path.join(root, "file.txt"), "NOT_DIRECTORY"],
    ];
    if (process.platform === "linux") cases.push(["/proc/self", "VIRTUAL_FS"]);
    for (const [input, code] of cases) {
      await expect(m.start(input)).rejects.toMatchObject({ code });
    }
    expect(m.current).toBe(scan);
  });
});

describe("buildView", () => {
  /** root with 14 folders of rising size, each holding 5 subfolders, plus 200 loose files */
  function wideIndex(): ScanIndex {
    const index = new ScanIndex(path.resolve("/drive"));
    const dir = (name: string) => ({ name, size: 0, mtime: 0, isDir: true });
    const file = (name: string, size: number) => ({ name, size, mtime: 0, isDir: false });
    const first = index.appendChildren(0, [
      ...Array.from({ length: 14 }, (_, i) => dir(`d${i}`)),
      ...Array.from({ length: 200 }, (_, i) => file(`f${i}`, i)),
    ]);
    for (let i = 0; i < 14; i++) {
      const sub = index.appendChildren(first + i, Array.from({ length: 5 }, (_, j) => dir(`s${j}`)));
      for (let j = 0; j < 5; j++) index.appendChildren(sub + j, [file("x", (i + 1) * 100 + j)]);
    }
    return index;
  }
  const scan = { scanId: "s", partial: false };

  const checkSums = (d: ViewDir): void => {
    if (!d.dirs.length) return;
    const sum = (key: "size" | "fileCount") =>
      d.dirs.reduce((total, c) => total + c[key], 0) + (d.folded?.[key] ?? 0);
    expect(d.directSize + sum("size")).toBe(d.size);
    expect(d.directFileCount + sum("fileCount")).toBe(d.fileCount);
    expect(d.dirs.length + (d.folded?.folders ?? 0)).toBe(d.directDirCount);
    d.dirs.forEach(checkSums);
  };

  it("shows the largest entries and accounts for everything it folds away", () => {
    const { focus } = buildView(wideIndex(), 0, scan);
    expect(focus.dirs.map((d) => d.name).slice(0, 2)).toEqual(["d13", "d12"]);
    expect(focus.dirs).toHaveLength(12);
    expect(focus.folded).toMatchObject({ folders: 2, fileCount: 10, dirCount: 12 });
    expect(focus.files).toHaveLength(48);
    expect(focus.files[0].name).toBe("f199");
    expect(focus.directFileCount).toBe(200);
    checkSums(focus);
  });

  it("gives the trail back to the scan root", () => {
    const index = wideIndex();
    const view = buildView(index, index.dir(1).childStart, scan);
    expect(view.ancestors.map((a) => a.name)).toEqual(["drive", "d0"]);
    expect(view.path).toBe(path.resolve("/drive/d0/s0"));
  });

  it("shows a requested file that is too small to be listed otherwise", () => {
    const index = wideIndex();
    const small = index.name.indexOf("f0");
    const names = (include?: number) =>
      buildView(index, 0, scan, include).focus.files.map((f) => f.name);
    expect(names()).not.toContain("f0");
    expect(names(small)).toContain("f0");
    expect(names(small)).toHaveLength(48);
    // not a file of this folder: ignored
    expect(names(index.name.indexOf("x"))).toEqual(names());
  });

  it("refuses files and unknown ids", () => {
    const index = wideIndex();
    for (const id of [-1, 15, 999_999]) {
      expect(() => buildView(index, id, scan)).toThrowError(
        expect.objectContaining({ code: "NODE_NOT_FOUND" })
      );
    }
  });
});

it("finds real disks in /proc/mounts", () => {
  const mounts = [
    "/dev/sda2 / ext4 rw 0 0",
    "proc /proc proc rw 0 0",
    "/dev/sda1 /boot/efi vfat rw 0 0",
    "/dev/loop3 /snap/core/1 squashfs ro 0 0",
    "/dev/sdb1 /media/me/My\\040Disk ext4 rw 0 0",
    "C:\\134 /mnt/c 9p rw 0 0",
  ].join("\n");
  expect(parseLinuxMounts(mounts)).toEqual(["/", "/media/me/My Disk", "/mnt/c"]);
});

it.skipIf(process.platform !== "linux")("treats removable drives under /run/media as real", () => {
  expect(["/run/media", "/run/media/me/USB", "/home"].filter(isVirtualPath)).toEqual([]);
  const system = ["/proc", "/sys/fs", "/dev", "/run", "/run/user/1000", "/run/mediator"];
  expect(system.filter(isVirtualPath)).toEqual(system);
});

describe("queries", () => {
  const signal = new AbortController().signal;
  const root = path.resolve("/drive");
  function photoIndex(): ScanIndex {
    const index = new ScanIndex(root);
    const file = (name: string, size: number) => ({ name, size, mtime: 0, isDir: false });
    const dir = (name: string) => ({ name, size: 0, mtime: 0, isDir: true });
    const first = index.appendChildren(0, [dir("Photos"), dir("work"), file("photo-list.txt", 5)]);
    index.appendChildren(first, [file("a.raw", 900), file("b.raw", 100)]);
    index.appendChildren(first + 1, [file("my PHOTO.png", 300), file("c.zip", 5000)]);
    return index;
  }

  it("searches names at any depth, largest first", async () => {
    const { hits, total } = await search(photoIndex(), " photo ", signal);
    expect(hits.map((h) => [h.name, h.kind, h.size])).toEqual([
      ["Photos", "directory", 1000],
      ["my PHOTO.png", "file", 300],
      ["photo-list.txt", "file", 5],
    ]);
    expect(hits[1].path).toBe(path.join(root, "work", "my PHOTO.png"));
    expect(total).toBe(3);
  });

  it("caps the hits but counts every match", async () => {
    const index = new ScanIndex(root);
    index.appendChildren(
      0,
      Array.from({ length: 60 }, (_, i) => ({ name: `n${i}`, size: i, mtime: 0, isDir: false }))
    );
    const { hits, total } = await search(index, "n", signal);
    expect([hits.length, hits[0].name, total]).toEqual([24, "n59", 60]);
  });

  it("rejects empty and oversized queries", async () => {
    for (const q of ["  ", undefined, "x".repeat(201)]) {
      await expect(search(photoIndex(), q, signal)).rejects.toMatchObject({ code: "INVALID_QUERY" });
    }
  });

  it("finds the largest files below a folder only", async () => {
    const index = photoIndex();
    const names = async (id: number) => (await largestFiles(index, id, signal)).map((h) => h.name);
    expect(await names(0)).toEqual(["c.zip", "a.raw", "my PHOTO.png", "b.raw", "photo-list.txt"]);
    expect(await names(index.name.indexOf("Photos"))).toEqual(["a.raw", "b.raw"]);
    await expect(names(index.name.indexOf("a.raw"))).rejects.toMatchObject({ code: "NODE_NOT_FOUND" });
  });

  it("resolves only paths that are in the scan", () => {
    const index = photoIndex();
    const paths = [
      root,
      path.join(root, "work", "c.zip"),
      path.join(root, "gone"),
      path.join(root, "work", "c.zip", "deeper"),
      path.resolve("/drive2/work"),
      path.resolve("/"),
      "drive/work",
    ];
    expect(resolvePaths(index, paths).map((h) => h.path)).toEqual(paths.slice(0, 2));
    expect(() => resolvePaths(index, "nope")).toThrowError(
      expect.objectContaining({ code: "INVALID_PATHS" })
    );
  });
});
