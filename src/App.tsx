import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Folder,
  FolderOpen,
  Home,
  Layers,
  Loader2,
  Search,
  Upload,
  X,
} from "lucide-react";
import { BlueprintStudioModal } from "./components/BlueprintStudioModal";
import { DrivePanel, type DrivePanelTab } from "./components/DrivePanel";
import { CategoryShapeGlyph, FileExtensionBadge } from "./components/FileIdentityBadge";
import { FileSystemViewport } from "./components/FileSystemViewport";
import { FsHitRow } from "./components/FsHitRow";
import { ScanRootPicker } from "./components/ScanRootPicker";
import { ScanStatusBar } from "./components/ScanStatusBar";
import { ThemeSwitcher } from "./components/ThemeSwitcher";
import { useDriveQuery } from "./hooks/useDriveQuery";
import { useNativeScan } from "./hooks/useNativeScan";
import { getFileVisualIdentity } from "./lib/fileVisuals";
import {
  buildFileTree,
  CATEGORY_META,
  directDirCount,
  directFileCount,
  extractEntriesFromDataTransfer,
  extractEntriesFromFileList,
  formatBytes,
  getAncestorTrail,
  isFolderGroup,
  readLocalFilePreview,
  type RawFileEntry,
} from "./lib/fsParser";
import { nativeFs } from "./lib/nativeFs";
import { computeSceneLayout } from "./lib/spatialLayout";
import { nativeNodeId, parseNativeNodeId } from "./lib/viewAdapter";
import {
  APP_THEMES,
  applyThemeToDocument,
  getInitialThemeId,
  isValidThemeId,
  THEME_STORAGE_KEY,
  type ThemeId,
} from "./lib/themes";
import type {
  CameraPreset,
  FileCategory,
  FileNode,
  FSNode,
  HeightScaleMode,
  ParsedFileTree,
} from "./types/fs";
import type { FsHit } from "./types/fsApi";

const PREF_SCALE_KEY = "stratafs_height_scale";
const PREF_IGNORE_KEY = "stratafs_ignore_build_dirs";
const PREF_BOOKMARKS_KEY = "stratafs_bookmarks";

const CATEGORY_ORDER: FileCategory[] = ["code", "media", "docs", "data", "other"];

