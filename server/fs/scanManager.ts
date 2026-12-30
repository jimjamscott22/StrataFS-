import { randomUUID } from "node:crypto";
import { opendir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ScanState, ScanStatus } from "../../src/types/fsApi.ts";
import { errnoCode, FsApiError } from "./errors.ts";
import { ScanIndex } from "./scanIndex.ts";
import { isVirtualPath, walk, type WalkProgress } from "./walker.ts";

const DEFAULT_MAX_ENTRIES = 5_000_000;

export interface Scan {
  id: string;
  index: ScanIndex;
  state: ScanState;
  progress: WalkProgress;
  crossDevice: boolean;
  startedAt: number;
  finishedAt: number | null;
  abort: AbortController;
  /** Settles when the walk has stopped, whatever the outcome. */
  done: Promise<void>;
}

/** Turns user input into the real path of a readable directory, or throws FsApiError. */
export async function resolveScanRoot(input: unknown): Promise<string> {
  const invalid = (message: string) => new FsApiError(400, "INVALID_PATH", message);
  if (typeof input !== "string" || !input.trim() || input.length > 4096 || input.includes("\0")) {
    throw invalid("Enter the full path of a folder or drive.");
  }
  let target = input.trim();
  if (target === "~" || /^~[\\/]/.test(target)) target = path.join(os.homedir(), target.slice(1));
  if (process.platform === "win32") {
    if (/^[\\/]{2}/.test(target)) throw invalid("Network paths are not supported yet.");
    if (/^[A-Za-z]:$/.test(target)) target += "\\";
  }
  if (!path.isAbsolute(target)) {
    throw invalid("Enter a full path, starting from the drive or the root folder.");
  }

  try {
    const resolved = await realpath(target);
    if (isVirtualPath(resolved)) {
      throw new FsApiError(400, "VIRTUAL_FS", "That is a system folder with no real files on disk.");
    }
    if (!(await stat(resolved)).isDirectory()) {
      throw new FsApiError(400, "NOT_DIRECTORY", "That path is a file, not a folder.");
    }
    await (await opendir(resolved)).close();
    return resolved;
  } catch (err) {
    if (err instanceof FsApiError) throw err;
    const code = errnoCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new FsApiError(404, "ROOT_NOT_FOUND", "That folder does not exist.");
    }
    if (code === "EACCES" || code === "EPERM") {
      throw new FsApiError(403, "ROOT_UNREADABLE", "You do not have permission to read that folder.");
    }
    throw err;
  }
}

/** Owns the single retained scan. Starting a different one cancels and replaces it. */
export class ScanManager {
  current: Scan | null = null;
  private readonly maxEntries: number;
  private readonly log: (line: string) => void;

  constructor(options: { maxEntries?: number; log?: (line: string) => void } = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.log = options.log ?? console.log;
  }

  async start(input: unknown, crossDevice = false): Promise<{ scan: Scan; created: boolean }> {
    const root = await resolveScanRoot(input);
    // No await from here on, so concurrent requests cannot both create a scan.
    const running = this.current;
    if (
      running?.state === "running" &&
      running.index.rootPath === root &&
      running.crossDevice === crossDevice
    ) {
      return { scan: running, created: false };
    }
    this.cancel();

    const scan: Scan = {
      id: randomUUID(),
      index: new ScanIndex(root),
      state: "running",
      progress: { truncated: false, skippedMounts: [], errorsByCode: {} },
      crossDevice,
      startedAt: Date.now(),
      finishedAt: null,
      abort: new AbortController(),
      done: Promise.resolve(),
    };
    this.current = scan;
    this.logEvent("scan_start", scan);
    scan.done = walk({
      index: scan.index,
      signal: scan.abort.signal,
      progress: scan.progress,
      crossDevice,
      maxEntries: this.maxEntries,
    }).then(
      () => this.finish(scan, "complete"),
      (err) => this.finish(scan, "failed", errnoCode(err))
    );
    return { scan, created: true };
  }

  /** Stops a running scan. What was indexed so far stays viewable. */
  cancel(): void {
    const scan = this.current;
    if (scan?.state !== "running") return;
    scan.abort.abort();
    this.finish(scan, "cancelled");
  }

  get(scanId: string): Scan {
    if (!this.current || this.current.id !== scanId) {
      throw new FsApiError(409, "SCAN_STALE", "This scan is no longer loaded. Scan the drive again.");
    }
    return this.current;
  }

  private finish(scan: Scan, state: ScanState, errorCode?: string): void {
    if (scan.state !== "running") return;
    scan.state = state;
    scan.finishedAt = Date.now();
    this.logEvent("scan_end", scan, errorCode);
  }

  // Counts only: paths and file names are private and stay out of the logs.
  private logEvent(event: string, scan: Scan, errorCode?: string): void {
    this.log(
      JSON.stringify({
        event,
        scanId: scan.id,
        state: scan.state,
        durationMs: (scan.finishedAt ?? Date.now()) - scan.startedAt,
        entries: scan.index.length,
        errorsByCode: scan.progress.errorsByCode,
        skippedMounts: scan.progress.skippedMounts.length,
        truncated: scan.progress.truncated,
        errorCode,
      })
    );
  }
}

export function scanStatus(scan: Scan): ScanStatus {
  const totals = scan.index.dir(0);
  return {
    scanId: scan.id,
    state: scan.state,
    rootPath: scan.index.rootPath,
    truncated: scan.progress.truncated,
    entries: scan.index.length,
    files: totals.totalFiles,
    directories: totals.totalDirs,
    bytes: totals.totalBytes,
    errors: totals.errors,
    skippedMounts: scan.progress.skippedMounts,
    durationMs: (scan.finishedAt ?? Date.now()) - scan.startedAt,
  };
}
