import { useCallback, useEffect, useMemo, useState } from "react";
import { nativeFs, NativeFsError } from "../lib/nativeFs";
import { parseNativeNodeId, viewToTree } from "../lib/viewAdapter";
import type { ScanStatus, ViewResponse } from "../types/fsApi";

const STATUS_INTERVAL_MS = 500;
const VIEW_REFRESH_MS = 2000;

interface Options {
  /** Folder to show; ids from another source or an older scan mean the scan root. */
  focusedDirId: string | null;
  /** File the user jumped to, shown even if it is too small to be listed otherwise. */
  pinnedFileId: string | null;
  /** Holds back live refreshes, e.g. while a dialog shows a node. Navigation still works. */
  pauseRefresh: boolean;
}

/** Errors after which this scan can no longer be used, as opposed to a passing failure. */
function endsScan(err: unknown): boolean {
  return (
    err instanceof NativeFsError &&
    ["OFFLINE", "TOKEN_INVALID", "SCAN_STALE", "NO_SCAN"].includes(err.code)
  );
}

/** Drives a scan of this machine's disk and keeps the tree around the focused folder loaded. */
export function useNativeScan({ focusedDirId, pinnedFileId, pauseRefresh }: Options) {
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState<ScanStatus | null>(null);
  const [viewing, setViewing] = useState(false);
  const [view, setView] = useState<ViewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  const scanId = status?.scanId ?? null;
  const running = status?.state === "running";
  const focus = (scanId && parseNativeNodeId(focusedDirId, scanId)) || 0;
  const pinned = scanId ? parseNativeNodeId(pinnedFileId, scanId) : null;

  const fail = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    if (endsScan(err)) {
      setStatus(null);
      setView(null);
      setViewing(false);
    }
  }, []);

  // On load, find out about local mode and any scan that survived a page reload
  useEffect(() => {
    let active = true;
    void (async () => {
      const isAvailable = await nativeFs.isAvailable();
      if (!active) return;
      setAvailable(isAvailable);
      if (!isAvailable) return;
      const current = await nativeFs.current().catch(() => null);
      if (active) setStatus((prev) => prev ?? current);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Poll progress, one request at a time
  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      nativeFs.current(controller.signal).then(
        (next) => {
          if (controller.signal.aborted) return;
          if (next.scanId === status.scanId) setStatus(next);
          else fail(new NativeFsError("SCAN_STALE", "Another scan was started in a different tab."));
        },
        (err) => {
          if (controller.signal.aborted) return;
          if (endsScan(err)) fail(err);
          // A new object re-runs this effect, which tries again after the usual delay
          else setStatus((prev) => prev && { ...prev });
        }
      );
    }, STATUS_INTERVAL_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [status, running, fail]);

  // Refresh the view while results come in, once more when the scan ends, and after a pause
  useEffect(() => {
    if (pauseRefresh || !viewing) return;
    setRefresh((n) => n + 1);
    if (!running) return;
    const timer = setInterval(() => setRefresh((n) => n + 1), VIEW_REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, pauseRefresh, viewing]);

  // Load the view; a newer request always cancels the older one
  useEffect(() => {
    if (!viewing || !scanId) return;
    const controller = new AbortController();
    nativeFs.view(scanId, focus, pinned, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setView(next);
      },
      (err) => {
        if (controller.signal.aborted) return;
        fail(err);
        setViewing(false);
      }
    );
    return () => controller.abort();
  }, [viewing, scanId, focus, pinned, refresh, fail]);

  const start = useCallback(
    async (path: string, crossDevice: boolean) => {
      setError(null);
      try {
        const next = await nativeFs.start(path, crossDevice);
        setView(null);
        setStatus(next);
        setViewing(true);
      } catch (err) {
        fail(err);
      }
    },
    [fail]
  );

  const stop = useCallback(async () => {
    if (!scanId) return;
    try {
      await nativeFs.stop(scanId);
      setStatus(await nativeFs.current());
    } catch (err) {
      fail(err);
    }
  }, [scanId, fail]);

  /** Returns to a scan that is still loaded on the server. */
  const resume = useCallback(() => {
    setError(null);
    setViewing(true);
  }, []);

  /** Leaves the drive view. The scan stays loaded, so resume() is instant. */
  const close = useCallback(() => {
    setViewing(false);
    setView(null);
    setError(null);
  }, []);

  const tree = useMemo(() => (viewing && view ? viewToTree(view) : null), [viewing, view]);

  return { available, status, viewing, tree, error, start, stop, resume, close };
}