export default function App() {
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Persistent lightweight UI preferences
  const [themeId, setThemeId] = useState<ThemeId>(getInitialThemeId);
  const activeTheme = APP_THEMES[themeId];
  const [heightScale, setHeightScale] = useState<HeightScaleMode>(() => {
    const saved = localStorage.getItem(PREF_SCALE_KEY);
    return saved === "linear" ? "linear" : "log";
  });
  const [ignoreBuildDirs, setIgnoreBuildDirs] = useState<boolean>(() => {
    const saved = localStorage.getItem(PREF_IGNORE_KEY);
    return saved !== "false";
  });
  const [bookmarkedPaths, setBookmarkedPaths] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PREF_BOOKMARKS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [];
    } catch {
      return [];
    }
  });

  // Active local folder state (no pre-populated mock directories)
  const [rawEntries, setRawEntries] = useState<RawFileEntry[] | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Spatial navigation & HUD state
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusedDirId, setFocusedDirId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<FileCategory | "all">("all");
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<{
    preset: CameraPreset;
    nonce: number;
  } | null>(null);

  // Inspector & Layered Blueprint Studio modal state
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<"inspect" | "blueprint">("blueprint");

  useEffect(() => {
    applyThemeToDocument(themeId);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // Ignore storage quota errors
    }
  }, [themeId]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && isValidThemeId(e.newValue)) {
        setThemeId(e.newValue);
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    localStorage.setItem(PREF_SCALE_KEY, heightScale);
  }, [heightScale]);

  useEffect(() => {
    localStorage.setItem(PREF_IGNORE_KEY, String(ignoreBuildDirs));
  }, [ignoreBuildDirs]);

  useEffect(() => {
    try {
      localStorage.setItem(PREF_BOOKMARKS_KEY, JSON.stringify(bookmarkedPaths));
    } catch {
      // Ignore storage quota errors
    }
  }, [bookmarkedPaths]);

  // Build parsed tree from entries chosen in the browser
  const uploadedTree: ParsedFileTree | null = useMemo(() => {
    if (!rawEntries || rawEntries.length === 0) return null;
    return buildFileTree(rawEntries, { ignoreBuildDirs });
  }, [rawEntries, ignoreBuildDirs]);

  // Local mode: a scan of this machine's disk, loaded around the focused folder
  const [pinnedFileId, setPinnedFileId] = useState<string | null>(null);
  const [drivePanel, setDrivePanel] = useState<DrivePanelTab | null>(null);
  const drive = useNativeScan({ focusedDirId, pinnedFileId, pauseRefresh: studioOpen });
  const { start: startDriveScan, close: closeDriveScan } = drive;
  const tree = drive.viewing ? drive.tree : uploadedTree;
  const loading = loadingFolder || (drive.viewing && !drive.tree);

  // Compute 3D architectural plinth/monolith/bridge coordinates
  const layout = useMemo(() => {
    if (!tree) return null;
    return computeSceneLayout(tree, heightScale);
  }, [tree, heightScale]);

  // Keep focused/selected IDs valid when tree rebuilds
  useEffect(() => {
    if (!tree) {
      setSelectedNodeId(null);
      setFocusedDirId(null);
      setStudioOpen(false);
      return;
    }
    setFocusedDirId((prev) =>
      prev && tree.nodesById.has(prev) ? prev : tree.root.id
    );
    setSelectedNodeId((prev) =>
      prev && tree.nodesById.has(prev) ? prev : tree.root.id
    );
  }, [tree]);

  const selectedNode: FSNode | null = useMemo(() => {
    if (!tree) return null;
    if (selectedNodeId && tree.nodesById.has(selectedNodeId)) {
      return tree.nodesById.get(selectedNodeId) ?? null;
    }
    if (focusedDirId && tree.nodesById.has(focusedDirId)) {
      return tree.nodesById.get(focusedDirId) ?? null;
    }
    return tree.root;
  }, [tree, selectedNodeId, focusedDirId]);

  const breadcrumbDirs = useMemo(() => {
    if (!tree) return [];
    const targetId = selectedNodeId || focusedDirId || tree.root.id;
    return getAncestorTrail(targetId, tree.nodesById);
  }, [tree, selectedNodeId, focusedDirId]);

  // Map persisted bookmarked paths to active tree node IDs
  const bookmarkedIds = useMemo(() => {
    const ids = new Set<string>();
    if (!tree || bookmarkedPaths.length === 0) return ids;
    const pathSet = new Set(bookmarkedPaths);
    for (const node of tree.nodesById.values()) {
      if (pathSet.has(node.relativePath) && !isFolderGroup(node)) {
        ids.add(node.id);
      }
    }
    return ids;
  }, [tree, bookmarkedPaths]);

  const toggleBookmark = useCallback(
    (nodeId: string) => {
      if (!tree) return;
      const node = tree.nodesById.get(nodeId);
      if (!node || isFolderGroup(node)) return;
      const rel = node.relativePath;
      setBookmarkedPaths((prev) =>
        prev.includes(rel) ? prev.filter((p) => p !== rel) : [...prev, rel]
      );
    },
    [tree]
  );

  const handleToggleBookmarkedOnly = useCallback(() => {
    setBookmarkedOnly((prev) => {
      const next = !prev;
      if (next && tree && bookmarkedIds.size > 0) {
        const currentIsBookmarked = selectedNodeId ? bookmarkedIds.has(selectedNodeId) : false;
        if (!currentIsBookmarked) {
          const firstId = Array.from(bookmarkedIds)[0];
          const firstNode = firstId ? tree.nodesById.get(firstId) : null;
          if (firstNode) {
            setSelectedNodeId(firstNode.id);
            setFocusedDirId(
              firstNode.kind === "directory" ? firstNode.id : firstNode.parentId
            );
          }
        }
      }
      return next;
    });
  }, [tree, bookmarkedIds, selectedNodeId]);

  // Live search results across directories and files (respects bookmarkedOnly filter)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!tree || !q) return [];
    const matches: FSNode[] = [];
    for (const dir of tree.allDirectories) {
      if (bookmarkedOnly && !bookmarkedIds.has(dir.id)) continue;
      if (dir.name.toLowerCase().includes(q) || dir.relativePath.toLowerCase().includes(q)) {
        matches.push(dir);
      }
      if (matches.length >= 24) break;
    }
    if (matches.length < 24) {
      for (const file of tree.allFiles) {
        if (bookmarkedOnly && !bookmarkedIds.has(file.id)) continue;
        if (file.name.toLowerCase().includes(q) || file.relativePath.toLowerCase().includes(q)) {
          matches.push(file);
        }
        if (matches.length >= 24) break;
      }
    }
    return matches;
  }, [tree, searchQuery, bookmarkedOnly, bookmarkedIds]);

  // On a scanned drive the view holds few folders, so the server searches all of it
  const driveScan = drive.viewing ? drive.status : null;
  const driveQuery = bookmarkedOnly ? "" : searchQuery.trim();
  const driveSearch = useDriveQuery(
    driveScan && driveQuery ? `${driveScan.scanId}:${driveScan.state}:${driveQuery}` : null,
    (signal) => nativeFs.search(driveScan!.scanId, driveQuery, signal),
    200
  );

  const driveScanId = driveScan?.scanId ?? null;
  const loadPreview = useCallback(
    (node: FileNode) => {
      const fileId = driveScanId && parseNativeNodeId(node.id, driveScanId);
      return typeof fileId === "number"
        ? nativeFs.preview(driveScanId!, fileId, node.name)
        : readLocalFilePreview(node);
    },
    [driveScanId]
  );

  /** Goes to a file or folder anywhere on the scanned drive. */
  const openHit = (hit: FsHit) => {
    if (!driveScan) return;
    const { scanId } = driveScan;
    const id = nativeNodeId(scanId, hit.id);
    const isFile = hit.kind === "file" && hit.parentId !== null;
    setPinnedFileId(isFile ? id : null);
    setFocusedDirId(isFile ? nativeNodeId(scanId, hit.parentId!) : id);
    setSelectedNodeId(id);
    setSearchQuery("");
  };

  const triggerFolderPicker = useCallback(() => {
    folderInputRef.current?.click();
  }, []);

  const ingestEntries = useCallback((entries: RawFileEntry[]) => {
    if (!entries.length) {
      setLoadError("No readable files were found in the selected folder.");
      return;
    }
    setLoadError(null);
    setActiveCategory("all");
    setBookmarkedOnly(false);
    setSearchQuery("");
    closeDriveScan();
    setRawEntries(entries);
  }, [closeDriveScan]);

  const handleScanDrive = useCallback(
    async (path: string, crossDevice: boolean) => {
      setLoadError(null);
      await startDriveScan(path, crossDevice);
    },
    [startDriveScan]
  );

  const focusDirectory = useCallback(
    (dirId: string) => {
      if (!isFolderGroup(tree?.nodesById.get(dirId))) setFocusedDirId(dirId);
    },
    [tree]
  );

  const handleGoHome = useCallback(() => {
    closeDriveScan();
    setRawEntries(null);
    setSelectedNodeId(null);
    setFocusedDirId(null);
    setActiveCategory("all");
    setBookmarkedOnly(false);
    setSearchQuery("");
    setDockCollapsed(false);
    setStudioOpen(false);
    setLoadError(null);
    setLoadingFolder(false);
    setIsDragOver(false);
    setCameraCommand({ preset: "reset", nonce: Date.now() });
    if (folderInputRef.current) {
      folderInputRef.current.value = "";
    }
  }, [closeDriveScan]);

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setLoadingFolder(true);
    try {
      const entries = extractEntriesFromFileList(files);
      ingestEntries(entries);
    } catch {
      setLoadError("Could not read the selected folder. Please try again.");
    } finally {
      setLoadingFolder(false);
      e.target.value = "";
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Only clear when the pointer truly leaves the root container (relatedTarget is
    // null when leaving the window, or an element outside this subtree).
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    setLoadingFolder(true);
    setLoadError(null);
    try {
      const entries = await extractEntriesFromDataTransfer(e.dataTransfer);
      ingestEntries(entries);
    } catch {
      setLoadError("Unable to traverse the dropped folder. Try clicking Open Folder instead.");
    } finally {
      setLoadingFolder(false);
    }
  };

  const issueCameraPreset = useCallback((preset: CameraPreset) => {
    setCameraCommand({ preset, nonce: Date.now() });
  }, []);

  const handleSelectSearchNode = (node: FSNode) => {
    setSelectedNodeId(node.id);
    if (node.kind === "directory") {
      setFocusedDirId(node.id);
    } else {
      setFocusedDirId(node.parentId);
    }
    setSearchQuery("");
  };

  // Keyboard shortcuts: H toggles bottom dock, Escape closes studio/search, Backspace ascends directory
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (studioOpen) {
          setStudioOpen(false);
        } else if (searchQuery) {
          setSearchQuery("");
        }
        return;
      }

      if (typing) return;

      if (e.key === "h" || e.key === "H") {
        setDockCollapsed((prev) => !prev);
      } else if ((e.key === "b" || e.key === "B") && selectedNode) {
        e.preventDefault();
        toggleBookmark(selectedNode.id);
      } else if (e.key === "Backspace" && tree && focusedDirId) {
        const cur = tree.nodesById.get(focusedDirId);
        if (cur?.parentId) {
          e.preventDefault();
          setFocusedDirId(cur.parentId);
          setSelectedNodeId(cur.parentId);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [studioOpen, searchQuery, tree, focusedDirId, selectedNode, toggleBookmark]);

  // Configure webkitdirectory attribute cleanly on mount
  useEffect(() => {
    const input = folderInputRef.current;
    if (input) {
      input.setAttribute("webkitdirectory", "");
      input.setAttribute("directory", "");
    }
  }, []);

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--ui-canvas)] text-[var(--ui-text)]"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden local directory picker input */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleFolderInputChange}
        className="hidden"
        aria-label="Choose local folder"
      />

      {/* Top Bar Contract: 1-row, 3 zones separated by gap-8, solid surface (no backdrop-filter over WebGL) */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[var(--ui-border-subtle)] bg-[var(--ui-surface)] px-6">
        {/* Zone 1: Brand wordmark + Home button */}
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-[family-name:var(--font-display)] text-base font-bold tracking-tight text-[var(--ui-text)] whitespace-nowrap">
            StrataFS
          </span>
          <span className="h-4 w-px bg-[var(--ui-border-subtle)]" aria-hidden="true" />
          <button
            type="button"
            onClick={handleGoHome}
            title={
              tree
                ? "Return to start and discard current folder view"
                : "Reset to start screen"
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tree
                ? "border-[var(--ui-border-strong)] bg-[var(--ui-surface)] text-[var(--ui-text)] hover:border-[var(--ui-text-faint)] hover:bg-[var(--ui-surface-subtle)]"
                : "border-[var(--ui-border-subtle)] bg-[var(--ui-surface-subtle)] text-[var(--ui-text-subtle)] hover:bg-[var(--ui-surface)] hover:text-[var(--ui-text)]"
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            Home
          </button>
        </div>

        {/* Zone 2: Clean single-line path breadcrumb navigation */}
        <nav
          aria-label="Directory path"
          className="hidden min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden text-sm md:flex"
        >
          {tree ? (
            <>
              {breadcrumbDirs.map((dir, index) => {
                const isLast = index === breadcrumbDirs.length - 1;
                return (
                  <span key={dir.id} className="flex min-w-0 items-center gap-1.5">
                    {index > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ui-text-faint)]" />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedDirId(dir.id);
                        setSelectedNodeId(dir.id);
                      }}
                      className={`max-w-[180px] truncate whitespace-nowrap transition-colors ${
                        isLast
                          ? "font-medium text-[var(--ui-text)]"
                          : "text-[var(--ui-text-muted)] hover:text-[var(--ui-accent)] hover:underline"
                      }`}
                    >
                      {dir.name}
                    </button>
                  </span>
                );
              })}
              <span className="ml-3 shrink-0 font-mono text-xs text-[var(--ui-text-subtle)] tabular-nums">
                {tree.totalDirectories.toLocaleString()} folders · {tree.totalFiles.toLocaleString()} files · {formatBytes(tree.totalSize)}
              </span>
            </>
          ) : (
            <span className="truncate text-xs text-[var(--ui-text-muted)]">
              Architectural 3D Local File System Navigator
            </span>
          )}
        </nav>

        {/* Zone 3: Theme Switcher + Primary CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          <ThemeSwitcher themeId={themeId} onSelectTheme={setThemeId} />
          <button
            type="button"
            onClick={triggerFolderPicker}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-medium text-[var(--ui-accent-fg)] whitespace-nowrap shrink-0 hover:bg-[var(--ui-accent-hover)] transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {tree ? "Open Another Folder" : "Open Folder"}
          </button>
        </div>
      </header>

      {/* Main 3D Architectural Viewport (100% unobstructed center) */}
      <main className="relative min-h-0 flex-1 overflow-hidden">
        <FileSystemViewport
          layout={layout}
          theme={activeTheme}
          selectedNodeId={selectedNodeId}
          focusedDirId={focusedDirId}
          activeCategory={activeCategory}
          bookmarkedIds={bookmarkedIds}
          bookmarkedOnly={bookmarkedOnly}
          cameraCommand={cameraCommand}
          keepCameraOnRefresh={drive.viewing}
          onSelectNode={(id) => setSelectedNodeId(id)}
          onFocusDirectory={focusDirectory}
        />

        {drive.viewing && drive.status && (
          <ScanStatusBar status={drive.status} onStop={() => void drive.stop()} />
        )}

        {driveScan && tree && drivePanel && (
          <DrivePanel
            key={driveScan.scanId}
            tab={drivePanel}
            status={driveScan}
            folder={{
              id: parseNativeNodeId(tree.root.id, driveScan.scanId) ?? 0,
              name: tree.root.name,
            }}
            bookmarkedPaths={bookmarkedPaths}
            onOpen={openHit}
            onClose={() => setDrivePanel(null)}
          />
        )}

        {/* Empty Studio Arrival Prompt (Local Folders Only — zero mock data) */}
        {!tree && !loading && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
            <div className="pointer-events-auto w-full max-w-lg rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-8 shadow-sm">
              <p className="text-xs font-medium text-[var(--ui-accent)]">
                Local Spatial Explorer
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ui-text)]">
                {drive.available
                  ? "See what fills your drives, in 3D"
                  : "Walk through your local folders in 3D architecture"}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--ui-text-muted)]">
                {drive.available
                  ? "Pick a drive or folder to scan. The largest folders rise first, and you can start exploring while the scan runs."
                  : "Select any directory on your computer or drop it onto this canvas. Directories rise as beveled plinths linked by skybridges, files scale by byte size, and every node can generate an editable layered SVG blueprint."}
              </p>

              {(loadError || drive.error) && (
                <div className="mt-4 rounded-lg border border-[var(--ui-error-border)] bg-[var(--ui-error-bg)] px-3.5 py-2.5 text-xs text-[var(--ui-error-text)]">
                  {loadError || drive.error}
                </div>
              )}

              {drive.available ? (
                <ScanRootPicker
                  loadedScan={drive.status}
                  onScan={handleScanDrive}
                  onResume={drive.resume}
                />
              ) : (
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={triggerFolderPicker}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--ui-accent)] px-5 py-2.5 text-sm font-medium text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] transition-colors"
                  >
                    <FolderOpen className="h-4 w-4" />
                    Choose Local Folder
                  </button>
                  <span className="text-xs text-[var(--ui-text-subtle)]">
                    or drag &amp; drop a folder anywhere
                  </span>
                </div>
              )}

              {!drive.available && (
              <div className="mt-6 flex items-center justify-between border-t border-[var(--ui-border-divider)] pt-4 text-xs text-[var(--ui-text-muted)]">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ignoreBuildDirs}
                    onChange={(e) => setIgnoreBuildDirs(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[var(--ui-border-strong)] accent-[var(--ui-accent)]"
                  />
                  <span>Skip node_modules &amp; .git</span>
                </label>
                <span>Files stay local in your browser</span>
              </div>
              )}
            </div>
          </div>
        )}

        {/* Loading Overlay while ingesting large folders */}
        {loading && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center"
            style={{ backgroundColor: "var(--ui-canvas-overlay)" }}
          >
            <div className="flex items-center gap-3 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] px-6 py-4 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--ui-accent)]" />
              <span className="text-sm font-medium text-[var(--ui-text)]">
                Mapping local directory architecture…
              </span>
            </div>
          </div>
        )}

        {/* Drag-and-Drop Overlay */}
        {isDragOver && (
          <div
            className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--ui-accent)]"
            style={{ backgroundColor: "var(--ui-canvas-overlay)" }}
          >
            <div className="text-center">
              <Upload className="mx-auto h-8 w-8 text-[var(--ui-accent)]" />
              <p className="mt-2 text-base font-semibold text-[var(--ui-text)]">
                Drop local folder to render in 3D
              </p>
              <p className="mt-1 text-xs text-[var(--ui-text-muted)]">
                Your directory hierarchy is parsed privately in the browser.
              </p>
            </div>
          </div>
        )}

        {/* Calm empty-filter banner when Bookmarked Only is active with 0 bookmarks */}
        {tree && bookmarkedOnly && bookmarkedIds.size === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-6 z-20 flex justify-center px-4">
            <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-[var(--ui-bookmark-banner-border)] bg-[var(--ui-bookmark-bg)] px-4 py-2.5 text-xs text-[var(--ui-bookmark-banner-text)] shadow-xs">
              <Bookmark className="h-3.5 w-3.5 shrink-0 text-[var(--ui-bookmark-icon-stroke)]" />
              <span>
                No bookmarked nodes in this folder yet. Select any directory or file and click Bookmark (B).
              </span>
              <button
                type="button"
                onClick={() => setBookmarkedOnly(false)}
                className="shrink-0 font-medium text-[var(--ui-bookmark-text)] underline hover:opacity-80"
              >
                Show All
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Unified Bottom Control Dock (zero side panels occluding 3D scene) */}
        {tree && (
          <div
            className="pointer-events-none fixed bottom-5 left-1/2 z-20 flex w-[min(980px,95vw)] flex-col items-center transition-transform duration-200"
            style={{
              transform: dockCollapsed
                ? "translateY(calc(100% - 34px))"
                : "translateY(0)",
            }}
          >
            {/* Collapse / Expand Handle */}
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[var(--ui-border)] bg-[var(--ui-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] transition-colors"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Show Controls
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Hide Controls
                </>
              )}
              <span className="ml-1 font-mono text-[10px] text-[var(--ui-text-faint)]">H</span>
            </button>

            {/* Main Dock Body (solid surface, crisp border, no backdrop-filter) */}
            <div className="pointer-events-auto w-full rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-3.5 shadow-sm">
              {/* Row 1: Active Selection Summary + Search + Node Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Active selection metadata (unboxed text, zero static pills) */}
                <div className="min-w-0 flex-1">
                  {selectedNode ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {bookmarkedIds.has(selectedNode.id) && (
                        <Bookmark
                          className="h-3.5 w-3.5 shrink-0 fill-[var(--ui-bookmark-icon-fill)] text-[var(--ui-bookmark-icon-stroke)]"
                          aria-label="Bookmarked"
                        />
                      )}
                      {selectedNode.kind === "file" ? (
                        <FileExtensionBadge file={selectedNode} compact />
                      ) : (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--ui-accent)]" />
                      )}
                      <span className="max-w-[200px] truncate font-semibold text-[var(--ui-text)]">
                        {selectedNode.name}
                      </span>
                      <span className="text-[var(--ui-text-faint)]" aria-hidden="true">·</span>
                      <span className="text-[var(--ui-text-muted)]">
                        {selectedNode.kind === "directory"
                          ? isFolderGroup(selectedNode)
                            ? `${selectedNode.totalFileCount.toLocaleString()} files inside`
                            : `${directFileCount(selectedNode).toLocaleString()} direct files · ${directDirCount(selectedNode).toLocaleString()} folders`
                          : getFileVisualIdentity(selectedNode).typeLabel}
                      </span>
                      <span className="text-[var(--ui-text-faint)]" aria-hidden="true">·</span>
                      <span className="font-mono text-[var(--ui-text)] tabular-nums">
                        {formatBytes(
                          selectedNode.kind === "directory"
                            ? selectedNode.totalSize
                            : selectedNode.size
                        )}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--ui-text-muted)]">
                      Click any plinth or file monolith to inspect · Double-click to fly
                    </span>
                  )}
                </div>

                {/* Search Input with upward match list */}
                <div
                  className={`relative shrink-0 ${driveScan ? "w-64 sm:w-80" : "w-48 sm:w-56"}`}
                >
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ui-text-faint)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      bookmarkedOnly
                        ? "Find bookmarked node…"
                        : drive.viewing
                          ? "Find on this drive…"
                          : "Find file or folder…"
                    }
                    className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface-subtle)] py-1.5 pr-7 pl-8 text-xs text-[var(--ui-text)] placeholder:text-[var(--ui-text-faint)] focus:border-[var(--ui-accent)] focus:bg-[var(--ui-surface)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--ui-text-faint)] hover:text-[var(--ui-text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {searchQuery.trim().length > 0 && (
                    <div className="absolute right-0 bottom-full left-0 mb-2 max-h-64 overflow-y-auto rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] py-1 shadow-lg">
                      {driveScan && driveQuery ? (
                        <>
                          {driveSearch.data?.hits.map((hit) => (
                            <FsHitRow key={hit.id} hit={hit} onOpen={openHit} />
                          ))}
                          <div className="px-3 py-2 text-[11px] text-[var(--ui-text-subtle)]">
                            {driveSearch.error ??
                              (driveSearch.loading || !driveSearch.data
                                ? "Searching…"
                                : driveSearch.data.total === 0
                                  ? "No matching files or folders"
                                  : driveSearch.data.total > driveSearch.data.hits.length
                                    ? `Largest ${driveSearch.data.hits.length} of ${driveSearch.data.total.toLocaleString()} matches`
                                    : `${driveSearch.data.total} ${driveSearch.data.total === 1 ? "match" : "matches"}`)}
                          </div>
                        </>
                      ) : searchResults.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-[var(--ui-text-subtle)]">
                          {bookmarkedOnly
                            ? "No matching bookmarked nodes"
                            : "No matching files or folders"}
                        </div>
                      ) : (
                        searchResults.map((match) => (
                          <button
                            key={match.id}
                            type="button"
                            onClick={() => handleSelectSearchNode(match)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--ui-surface-hover)]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5 truncate font-medium text-[var(--ui-text)]">
                              {bookmarkedIds.has(match.id) && (
                                <Bookmark className="h-3 w-3 shrink-0 fill-[var(--ui-bookmark-icon-fill)] text-[var(--ui-bookmark-icon-stroke)]" />
                              )}
                              {match.kind === "file" ? (
                                <FileExtensionBadge file={match} compact />
                              ) : (
                                <Folder className="h-3 w-3 shrink-0 text-[var(--ui-accent)]" />
                              )}
                              <span className="truncate">
                                {match.kind === "directory" ? `${match.name}/` : match.name}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[var(--ui-text-subtle)] tabular-nums">
                              {formatBytes(
                                match.kind === "directory" ? match.totalSize : match.size
                              )}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Primary Node Actions */}
                {selectedNode && !isFolderGroup(selectedNode) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleBookmark(selectedNode.id)}
                      aria-pressed={bookmarkedIds.has(selectedNode.id)}
                      title="Toggle bookmark (B)"
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        bookmarkedIds.has(selectedNode.id)
                          ? "border-[var(--ui-bookmark-border)] bg-[var(--ui-bookmark-bg)] text-[var(--ui-bookmark-text)] hover:bg-[var(--ui-bookmark-hover)]"
                          : "border-[var(--ui-border-strong)] bg-[var(--ui-surface)] text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]"
                      }`}
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 ${
                          bookmarkedIds.has(selectedNode.id)
                            ? "fill-[var(--ui-bookmark-icon-fill)] text-[var(--ui-bookmark-icon-stroke)]"
                            : "text-[var(--ui-text-subtle)]"
                        }`}
                      />
                      {bookmarkedIds.has(selectedNode.id) ? "Bookmarked" : "Bookmark"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioTab("inspect");
                        setStudioOpen(true);
                      }}
                      className="rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ui-text)] whitespace-nowrap hover:bg-[var(--ui-surface-subtle)] transition-colors"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioTab("blueprint");
                        setStudioOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-3 py-1.5 text-xs font-medium text-[var(--ui-accent-fg)] whitespace-nowrap hover:bg-[var(--ui-accent-hover)] transition-colors"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Layered Blueprint
                    </button>
                  </div>
                )}
              </div>

              {/* Divider */}
              <div className="my-2.5 h-px bg-[var(--ui-border-divider)]" />

              {/* Row 2: Camera Presets | Height Scale | Bookmarked Only Toggle | File Category Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Camera View Controls */}
                <div className="flex items-center gap-1 rounded-lg bg-[var(--ui-surface-muted)] p-1">
                  {(
                    [
                      { id: "overview", label: "Overview" },
                      { id: "focus", label: "Focus" },
                      { id: "topdown", label: "Top-Down" },
                    ] as const
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => issueCameraPreset(cam.id)}
                      className="rounded-md px-2.5 py-1 text-xs font-medium text-[var(--ui-text-secondary)] whitespace-nowrap hover:bg-[var(--ui-surface)] hover:text-[var(--ui-text)] transition-colors"
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>

                {/* Height Scale Mode */}
                <div className="flex items-center gap-1 rounded-lg bg-[var(--ui-surface-muted)] p-1">
                  <button
                    type="button"
                    onClick={() => setHeightScale("log")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      heightScale === "log"
                        ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                        : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                    }`}
                  >
                    Log Scale
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeightScale("linear")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      heightScale === "linear"
                        ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                        : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                    }`}
                  >
                    Linear
                  </button>
                </div>

                {/* Bookmarked Only Filter Toggle */}
                <button
                  type="button"
                  onClick={handleToggleBookmarkedOnly}
                  aria-pressed={bookmarkedOnly}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    bookmarkedOnly
                      ? "border-[var(--ui-bookmark-border)] bg-[var(--ui-bookmark-bg)] text-[var(--ui-bookmark-text)] shadow-xs"
                      : "border-[var(--ui-border-subtle)] bg-[var(--ui-surface-muted)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface)] hover:text-[var(--ui-text)]"
                  }`}
                >
                  <Bookmark
                    className={`h-3.5 w-3.5 ${
                      bookmarkedOnly || bookmarkedIds.size > 0
                        ? "fill-[var(--ui-bookmark-icon-fill)] text-[var(--ui-bookmark-icon-stroke)]"
                        : "text-[var(--ui-text-subtle)]"
                    }`}
                  />
                  <span>Bookmarked Only</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({bookmarkedIds.size})
                  </span>
                </button>

                {driveScan && (
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--ui-surface-muted)] p-1">
                    {(
                      [
                        { id: "largest", label: "Largest Files", Icon: BarChart3 },
                        { id: "bookmarks", label: "All Bookmarks", Icon: Bookmark },
                      ] as const
                    ).map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={drivePanel === id}
                        onClick={() => setDrivePanel((open) => (open === id ? null : id))}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          drivePanel === id
                            ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                            : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {/* File Category Filters (interactive buttons, color swatch paired with explicit text label) */}
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--ui-surface-muted)] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveCategory("all")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      activeCategory === "all"
                        ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                        : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                    }`}
                  >
                    All
                  </button>
                  {CATEGORY_ORDER.map((catId) => {
                    const meta = CATEGORY_META[catId];
                    const active = activeCategory === catId;
                    return (
                      <button
                        key={catId}
                        type="button"
                        onClick={() => setActiveCategory(catId)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                            : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                        }`}
                      >
                        <CategoryShapeGlyph
                          category={catId}
                          color={meta.hex}
                          className="h-3 w-3 shrink-0"
                        />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* On-Demand Inspector & Editable Layered SVG Blueprint Studio */}
      {studioOpen && selectedNode && (
        <BlueprintStudioModal
          key={selectedNode.id}
          node={selectedNode}
          loadPreview={loadPreview}
          initialTab={studioTab}
          onTabChange={setStudioTab}
          isBookmarked={bookmarkedIds.has(selectedNode.id)}
          onToggleBookmark={() => toggleBookmark(selectedNode.id)}
          onClose={() => setStudioOpen(false)}
          onSelectChildNode={(childId) => {
            if (isFolderGroup(tree?.nodesById.get(childId))) return;
            setSelectedNodeId(childId);
            const target = tree?.nodesById.get(childId);
            if (target?.kind === "directory") {
              setFocusedDirId(target.id);
            }
          }}
        />
      )}
    </div>
  );
}
