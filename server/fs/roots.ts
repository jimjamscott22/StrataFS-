import { readdir, readFile, statfs } from "node:fs/promises";
import os from "node:os";
import type { ScanRoot } from "../../src/types/fsApi.ts";

const PROBE_TIMEOUT_MS = 1000;

/** Mount points of real disks, from the contents of /proc/mounts. */
export function parseLinuxMounts(mounts: string): string[] {
  const unescape = (s: string) =>
    s.replace(/\\([0-7]{3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)));
  const points = new Set<string>(["/"]);
  for (const line of mounts.split("\n")) {
    const [device = "", point = "", type = ""] = line.split(" ").map(unescape);
    // "C:\" style devices are Windows drives seen from WSL
    if (!device.startsWith("/dev/") && !/^[A-Za-z]:/.test(device)) continue;
    // squashfs is read-only packages; single files can also be mounted from a disk (/etc/hosts)
    if (type === "squashfs" || /^\/(boot|etc|snap|proc|sys|dev|run\/(?!media))/.test(point)) continue;
    points.add(point);
  }
  return [...points];
}

async function drivePaths(): Promise<string[]> {
  if (process.platform === "win32") {
    return Array.from({ length: 24 }, (_, i) => `${String.fromCharCode(67 + i)}:\\`);
  }
  if (process.platform === "darwin") {
    const volumes = await readdir("/Volumes").catch(() => []);
    return ["/", ...volumes.map((name) => `/Volumes/${name}`)];
  }
  return parseLinuxMounts(await readFile("/proc/mounts", "utf8").catch(() => ""));
}

/** Capacity of the drive at a path, or null if it is absent or does not answer in time. */
async function probe(target: string): Promise<{ totalBytes: number; freeBytes: number } | null> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PROBE_TIMEOUT_MS);
  });
  const stats = statfs(target).then(
    (s) => ({ totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize }),
    () => null
  );
  return Promise.race([stats, timeout]).finally(() => clearTimeout(timer));
}

export async function listRoots(): Promise<ScanRoot[]> {
  const drives = await Promise.all(
    (await drivePaths()).map(async (target): Promise<ScanRoot | null> => {
      const capacity = await probe(target);
      return capacity && { path: target, label: target, ...capacity };
    })
  );
  return [
    { path: os.homedir(), label: "Home folder" },
    ...drives.filter((root): root is ScanRoot => root !== null),
  ];
}
