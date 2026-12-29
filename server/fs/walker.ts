import type { Stats } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { errnoCode } from "./errors.ts";
import type { NewEntry, ScanIndex } from "./scanIndex.ts";

// Node runs filesystem calls on 4 threads. Each lane has one call in flight, so one
// thread always stays free to serve the page, even if a network mount hangs.
const LANES = 3;
const MAX_REPORTED_MOUNTS = 50;

const VIRTUAL_DIRS: Partial<Record<NodeJS.Platform, string[]>> = {
  linux: ["/proc", "/sys", "/dev", "/run"],
};
// macOS shows the data volume both here and, through firmlinks, at "/".
const MAC_VOLUMES = "/System/Volumes";

// Some distributions mount removable drives here, inside the otherwise virtual /run.
const LINUX_MEDIA = "/run/media";

function isWithin(target: string, dir: string): boolean {
  return target === dir || target.startsWith(`${dir}/`);
}

export function isVirtualPath(target: string): boolean {
  if (process.platform === "linux" && isWithin(target, LINUX_MEDIA)) return false;
  return (VIRTUAL_DIRS[process.platform] ?? []).some((dir) => isWithin(target, dir));
}

export interface WalkProgress {
  truncated: boolean;
  skippedMounts: string[];
  errorsByCode: Record<string, number>;
}

export interface WalkOptions {
  index: ScanIndex;
  signal: AbortSignal;
  progress: WalkProgress;
  crossDevice: boolean;
  maxEntries: number;
}

/** Space actually used on disk: sparse and cloud-only files count for what they occupy. */
function allocatedBytes(stats: Stats): number {
  return typeof stats.blocks === "number" ? stats.blocks * 512 : stats.size;
}

async function allowedDevices(root: string): Promise<Set<number>> {
  const devices = new Set([(await lstat(root)).dev]);
  if (process.platform === "darwin" && root === "/") {
    // "/" is a read-only system volume; user files are on the paired data volume.
    try {
      devices.add((await lstat(`${MAC_VOLUMES}/Data`)).dev);
    } catch {
      // macOS before the split has a single volume
    }
  }
  return devices;
}

/** Fills the index until the tree is exhausted, the cap is reached or the signal aborts. */
export async function walk(options: WalkOptions): Promise<void> {
  const { index, signal, progress, crossDevice, maxEntries } = options;
  const devices = await allowedDevices(index.rootPath);
  const seen = new Set<string>();
  const pending: number[] = [0];

  const recordError = (err: unknown): void => {
    const code = errnoCode(err);
    progress.errorsByCode[code] = (progress.errorsByCode[code] ?? 0) + 1;
  };

  /** True the first time an inode is met. Bigint, as Windows file ids exceed 2^53. */
  const firstVisit = async (target: string): Promise<boolean> => {
    const { dev, ino } = await lstat(target, { bigint: true });
    const key = `${dev}:${ino}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  const visit = async (dirId: number): Promise<void> => {
    const dirPath = index.path(dirId);
    const prefix = dirPath.endsWith(path.sep) ? dirPath : dirPath + path.sep;
    const entries: NewEntry[] = [];
    const descend: boolean[] = [];
    let errors = 0;

    let names: string[];
    try {
      names = await readdir(dirPath);
    } catch (err) {
      recordError(err);
      if (!signal.aborted) index.appendChildren(dirId, [], 1);
      return;
    }

    for (const name of names) {
      if (signal.aborted) return;
      const full = prefix + name;
      try {
        // lstat, so symlinks and Windows junctions are listed but never followed
        const stats = await lstat(full);
        const isDir = stats.isDirectory();
        let size = isDir ? 0 : allocatedBytes(stats);
        let enter = isDir;
        if (isDir) {
          // /run is entered only to reach the drives in it; its other folders stay skipped
          const leadsToMedia = crossDevice && full === "/run";
          if ((isVirtualPath(full) && !leadsToMedia) || full === MAC_VOLUMES) {
            enter = false;
          } else if (!crossDevice && !devices.has(stats.dev)) {
            enter = false;
            if (progress.skippedMounts.length < MAX_REPORTED_MOUNTS) {
              progress.skippedMounts.push(full);
            }
          } else {
            enter = await firstVisit(full);
          }
        } else if (stats.nlink > 1 && !(await firstVisit(full))) {
          size = 0; // hard link to space that is already counted
        }
        entries.push({ name, size, mtime: stats.mtimeMs, isDir });
        descend.push(enter);
      } catch (err) {
        errors++;
        recordError(err);
      }
    }

    if (signal.aborted || progress.truncated) return;
    if (index.length + entries.length > maxEntries) {
      progress.truncated = true;
      return;
    }
    const first = index.appendChildren(dirId, entries, errors);
    for (let i = entries.length - 1; i >= 0; i--) {
      if (descend[i]) pending.push(first + i);
    }
  };

  await firstVisit(index.rootPath);
  await new Promise<void>((resolve, reject) => {
    let active = 0;
    const pump = (): void => {
      const stopped = signal.aborted || progress.truncated;
      while (!stopped && active < LANES && pending.length > 0) {
        active++;
        visit(pending.pop()!).then(() => {
          active--;
          pump();
        }, reject);
      }
      if (active === 0) resolve();
    };
    pump();
  });
}
