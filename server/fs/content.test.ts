import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rename, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readContent } from "./content";
import { type Scan, ScanManager } from "./scanManager";

let base: string;
let root: string;
const at = (...parts: string[]) => path.join(root, ...parts);

async function scan(): Promise<Scan> {
  const { scan } = await new ScanManager({ log: () => {} }).start(root);
  await scan.done;
  return scan;
}
const read = (s: Scan, name: string) => readContent(s.index, s.index.name.indexOf(name));

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), "stratafs-content-")));
  root = path.join(base, "root");
  await mkdir(at("dir"), { recursive: true });
  await writeFile(path.join(base, "secret.txt"), "secret");
});
afterEach(() => rm(base, { recursive: true, force: true }));

it("reads the start of a text file without splitting a character", async () => {
  await writeFile(at("small.txt"), "héllo");
  await writeFile(at("big.txt"), "x" + "é".repeat(20_000));
  const s = await scan();
  expect(await read(s, "small.txt")).toEqual({ kind: "text", text: "héllo", truncated: false, size: 6 });
  const big = await read(s, "big.txt");
  expect(big).toMatchObject({ truncated: true, size: 40_001, text: "x" + "é".repeat(16_383) });
});

it("returns images with their type and refuses oversized ones", async () => {
  await writeFile(at("a.png"), Buffer.from([0x89, 0x50, 0, 1]));
  await writeFile(at("huge.png"), Buffer.alloc(11 * 1024 * 1024, 1));
  const s = await scan();
  expect(await read(s, "a.png")).toEqual({
    kind: "image", mimeType: "image/png", bytes: Buffer.from([0x89, 0x50, 0, 1]),
  });
  await expect(read(s, "huge.png")).rejects.toMatchObject({ code: "TOO_LARGE", status: 413 });
});

it("refuses what it cannot show", async () => {
  await writeFile(at("app.exe"), "x");
  await writeFile(at("video.ts"), Buffer.from([0x47, 0, 1]));
  await writeFile(at("gone.txt"), "x");
  const s = await scan();
  await expect(read(s, "app.exe")).rejects.toMatchObject({ code: "NO_PREVIEW" });
  await expect(read(s, "video.ts")).rejects.toMatchObject({ code: "NO_PREVIEW" });
  await rm(at("gone.txt"));
  await expect(read(s, "gone.txt")).rejects.toMatchObject({ code: "FILE_GONE" });
  await expect(read(s, "dir")).rejects.toMatchObject({ code: "NODE_NOT_FOUND" });
  await expect(readContent(s.index, 9999)).rejects.toMatchObject({ code: "NODE_NOT_FOUND" });
});

it("never follows a link out of the scanned folder", async () => {
  await writeFile(at("file.txt"), "ok");
  await writeFile(at("dir", "secret.txt"), "ok");
  await symlink(path.join(base, "secret.txt"), at("link.txt"));
  const s = await scan();
  await expect(read(s, "link.txt")).rejects.toMatchObject({ code: "NO_PREVIEW" });

  // the file itself is swapped for a link after the scan
  await rm(at("file.txt"));
  await symlink(path.join(base, "secret.txt"), at("file.txt"));
  await expect(read(s, "file.txt")).rejects.toMatchObject({ code: "NO_PREVIEW" });

  // a parent folder is swapped for a link
  await rename(at("dir"), at("old"));
  await symlink(base, at("dir"), "junction"); // plain link except on Windows
  await expect(read(s, "secret.txt")).rejects.toMatchObject({ code: "FILE_CHANGED" });
});

it.skipIf(process.platform === "win32")("does not hang on a named pipe", async () => {
  execFileSync("mkfifo", [at("pipe.txt")]);
  await expect(read(await scan(), "pipe.txt")).rejects.toMatchObject({ code: "NO_PREVIEW" });
});

it.skipIf(process.platform !== "linux")("leaves files alone whose contents are not on the disk", async () => {
  await writeFile(at("cloud.txt"), "");
  await truncate(at("cloud.txt"), 1_000_000);
  await expect(read(await scan(), "cloud.txt")).rejects.toMatchObject({ code: "NO_PREVIEW" });
});
