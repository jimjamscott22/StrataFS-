import { constants } from "node:fs";
import { type FileHandle, lstat, open, realpath } from "node:fs/promises";
import {
  IMAGE_PREVIEW_BYTES,
  previewKind,
  TEXT_PREVIEW_BYTES,
} from "../../src/lib/previewKind.ts";
import type { TextPreview } from "../../src/types/fsApi.ts";
import { errnoCode, FsApiError } from "./errors.ts";
import type { ScanIndex } from "./scanIndex.ts";

export type FileContent =
  | ({ kind: "text" } & TextPreview)
  | { kind: "image"; mimeType: string; bytes: Buffer };

// Not available on Windows, where the identity check below has to do on its own
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
// Tiny files can be stored without any blocks of their own, so "no blocks" says nothing there
const CLOUD_CHECK_MIN_BYTES = 65_536n;

const noPreview = (message: string) => new FsApiError(415, "NO_PREVIEW", message);
const changed = () =>
  new FsApiError(409, "FILE_CHANGED", "This file was moved or replaced since the scan.");

/**
 * Reads the start of a scanned file. The path comes from the index, never from the client,
 * and may have been swapped for a link or a device since the scan, so what gets opened is
 * verified first: no links anywhere in the path, a regular file, and the same one after opening.
 */
export async function readContent(index: ScanIndex, fileId: number): Promise<FileContent> {
  if (fileId < 0 || fileId >= index.length || index.isDir(fileId)) {
    throw new FsApiError(404, "NODE_NOT_FOUND", "That file is not part of this scan.");
  }
  const preview = previewKind(index.name[fileId]);
  if (!preview) throw noPreview("This type of file has no preview.");
  const target = index.path(fileId);

  let handle: FileHandle | undefined;
  try {
    const before = await lstat(target, { bigint: true });
    if (before.isSymbolicLink()) throw noPreview("This is a link to another file.");
    if (!before.isFile()) throw noPreview("This is not a regular file.");
    if ((await realpath(target)) !== target) throw changed();
    if (before.blocks === 0n && before.size > CLOUD_CHECK_MIN_BYTES) {
      throw noPreview("This file is not stored on this disk. Opening it could start a download.");
    }
    if (preview.kind === "image" && before.size > BigInt(IMAGE_PREVIEW_BYTES)) {
      throw new FsApiError(413, "TOO_LARGE", "This image is too large to preview (limit 10 MB).");
    }

    handle = await open(target, OPEN_FLAGS);
    const after = await handle.stat({ bigint: true });
    if (after.dev !== before.dev || after.ino !== before.ino) throw changed();

    if (preview.kind === "image") {
      return { kind: "image", mimeType: preview.mimeType, bytes: await readStart(handle, IMAGE_PREVIEW_BYTES) };
    }
    const bytes = await readStart(handle, TEXT_PREVIEW_BYTES);
    // e.g. ".ts" is also a video format
    if (bytes.includes(0)) throw noPreview("This file does not contain plain text.");
    const size = Number(after.size);
    const truncated = size > bytes.length;
    // In stream mode a character cut in half at the end is dropped instead of garbled
    const text = new TextDecoder().decode(bytes, { stream: truncated });
    return { kind: "text", text, truncated, size };
  } catch (err) {
    if (err instanceof FsApiError) throw err;
    const code = errnoCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new FsApiError(404, "FILE_GONE", "This file no longer exists.");
    }
    if (code === "EACCES" || code === "EPERM") {
      throw new FsApiError(403, "FILE_UNREADABLE", "You do not have permission to read this file.");
    }
    if (code === "ELOOP") throw changed();
    throw err;
  } finally {
    await handle?.close();
  }
}

/** Up to `limit` bytes; a single read may return fewer than are available. */
async function readStart(handle: FileHandle, limit: number): Promise<Buffer> {
  const buffer = Buffer.alloc(Math.min(limit, Number((await handle.stat()).size)));
  let filled = 0;
  while (filled < buffer.length) {
    const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return buffer.subarray(0, filled);
}
