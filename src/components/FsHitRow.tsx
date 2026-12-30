import { Folder } from "lucide-react";
import { CATEGORY_META, classifyFile, formatBytes } from "../lib/fsParser";
import type { FsHit } from "../types/fsApi";

/** A file or folder found anywhere on the scanned drive; choosing it jumps there. */
export function FsHitRow({ hit, onOpen }: { hit: FsHit; onOpen: (hit: FsHit) => void }) {
  const folder = hit.path.slice(0, Math.max(0, hit.path.length - hit.name.length - 1));
  return (
    <button
      type="button"
      onClick={() => onOpen(hit)}
      title={hit.path}
      className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs hover:bg-[var(--ui-surface-hover)]"
    >
      {hit.kind === "directory" ? (
        <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--ui-accent)]" />
      ) : (
        <span
          className="mx-0.5 h-2.5 w-2.5 shrink-0 rounded-xs"
          style={{ backgroundColor: CATEGORY_META[classifyFile(hit.name).category].hex }}
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-[var(--ui-text)]">{hit.name}</span>
        <span className="block truncate text-[11px] text-[var(--ui-text-subtle)]">{folder}</span>
      </span>
      <span className="shrink-0 font-mono text-[11px] text-[var(--ui-text-muted)] tabular-nums">
        {formatBytes(hit.size)}
      </span>
    </button>
  );
}
