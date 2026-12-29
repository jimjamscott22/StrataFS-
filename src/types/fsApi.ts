// Wire types shared by the native-scan server (server/fs) and the browser client.

export type ScanState = "running" | "complete" | "cancelled" | "failed";

export interface ScanStatus {
  scanId: string;
  state: ScanState;
  rootPath: string;
  /** True when the entry cap stopped the scan early, so totals are a lower bound. */
  truncated: boolean;
  entries: number;
  files: number;
  directories: number;
  bytes: number;
  errors: number;
  /** Mounted volumes left out because they are not on the scanned drive (first 50). */
  skippedMounts: string[];
  durationMs: number;
}

export interface ScanRoot {
  path: string;
  label: string;
  totalBytes?: number;
  freeBytes?: number;
}

export interface ViewFile {
  id: number;
  name: string;
  size: number;
  mtime: number;
}

export interface ViewTotals {
  size: number;
  fileCount: number;
  dirCount: number;
}

export interface ViewDir extends ViewTotals {
  id: number;
  name: string;
  directSize: number;
  directFileCount: number;
  directDirCount: number;
  /** Entries in this subtree that could not be read. */
  errors: number;
  /** Largest files and folders only; compare with the direct*Count fields. */
  files: ViewFile[];
  dirs: ViewDir[];
  /** Child folders too small to be listed in `dirs`, merged. */
  folded?: ViewTotals & { folders: number };
}

export interface ViewAncestor extends ViewTotals {
  id: number;
  name: string;
  path: string;
}

export interface ViewResponse {
  scanId: string;
  partial: boolean;
  separator: string;
  path: string;
  /** Scan root first, direct parent of `focus` last. */
  ancestors: ViewAncestor[];
  focus: ViewDir;
}

/** One entry found outside the current view, with enough to list it and jump to it. */
export interface FsHit {
  id: number;
  /** The folder holding it, or null for the scan root. */
  parentId: number | null;
  kind: "directory" | "file";
  name: string;
  path: string;
  size: number;
}

export interface SearchResponse {
  /** Largest matches first. */
  hits: FsHit[];
  /** All matches, including those beyond `hits`. */
  total: number;
}

export interface TextPreview {
  text: string;
  truncated: boolean;
  /** Length of the whole file, unlike elsewhere, where sizes are space used on disk. */
  size: number;
}
