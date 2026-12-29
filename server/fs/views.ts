import path from "node:path";
import type { ViewDir, ViewResponse } from "../../src/types/fsApi.ts";
import { FsApiError } from "./errors.ts";
import type { ScanIndex } from "./scanIndex.ts";

// What one 3D scene shows, by distance from the focused folder. Every folder costs
// several meshes and a texture in the browser, so this stays small at any drive size.
// The client's fan layout has 13 places: these 12 folders plus one for the rest.
const FOLDERS_PER_LEVEL = [12, 0];
const FILES_PER_LEVEL = [48, 6];

/** Ids of the k heaviest entries, heaviest first; one pass, for folders with many children. */
class Heaviest {
  readonly ids: number[] = [];
  private readonly index: ScanIndex;
  private readonly limit: number;

  constructor(index: ScanIndex, limit: number) {
    this.index = index;
    this.limit = limit;
  }

  offer(id: number): void {
    const { ids, index, limit } = this;
    const weight = index.weight(id);
    if (ids.length >= limit) {
      if (limit === 0 || index.weight(ids[limit - 1]) >= weight) return;
      ids.pop();
    }
    let at = ids.length;
    while (at > 0 && index.weight(ids[at - 1]) < weight) at--;
    ids.splice(at, 0, id);
  }
}

function viewDir(index: ScanIndex, id: number, level: number): ViewDir {
  const info = index.dir(id);
  const topDirs = new Heaviest(index, FOLDERS_PER_LEVEL[level]);
  const topFiles = new Heaviest(index, FILES_PER_LEVEL[level]);
  for (let child = info.childStart; child < info.childStart + info.childCount; child++) {
    (index.isDir(child) ? topDirs : topFiles).offer(child);
  }

  const dirs = topDirs.ids.map((child) => viewDir(index, child, level + 1));
  const view: ViewDir = {
    id,
    name: index.name[id],
    size: info.totalBytes,
    fileCount: info.totalFiles,
    dirCount: info.totalDirs,
    directSize: info.directBytes,
    directFileCount: info.directFiles,
    directDirCount: info.directDirs,
    errors: info.errors,
    files: topFiles.ids.map((child) => ({
      id: child,
      name: index.name[child],
      size: index.size[child],
      mtime: index.mtime[child],
    })),
    dirs,
  };

  // The last level lists no folders at all, so there is nothing to fold there.
  const folders = info.directDirs - dirs.length;
  if (dirs.length > 0 && folders > 0) {
    view.folded = {
      folders,
      size: info.totalBytes - info.directBytes - dirs.reduce((sum, d) => sum + d.size, 0),
      fileCount: info.totalFiles - info.directFiles - dirs.reduce((sum, d) => sum + d.fileCount, 0),
      dirCount: info.totalDirs - dirs.length - dirs.reduce((sum, d) => sum + d.dirCount, 0),
    };
  }
  return view;
}

export function buildView(
  index: ScanIndex,
  nodeId: number,
  scan: { scanId: string; partial: boolean }
): ViewResponse {
  if (!index.isDir(nodeId)) {
    throw new FsApiError(404, "NODE_NOT_FOUND", "That folder is not part of this scan.");
  }
  const ancestors: ViewResponse["ancestors"] = [];
  for (let id = index.parent[nodeId]; id !== -1; id = index.parent[id]) {
    const info = index.dir(id);
    ancestors.unshift({
      id,
      name: index.name[id],
      path: index.path(id),
      size: info.totalBytes,
      fileCount: info.totalFiles,
      dirCount: info.totalDirs,
    });
  }
  return {
    ...scan,
    separator: path.sep,
    path: index.path(nodeId),
    ancestors,
    focus: viewDir(index, nodeId, 0),
  };
}
