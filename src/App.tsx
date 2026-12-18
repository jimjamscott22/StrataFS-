import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderOpen,
  Layers,
  Loader2,
  Search,
  Upload,
  X,
} from "lucide-react";
import { BlueprintStudioModal } from "./components/BlueprintStudioModal";
import { FileSystemViewport } from "./components/FileSystemViewport";
import {
  buildFileTree,
  CATEGORY_META,
  extractEntriesFromDataTransfer,
  extractEntriesFromFileList,
  formatBytes,
  getAncestorTrail,
  type RawFileEntry,
} from "./lib/fsParser";
import { computeSceneLayout } from "./lib/spatialLayout";
import type {
  CameraPreset,
  FileCategory,
  FSNode,
  HeightScaleMode,
  ParsedFileTree,
} from "./types/fs";

const PREF_SCALE_KEY = "stratafs_height_scale";
const PREF_IGNORE_KEY = "stratafs_ignore_build_dirs";

const CATEGORY_ORDER: FileCategory[] = ["code", "media", "docs", "data", "other"];

export default function App() {
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Persistent lightweight UI preferences
  const [heightScale, setHeightScale] = useState<HeightScaleMode>(() => {
    const saved = localStorage.getItem(PREF_SCALE_KEY);
    return saved === "linear" ? "linear" : "log";
  });
  const [ignoreBuildDirs, setIgnoreBuildDirs] = useState<boolean>(() => {
    const saved = localStorage.getItem(PREF_IGNORE_KEY);
    return saved !== "false";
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
    localStorage.setItem(PREF_SCALE_KEY, heightScale);
  }, [heightScale]);

  useEffect(() => {
    localStorage.setItem(PREF_IGNORE_KEY, String(ignoreBuildDirs));
  }, [ignoreBuildDirs]);

  // Build parsed tree from real local entries
  const tree: ParsedFileTree | null = useMemo(() => {
    if (!rawEntries || rawEntries.length === 0) return null;
    return buildFileTree(rawEntries, { ignoreBuildDirs });
  }, [rawEntries, ignoreBuildDirs]);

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

  // Live search results across all directories and files
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!tree || !q) return [];
    const matches: FSNode[] = [];
    for (const dir of tree.allDirectories) {
      if (dir.name.toLowerCase().includes(q) || dir.relativePath.toLowerCase().includes(q)) {
        matches.push(dir);
      }
      if (matches.length >= 24) break;
    }
    if (matches.length < 24) {
      for (const file of tree.allFiles) {
        if (file.name.toLowerCase().includes(q) || file.relativePath.toLowerCase().includes(q)) {
          matches.push(file);
        }
        if (matches.length >= 24) break;
      }
    }
    return matches;
  }, [tree, searchQuery]);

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
    setSearchQuery("");
    setRawEntries(entries);
  }, []);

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
    if (e.currentTarget === e.target) {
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
  }, [studioOpen, searchQuery, tree, focusedDirId]);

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
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#F3F5F8] text-[#111827]"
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
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#DDE2EA] bg-white px-6">
        {/* Zone 1: Single-element brand wordmark */}
        <span className="font-[family-name:var(--font-display)] text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0">
          StrataFS
        </span>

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
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedDirId(dir.id);
                        setSelectedNodeId(dir.id);
                      }}
                      className={`max-w-[180px] truncate whitespace-nowrap transition-colors ${
                        isLast
                          ? "font-medium text-[#0F172A]"
                          : "text-[#5A6475] hover:text-[#2563EB] hover:underline"
                      }`}
                    >
                      {dir.name}
                    </button>
                  </span>
                );
              })}
              <span className="ml-3 shrink-0 font-mono text-xs text-[#64748B] tabular-nums">
                {tree.totalDirectories} folders · {tree.totalFiles} files · {formatBytes(tree.totalSize)}
              </span>
            </>
          ) : (
            <span className="truncate text-xs text-[#5A6475]">
              Architectural 3D Local File System Navigator
            </span>
          )}
        </nav>

        {/* Zone 3: 1 Primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={triggerFolderPicker}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-[#1D4ED8] transition-colors"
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
          selectedNodeId={selectedNodeId}
          focusedDirId={focusedDirId}
          activeCategory={activeCategory}
          cameraCommand={cameraCommand}
          onSelectNode={(id) => setSelectedNodeId(id)}
          onFocusDirectory={(dirId) => setFocusedDirId(dirId)}
        />

        {/* Empty Studio Arrival Prompt (Local Folders Only — zero mock data) */}
        {!tree && !loadingFolder && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
            <div className="pointer-events-auto w-full max-w-lg rounded-xl border border-[#D4DCE7] bg-white p-8 shadow-sm">
              <p className="text-xs font-medium text-[#2563EB]">
                Local Spatial Explorer
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#0F172A]">
                Walk through your local folders in 3D architecture
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[#5A6475]">
                Select any directory on your computer or drop it onto this canvas. Directories rise as beveled plinths linked by skybridges, files scale by byte size, and every node can generate an editable layered SVG blueprint.
              </p>

              {loadError && (
                <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  {loadError}
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={triggerFolderPicker}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1D4ED8] transition-colors"
                >
                  <FolderOpen className="h-4 w-4" />
                  Choose Local Folder
                </button>
                <span className="text-xs text-[#64748B]">
                  or drag &amp; drop a folder anywhere
                </span>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[#EEF2F6] pt-4 text-xs text-[#5A6475]">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ignoreBuildDirs}
                    onChange={(e) => setIgnoreBuildDirs(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2563EB]"
                  />
                  <span>Skip node_modules &amp; .git</span>
                </label>
                <span>Files stay local in your browser</span>
              </div>
            </div>
          </div>
        )}

        {/* Loading Overlay while ingesting large folders */}
        {loadingFolder && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#F3F5F8]/85">
            <div className="flex items-center gap-3 rounded-xl border border-[#D4DCE7] bg-white px-6 py-4 shadow-sm">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
              <span className="text-sm font-medium text-[#0F172A]">
                Mapping local directory architecture…
              </span>
            </div>
          </div>
        )}

        {/* Drag-and-Drop Overlay */}
        {isDragOver && (
          <div className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#2563EB] bg-white/90">
            <div className="text-center">
              <Upload className="mx-auto h-8 w-8 text-[#2563EB]" />
              <p className="mt-2 text-base font-semibold text-[#0F172A]">
                Drop local folder to render in 3D
              </p>
              <p className="mt-1 text-xs text-[#5A6475]">
                Your directory hierarchy is parsed privately in the browser.
              </p>
            </div>
          </div>
        )}

        {/* Collapsible Unified Bottom Control Dock (zero side panels occluding 3D scene) */}
        {tree && (
          <div
            className="pointer-events-none fixed bottom-5 left-1/2 z-20 flex w-[min(940px,94vw)] -translate-x-1/2 flex-col items-center transition-transform duration-200"
            style={{
              transform: dockCollapsed
                ? "translate(-50%, calc(100% - 34px))"
                : "translate(-50%, 0)",
            }}
          >
            {/* Collapse / Expand Handle */}
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#D4DCE7] bg-white px-3.5 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors"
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
              <span className="ml-1 font-mono text-[10px] text-[#94A3B8]">H</span>
            </button>

            {/* Main Dock Body (solid white surface, crisp border, no backdrop-filter) */}
            <div className="pointer-events-auto w-full rounded-xl border border-[#D4DCE7] bg-white p-3.5 shadow-sm">
              {/* Row 1: Active Selection Summary + Search + Blueprint Action */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Active selection metadata (unboxed text, zero static pills) */}
                <div className="min-w-0 flex-1">
                  {selectedNode ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="max-w-[220px] truncate font-semibold text-[#0F172A]">
                        {selectedNode.name}
                      </span>
                      <span className="text-[#94A3B8]" aria-hidden="true">·</span>
                      <span className="text-[#5A6475]">
                        {selectedNode.kind === "directory"
                          ? `${selectedNode.files.length} direct files · ${selectedNode.directories.length} folders`
                          : CATEGORY_META[selectedNode.category].label}
                      </span>
                      <span className="text-[#94A3B8]" aria-hidden="true">·</span>
                      <span className="font-mono text-[#0F172A] tabular-nums">
                        {formatBytes(
                          selectedNode.kind === "directory"
                            ? selectedNode.totalSize
                            : selectedNode.size
                        )}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-[#5A6475]">
                      Click any plinth or file monolith to inspect · Double-click to fly
                    </span>
                  )}
                </div>

                {/* Search Input with upward match list */}
                <div className="relative w-52 shrink-0 sm:w-60">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Find file or folder…"
                    className="w-full rounded-lg border border-[#D4DCE7] bg-[#F8FAFC] py-1.5 pr-7 pl-8 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-[#94A3B8] hover:text-[#0F172A]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {searchQuery.trim().length > 0 && (
                    <div className="absolute right-0 bottom-full left-0 mb-2 max-h-64 overflow-y-auto rounded-lg border border-[#D4DCE7] bg-white py-1 shadow-lg">
                      {searchResults.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-[#64748B]">
                          No matching files or folders
                        </div>
                      ) : (
                        searchResults.map((match) => (
                          <button
                            key={match.id}
                            type="button"
                            onClick={() => handleSelectSearchNode(match)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-[#F1F5F9]"
                          >
                            <span className="truncate font-medium text-[#0F172A]">
                              {match.kind === "directory" ? `${match.name}/` : match.name}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[#64748B] tabular-nums">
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
                {selectedNode && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setStudioTab("inspect");
                        setStudioOpen(true);
                      }}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] whitespace-nowrap hover:bg-[#F8FAFC] transition-colors"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioTab("blueprint");
                        setStudioOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:bg-[#1D4ED8] transition-colors"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Layered Blueprint
                    </button>
                  </div>
                )}
              </div>

              {/* Divider */}
              <div className="my-2.5 h-px bg-[#EEF2F6]" />

              {/* Row 2: Camera Presets | Height Scale | File Category Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {/* Camera View Controls */}
                <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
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
                      className="rounded-md px-2.5 py-1 text-xs font-medium text-[#475569] whitespace-nowrap hover:bg-white hover:text-[#0F172A] transition-colors"
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>

                {/* Height Scale Mode */}
                <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
                  <button
                    type="button"
                    onClick={() => setHeightScale("log")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      heightScale === "log"
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#5A6475] hover:text-[#0F172A]"
                    }`}
                  >
                    Log Scale
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeightScale("linear")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      heightScale === "linear"
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#5A6475] hover:text-[#0F172A]"
                    }`}
                  >
                    Linear
                  </button>
                </div>

                {/* File Category Filters (interactive buttons, color swatch paired with explicit text label) */}
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveCategory("all")}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      activeCategory === "all"
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#5A6475] hover:text-[#0F172A]"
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
                            ? "bg-white text-[#0F172A] shadow-xs"
                            : "text-[#5A6475] hover:text-[#0F172A]"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-xs"
                          style={{ backgroundColor: meta.hex }}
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
          node={selectedNode}
          initialTab={studioTab}
          onClose={() => setStudioOpen(false)}
          onSelectChildNode={(childId) => {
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
