import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { useDriveQuery } from "../hooks/useDriveQuery";
import { nativeFs } from "../lib/nativeFs";
import type { FsHit, ScanStatus } from "../types/fsApi";
import { FsHitRow } from "./FsHitRow";

// The server looks up this many at a time; the newest bookmarks are last
const MAX_BOOKMARKS = 200;

export type DrivePanelTab = "largest" | "bookmarks";

/** Roots such as "/" and "C:\\" already end in a separator; other folders do not. */
function isInside(path: string, root: string): boolean {
  if (path === root) return true;
  return path.startsWith(root) && (/[\\/]$/.test(root) || /[\\/]/.test(path[root.length]));
}

interface DrivePanelProps {
  tab: DrivePanelTab;
  status: ScanStatus;
  /** The folder in view. */
  folder: { id: number; name: string };
  bookmarkedPaths: string[];
  onOpen: (hit: FsHit) => void;
  onClose: () => void;
}

export function DrivePanel({ tab, status, folder, bookmarkedPaths, onOpen, onClose }: DrivePanelProps) {
  const { scanId, state, rootPath } = status;
  // Opening a file moves the view; the list stays put so it can be worked through
  const [listed, setListed] = useState(folder);
  // The state is part of both keys, so the lists refresh when the scan ends
  const largest = useDriveQuery(
    tab === "largest" ? `${scanId}:${state}:${listed.id}` : null,
    (signal) => nativeFs.largest(scanId, listed.id, signal)
  );
  const candidates = bookmarkedPaths
    .filter((path) => isInside(path, rootPath))
    .slice(-MAX_BOOKMARKS);
  const bookmarks = useDriveQuery(
    tab === "bookmarks" ? `${scanId}:${state}:${candidates.join("\n")}` : null,
    (signal) => nativeFs.resolve(scanId, candidates, signal)
  );

  const { data, error, loading } = tab === "largest" ? largest : bookmarks;
  const missing = tab === "bookmarks" && data ? candidates.length - data.length : 0;
  const empty =
    tab === "largest"
      ? "No files in this folder."
      : "No bookmarks on this drive yet. Select a file or folder and press B.";

  return (
    <aside
      aria-label={tab === "largest" ? "Largest files" : "Bookmarks"}
      className="absolute top-20 right-4 xl:top-4 z-20 flex max-h-[calc(100%-240px)] min-h-32 w-80 max-w-[90vw] flex-col rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] shadow-sm"
    >
      <div className="flex items-center gap-2 border-b border-[var(--ui-border-divider)] px-3 py-2.5">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--ui-text)]">
          {tab === "largest" ? `Largest files in ${listed.name}` : "Bookmarks on this drive"}
        </h2>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--ui-accent)]" />}
        <button
          type="button"
          aria-label="Close panel"
          onClick={onClose}
          className="text-[var(--ui-text-faint)] hover:text-[var(--ui-text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {tab === "largest" && listed.id !== folder.id && (
        <button
          type="button"
          onClick={() => setListed(folder)}
          className="truncate border-b border-[var(--ui-border-divider)] px-3 py-2 text-left text-[11px] font-medium text-[var(--ui-accent)] hover:underline"
        >
          Show largest files in {folder.name}
        </button>
      )}
      <div className="min-h-0 overflow-y-auto py-1">
        {data?.map((hit) => <FsHitRow key={hit.id} hit={hit} onOpen={onOpen} />)}
        {(error || (data?.length === 0 && missing === 0)) && (
          <p className="px-3 py-3 text-xs text-[var(--ui-text-muted)]">{error ?? empty}</p>
        )}
        {missing > 0 && (
          <p className="px-3 py-2 text-[11px] text-[var(--ui-text-subtle)]">
            {missing} bookmarked {missing === 1 ? "item was" : "items were"} not found in this scan.
          </p>
        )}
      </div>
      {state === "running" && (
        <p className="border-t border-[var(--ui-border-divider)] px-3 py-2 text-[11px] text-[var(--ui-text-subtle)]">
          Results so far. This list updates when the scan ends.
        </p>
      )}
    </aside>
  );
}
