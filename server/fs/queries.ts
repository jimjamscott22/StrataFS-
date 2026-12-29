import path from "node:path";
import type { FsHit, SearchResponse } from "../../src/types/fsApi.ts";
import { FsApiError } from "./errors.ts";
import { Heaviest } from "./heaviest.ts";
import type { ScanIndex } from "./scanIndex.ts";

const SEARCH_HITS = 24;
const LARGEST_FILES = 50;
const MAX_QUERY_LENGTH = 200;
const MAX_RESOLVED_PATHS = 200;
// Long passes let other requests in this often; a chunk takes a few milliseconds
const YIELD_EVERY = 50_000;

const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

function toHit(index: ScanIndex, id: number): FsHit {
  return {
    id,
    parentId: id === 0 ? null : index.parent[id],
    kind: index.isDir(id) ? "directory" : "file",
    name: index.name[id],
    path: index.path(id),
    size: index.weight(id),
  };
}

/** Sizes can grow between two chunks of a pass while a scan runs, hence the final sort. */
function toHits(index: ScanIndex, ids: number[]): FsHit[] {
  return ids.map((id) => toHit(index, id)).sort((a, b) => b.size - a.size);
}

/** Entries anywhere in the scan whose name contains the query, ignoring case. */
export async function search(
  index: ScanIndex,
  query: unknown,
  signal: AbortSignal
): Promise<SearchResponse> {
  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!needle || needle.length > MAX_QUERY_LENGTH) {
    throw new FsApiError(400, "INVALID_QUERY", "Enter part of a file or folder name.");
  }
  const top = new Heaviest(index, SEARCH_HITS);
  let total = 0;
  const end = index.length;
  for (let id = 1; id < end; id++) {
    if (id % YIELD_EVERY === 0) {
      await breathe();
      if (signal.aborted) break;
    }
    if (index.name[id].toLowerCase().includes(needle)) {
      total++;
      top.offer(id);
    }
  }
  return { hits: toHits(index, top.ids), total };
}

/** The largest files at any depth below a folder. */
export async function largestFiles(
  index: ScanIndex,
  dirId: number,
  signal: AbortSignal
): Promise<FsHit[]> {
  if (!index.isDir(dirId)) {
    throw new FsApiError(404, "NODE_NOT_FOUND", "That folder is not part of this scan.");
  }
  const top = new Heaviest(index, LARGEST_FILES);
  const pending = [dirId];
  let sinceYield = 0;
  while (pending.length > 0) {
    const { childStart, childCount } = index.dir(pending.pop()!);
    for (let id = childStart; id < childStart + childCount; id++) {
      if (index.isDir(id)) pending.push(id);
      else top.offer(id);
      if (++sinceYield === YIELD_EVERY) {
        sinceYield = 0;
        await breathe();
        if (signal.aborted) return [];
      }
    }
  }
  return toHits(index, top.ids);
}

/** Looks paths up in the index, never on disk. Paths it does not hold are left out. */
export function resolvePaths(index: ScanIndex, paths: unknown): FsHit[] {
  if (
    !Array.isArray(paths) ||
    paths.length > MAX_RESOLVED_PATHS ||
    !paths.every((p): p is string => typeof p === "string")
  ) {
    throw new FsApiError(400, "INVALID_PATHS", "Expected a list of up to 200 paths.");
  }
  const hits: FsHit[] = [];
  for (const target of paths) {
    const relative = path.relative(index.rootPath, target);
    if (!path.isAbsolute(target) || path.isAbsolute(relative)) continue;
    let id = 0;
    for (const part of relative.split(path.sep).filter(Boolean)) {
      id = index.isDir(id) ? childNamed(index, id, part) : -1;
      if (id === -1) break;
    }
    if (id !== -1) hits.push(toHit(index, id));
  }
  return hits;
}

function childNamed(index: ScanIndex, dirId: number, name: string): number {
  const { childStart, childCount } = index.dir(dirId);
  for (let id = childStart; id < childStart + childCount; id++) {
    if (index.name[id] === name) return id;
  }
  return -1;
}
