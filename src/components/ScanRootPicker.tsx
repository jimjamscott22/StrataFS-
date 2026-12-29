import { useEffect, useState, type FormEvent } from "react";
import { HardDrive, Loader2 } from "lucide-react";
import { formatBytes } from "../lib/fsParser";
import { nativeFs } from "../lib/nativeFs";
import type { ScanRoot, ScanStatus } from "../types/fsApi";

interface ScanRootPickerProps {
  /** A scan that can be reopened without scanning again. */
  loadedScan: ScanStatus | null;
  onScan: (path: string, crossDevice: boolean) => Promise<void>;
  onResume: () => void;
}

export function ScanRootPicker({ loadedScan, onScan, onResume }: ScanRootPickerProps) {
  const [roots, setRoots] = useState<ScanRoot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [crossDevice, setCrossDevice] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let active = true;
    nativeFs.roots().then(
      (next) => active && setRoots(next),
      (err: Error) => active && setError(err.message)
    );
    return () => {
      active = false;
    };
  }, []);

  const scan = async (target: string) => {
    setStarting(true);
    await onScan(target, crossDevice);
    setStarting(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (path.trim()) void scan(path);
  };

  if (error) {
    return (
      <p
        role="alert"
        className="mt-4 rounded-lg border border-[var(--ui-error-border)] bg-[var(--ui-error-bg)] px-3.5 py-2.5 text-xs text-[var(--ui-error-text)]"
      >
        {error}
      </p>
    );
  }

  return (
    <section aria-label="Scan a drive" className="mt-5">
      {loadedScan && (
        <button
          type="button"
          onClick={onResume}
          className="mb-3 block max-w-full truncate text-xs font-medium text-[var(--ui-accent)] hover:underline"
        >
          Back to the scan of {loadedScan.rootPath}
        </button>
      )}

      <div className="max-h-48 divide-y divide-[var(--ui-border-divider)] overflow-y-auto rounded-lg border border-[var(--ui-border)]">
        {roots === null ? (
          <div className="flex items-center gap-2 px-4 py-3 text-xs text-[var(--ui-text-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Finding drives…
          </div>
        ) : (
          roots.map((root) => (
            <button
              key={`${root.label}:${root.path}`}
              type="button"
              disabled={starting}
              onClick={() => void scan(root.path)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--ui-surface-subtle)] disabled:opacity-50 transition-colors"
            >
              <HardDrive className="h-4 w-4 shrink-0 text-[var(--ui-accent)]" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--ui-text)]">
                {root.label}
              </span>
              <span className="max-w-[55%] shrink-0 truncate font-mono text-xs text-[var(--ui-text-muted)] tabular-nums">
                {root.totalBytes
                  ? `${formatBytes(root.freeBytes ?? 0)} free of ${formatBytes(root.totalBytes)}`
                  : root.path}
              </span>
            </button>
          ))
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <input
          type="text"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          aria-label="Folder path"
          placeholder="Or type the full path of a folder"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--ui-text)] placeholder:font-sans placeholder:text-[var(--ui-text-faint)] focus:border-[var(--ui-accent)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={starting || !path.trim()}
          className="shrink-0 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-medium text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] disabled:opacity-50 transition-colors"
        >
          Scan
        </button>
      </form>

      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--ui-text-muted)]">
        <input
          type="checkbox"
          checked={crossDevice}
          onChange={(e) => setCrossDevice(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-[var(--ui-border-strong)] accent-[var(--ui-accent)]"
        />
        Include other drives mounted inside it
      </label>
    </section>
  );
}
