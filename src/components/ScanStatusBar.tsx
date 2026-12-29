import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { formatBytes } from "../lib/fsParser";
import type { ScanStatus } from "../types/fsApi";

/** What the totals on screen leave out, in plain words. */
function describeGaps(status: ScanStatus): string[] {
  const gaps: string[] = [];
  if (status.state === "cancelled") gaps.push("Scan stopped early, so sizes are incomplete.");
  if (status.state === "failed") gaps.push("The scan failed partway, so sizes are incomplete.");
  if (status.truncated) {
    gaps.push(
      `Stopped at the limit of ${status.entries.toLocaleString()} items. Scan a smaller folder to see everything.`
    );
  }
  if (status.errors > 0) {
    gaps.push(`${status.errors.toLocaleString()} items could not be read and are not counted.`);
  }
  if (status.skippedMounts.length > 0) {
    gaps.push(`Other drives not included: ${status.skippedMounts.join(", ")}`);
  }
  return gaps;
}

export function ScanStatusBar({ status, onStop }: { status: ScanStatus; onStop: () => void }) {
  const [dismissedScan, setDismissedScan] = useState<string | null>(null);
  const running = status.state === "running";
  const gaps = running ? [] : describeGaps(status);
  if (!running && (gaps.length === 0 || dismissedScan === status.scanId)) return null;

  return (
    <div
      role="status"
      className="absolute top-4 left-1/2 z-20 flex w-max max-w-[min(640px,92vw)] -translate-x-1/2 items-start gap-3 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-4 py-2.5 text-xs text-[var(--ui-text-muted)] shadow-sm"
    >
      {running ? (
        <>
          <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ui-accent)]" />
          <span className="min-w-0 truncate">
            Scanning <span className="font-medium text-[var(--ui-text)]">{status.rootPath}</span>
            <span className="ml-2 font-mono tabular-nums">
              {status.entries.toLocaleString()} items · {formatBytes(status.bytes)}
            </span>
          </span>
          <button
            type="button"
            onClick={onStop}
            className="shrink-0 font-medium text-[var(--ui-accent)] hover:underline"
          >
            Stop
          </button>
        </>
      ) : (
        <>
          <ul className="min-w-0 space-y-1">
            {gaps.map((gap) => (
              <li key={gap} className="line-clamp-2 break-words">
                {gap}
              </li>
            ))}
          </ul>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setDismissedScan(status.scanId)}
            className="shrink-0 text-[var(--ui-text-faint)] hover:text-[var(--ui-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
}
