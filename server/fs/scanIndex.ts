import path from "node:path";

export interface NewEntry {
  name: string;
  size: number;
  mtime: number;
  isDir: boolean;
}

/**
 * In-memory index of one scan. Columnar arrays rather than an object per entry, so
 * millions of entries fit in a few hundred MB.
 *
 * Invariants, all maintained by appendChildren():
 *  - a parent's id is lower than its children's ids
 *  - a directory's children occupy one contiguous id range
 *  - total = direct + sum of child totals, even while the scan is running
 */
export class ScanIndex {
  readonly rootPath: string;
  readonly name: string[] = [];
  readonly parent: number[] = [];
  readonly size: number[] = [];
  readonly mtime: number[] = [];
  /** Index into the directory columns below, or -1 for a file. */
  private readonly dirSlot: number[] = [];

  private readonly childStart: number[] = [];
  private readonly childCount: number[] = [];
  private readonly directBytes: number[] = [];
  private readonly directFiles: number[] = [];
  private readonly totalBytes: number[] = [];
  private readonly totalFiles: number[] = [];
  private readonly totalDirs: number[] = [];
  private readonly totalErrors: number[] = [];

  constructor(rootPath: string) {
    this.rootPath = rootPath;
    this.push(-1, { name: path.basename(rootPath) || rootPath, size: 0, mtime: 0, isDir: true });
  }

  get length(): number {
    return this.name.length;
  }

  private push(parent: number, entry: NewEntry): void {
    this.name.push(entry.name);
    this.parent.push(parent);
    this.size.push(entry.isDir ? 0 : entry.size);
    this.mtime.push(entry.mtime);
    if (!entry.isDir) {
      this.dirSlot.push(-1);
      return;
    }
    this.dirSlot.push(this.childStart.length);
    this.childStart.push(0);
    this.childCount.push(0);
    this.directBytes.push(0);
    this.directFiles.push(0);
    this.totalBytes.push(0);
    this.totalFiles.push(0);
    this.totalDirs.push(0);
    this.totalErrors.push(0);
  }

  /**
   * Adds everything found in one directory and rolls it up to all ancestors.
   * Synchronous on purpose: readers never see a half-added directory.
   * Call once per directory. Returns the id of the first child.
   */
  appendChildren(dirId: number, entries: NewEntry[], errors = 0): number {
    const first = this.length;
    let bytes = 0;
    let files = 0;
    for (const entry of entries) {
      this.push(dirId, entry);
      if (!entry.isDir) {
        bytes += entry.size;
        files++;
      }
    }
    const slot = this.dirSlot[dirId];
    this.childStart[slot] = first;
    this.childCount[slot] = entries.length;
    this.directBytes[slot] = bytes;
    this.directFiles[slot] = files;

    for (let id = dirId; id !== -1; id = this.parent[id]) {
      const s = this.dirSlot[id];
      this.totalBytes[s] += bytes;
      this.totalFiles[s] += files;
      this.totalDirs[s] += entries.length - files;
      this.totalErrors[s] += errors;
    }
    return first;
  }

  isDir(id: number): boolean {
    return id >= 0 && id < this.length && this.dirSlot[id] !== -1;
  }

  dir(id: number) {
    const s = this.dirSlot[id];
    return {
      childStart: this.childStart[s],
      childCount: this.childCount[s],
      directBytes: this.directBytes[s],
      directFiles: this.directFiles[s],
      directDirs: this.childCount[s] - this.directFiles[s],
      totalBytes: this.totalBytes[s],
      totalFiles: this.totalFiles[s],
      totalDirs: this.totalDirs[s],
      errors: this.totalErrors[s],
    };
  }

  /** Subtree bytes for a directory, own bytes for a file. */
  weight(id: number): number {
    const s = this.dirSlot[id];
    return s === -1 ? this.size[id] : this.totalBytes[s];
  }

  path(id: number): string {
    const parts: string[] = [];
    for (let cur = id; cur > 0; cur = this.parent[cur]) parts.push(this.name[cur]);
    return path.join(this.rootPath, ...parts.reverse());
  }
}
