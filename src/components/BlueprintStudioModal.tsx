import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Folder,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Type,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  CATEGORY_META,
  directDirCount,
  directFileCount,
  formatBytes,
  formatDate,
  type LocalFilePreview,
} from "../lib/fsParser";
import {
  buildLocalArchitecturalBlueprintSvg,
  normalizeAndIndexSvg,
  sanitizeSvgMarkup,
} from "../lib/svgLayers";
import type {
  DirectoryNode,
  FileNode,
  FSNode,
  SvgLayerDescriptor,
  SvgTextDescriptor,
} from "../types/fs";

interface BlueprintStudioModalProps {
  node: FSNode;
  /** Reads the start of a file. Must be stable, as a new function reloads the preview. */
  loadPreview: (node: FileNode) => Promise<LocalFilePreview>;
  initialTab?: "inspect" | "blueprint";
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onClose: () => void;
  onSelectChildNode?: (nodeId: string) => void;
  onTabChange?: (tab: "inspect" | "blueprint") => void;
}

const SWATCH_PALETTE = [
  "#2563EB",
  "#0F172A",
  "#C86D51",
  "#4D8B74",
  "#C98A2E",
  "#64748B",
  "#FFFFFF",
  "#F8FAFC",
];

export function BlueprintStudioModal({
  node,
  loadPreview,
  initialTab = "blueprint",
  isBookmarked = false,
  onToggleBookmark,
  onClose,
  onSelectChildNode,
  onTabChange,
}: BlueprintStudioModalProps) {
  const [activeTab, setActiveTabState] = useState<"inspect" | "blueprint">(initialTab);
  const setActiveTab = useCallback(
    (tab: "inspect" | "blueprint") => {
      setActiveTabState(tab);
      onTabChange?.(tab);
    },
    [onTabChange]
  );
  const generateAbortRef = useRef<AbortController | null>(null);
  const [editorSubTab, setEditorSubTab] = useState<"layers" | "text">("layers");

  // Local file preview state
  const [preview, setPreview] = useState<LocalFilePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Blueprint generation state
  const [customPrompt, setCustomPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "4:3" | "1:1" | "3:2">("16:9");
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blueprintSource, setBlueprintSource] = useState<string | null>(null);
  const [pngFallbackUrl, setPngFallbackUrl] = useState<string | null>(null);

  // Live SVG DOM editor state
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const svgImportRef = useRef<HTMLInputElement | null>(null);
  const [hasSvg, setHasSvg] = useState(false);
  const [layers, setLayers] = useState<SvgLayerDescriptor[]>([]);
  const [texts, setTexts] = useState<SvgTextDescriptor[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  // Load real local file preview whenever inspected node changes
  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;

    if (node.kind === "file") {
      setPreviewLoading(true);
      loadPreview(node)
        .then((res) => {
          if (!active) {
            if (res.imageUrl) URL.revokeObjectURL(res.imageUrl);
            return;
          }
          createdObjectUrl = res.imageUrl ?? null;
          setPreview(res);
        })
        .catch(() => {
          if (active) setPreview({ kind: "binary" });
        })
        .finally(() => {
          if (active) setPreviewLoading(false);
        });
    } else {
      setPreview(null);
      setPreviewLoading(false);
    }

    return () => {
      active = false;
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [node, loadPreview]);

  const getMountedSvg = useCallback((): SVGSVGElement | null => {
    return svgHostRef.current?.querySelector("svg") ?? null;
  }, []);

  const refreshEditorIndex = useCallback(() => {
    const svg = getMountedSvg();
    if (!svg) {
      setLayers([]);
      setTexts([]);
      setHasSvg(false);
      return;
    }
    const { layers: nextLayers, texts: nextTexts } = normalizeAndIndexSvg(svg);
    setLayers(nextLayers);
    setTexts(nextTexts);
    setHasSvg(true);
    setSelectedLayerId((prev) =>
      prev && nextLayers.some((l) => l.id === prev) ? prev : nextLayers[0]?.id ?? null
    );
  }, [getMountedSvg]);

  const mountSanitizedSvg = useCallback(
    (rawSvg: string, sourceLabel: string) => {
      const clean = sanitizeSvgMarkup(rawSvg);
      const host = svgHostRef.current;
      if (!host) return;
      host.innerHTML = clean;
      const svg = host.querySelector("svg");
      if (!svg) {
        setErrorMsg("The returned graphic did not contain a valid SVG root element.");
        setHasSvg(false);
        return;
      }
      setBlueprintSource(sourceLabel);
      setZoom(1);
      refreshEditorIndex();
    },
    [refreshEditorIndex]
  );

  const cancelGeneration = useCallback(() => {
    generateAbortRef.current?.abort();
    generateAbortRef.current = null;
    setGenerating(false);
  }, []);

  // Abort any in-flight generation when the modal unmounts (close or node change re-key)
  useEffect(() => {
    return () => {
      generateAbortRef.current?.abort();
      generateAbortRef.current = null;
    };
  }, []);

  // Generate layered SVG using Nano Banana 3 on the server
  const handleGenerateAiBlueprint = async () => {
    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;

    setGenerating(true);
    setErrorMsg(null);
    setPngFallbackUrl(null);

    try {
      let childrenSummary: string[] = [];
      let codeExcerpt = "";

      if (node.kind === "directory") {
        const dir = node as DirectoryNode;
        childrenSummary = [
          ...dir.directories.slice(0, 8).map((d) => `${d.name}/ (${d.totalFileCount} files)`),
          ...dir.files.slice(0, 10).map((f) => `${f.name} (${formatBytes(f.size)})`),
        ];
      } else if (preview?.kind === "text" && preview.textContent) {
        codeExcerpt = preview.textContent.slice(0, 500);
      }

      const response = await fetch("/api/blueprint/svg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          nodeType: node.kind,
          name: node.name,
          relativePath: node.relativePath,
          totalSize: node.kind === "directory" ? node.totalSize : node.size,
          fileCount: node.kind === "directory" ? node.totalFileCount : 1,
          dirCount: node.kind === "directory" ? node.totalDirCount : 0,
          category: node.kind === "file" ? node.category : "directory",
          extension: node.kind === "file" ? node.extension : undefined,
          childrenSummary,
          codeExcerpt,
          customPrompt: customPrompt.trim() || undefined,
          aspectRatio,
        }),
      });

      const payload = (await response.json()) as {
        svg?: string;
        previewDataUrl?: string;
        error?: string;
      };

      if (controller.signal.aborted) return;

      if (!response.ok) {
        if (payload.previewDataUrl) setPngFallbackUrl(payload.previewDataUrl);
        setErrorMsg(
          payload.error || `Blueprint generation failed (HTTP ${response.status}).`
        );
        return;
      }

      if (payload.previewDataUrl) {
        setPngFallbackUrl(payload.previewDataUrl);
      }

      if (payload.svg) {
        mountSanitizedSvg(payload.svg, "Nano Banana 3 Layered SVG");
      } else {
        setErrorMsg("No editable SVG layers were returned for this request.");
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Network error contacting the blueprint server."
      );
    } finally {
      // Only the most recent request owns the loading flag
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
        setGenerating(false);
      }
    }
  };

  // Build deterministic local architectural schematic SVG from real local folder/file metadata
  const handleBuildLocalSchematic = () => {
    cancelGeneration();
    setErrorMsg(null);
    setPngFallbackUrl(null);
    const localSvg = buildLocalArchitecturalBlueprintSvg(node);
    mountSanitizedSvg(localSvg, "Local Architectural Schematic");
  };

  // Import user's own SVG into the layer editor
  const handleImportSvgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      cancelGeneration();
      setErrorMsg(null);
      mountSanitizedSvg(text, `Imported · ${file.name}`);
    } catch {
      setErrorMsg("Could not read the selected SVG file.");
    }
  };

  // Layer operations directly on the mounted sanitized SVG DOM
  const toggleLayerVisibility = (layerId: string) => {
    const svg = getMountedSvg();
    if (!svg) return;
    const group = svg.querySelector(`g[id="${CSS.escape(layerId)}"]`) as SVGGElement | null;
    if (!group) return;
    const currentlyHidden =
      group.style.display === "none" || group.getAttribute("display") === "none";
    if (currentlyHidden) {
      group.style.display = "";
      group.removeAttribute("display");
    } else {
      group.style.display = "none";
      group.setAttribute("display", "none");
    }
    refreshEditorIndex();
  };

  const reorderLayer = (layerId: string, direction: "forward" | "backward") => {
    const svg = getMountedSvg();
    if (!svg) return;
    const groups = Array.from(svg.children).filter(
      (el): el is SVGGElement => el.tagName.toLowerCase() === "g"
    );
    const idx = groups.findIndex((g) => g.getAttribute("id") === layerId);
    if (idx === -1) return;

    // In SVG paint order, later siblings render on top (forward)
    if (direction === "forward" && idx < groups.length - 1) {
      const target = groups[idx];
      const next = groups[idx + 1];
      svg.insertBefore(next, target);
      refreshEditorIndex();
    } else if (direction === "backward" && idx > 0) {
      const target = groups[idx];
      const prev = groups[idx - 1];
      svg.insertBefore(target, prev);
      refreshEditorIndex();
    }
  };

  const updateLayerOpacity = (layerId: string, opacity: number) => {
    const svg = getMountedSvg();
    if (!svg) return;
    const group = svg.querySelector(`g[id="${CSS.escape(layerId)}"]`) as SVGGElement | null;
    if (!group) return;
    group.setAttribute("opacity", opacity.toFixed(2));
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, opacity } : l))
    );
  };

  const restyleLayerColor = (layerId: string, attr: "fill" | "stroke", hex: string) => {
    const svg = getMountedSvg();
    if (!svg) return;
    const group = svg.querySelector(`g[id="${CSS.escape(layerId)}"]`) as SVGGElement | null;
    if (!group) return;

    const shapes = group.querySelectorAll(
      "path, rect, circle, ellipse, polygon, polyline, line"
    );
    let updatedAny = false;
    shapes.forEach((shape) => {
      const current = shape.getAttribute(attr);
      if (attr === "fill") {
        if (current && current !== "none" && current !== "transparent") {
          shape.setAttribute("fill", hex);
          updatedAny = true;
        }
      } else {
        if (current && current !== "none" && current !== "transparent") {
          shape.setAttribute("stroke", hex);
          updatedAny = true;
        }
      }
    });

    if (!updatedAny) {
      group.setAttribute(attr, hex);
    }

    setLayers((prev) =>
      prev.map((l) =>
        l.id === layerId
          ? attr === "fill"
            ? { ...l, fillColor: hex }
            : { ...l, strokeColor: hex }
          : l
      )
    );
  };

  const updateTextContent = (textId: string, nextValue: string) => {
    const svg = getMountedSvg();
    if (!svg) return;
    const el = svg.querySelector(`text[id="${CSS.escape(textId)}"]`) as SVGTextElement | null;
    if (!el) return;
    el.textContent = nextValue;
    setTexts((prev) =>
      prev.map((t) => (t.id === textId ? { ...t, content: nextValue } : t))
    );
  };

  const updateTextColor = (textId: string, hex: string) => {
    const svg = getMountedSvg();
    if (!svg) return;
    const el = svg.querySelector(`text[id="${CSS.escape(textId)}"]`) as SVGTextElement | null;
    if (!el) return;
    el.setAttribute("fill", hex);
    setTexts((prev) =>
      prev.map((t) => (t.id === textId ? { ...t, fill: hex } : t))
    );
  };

  const handleExportSvg = () => {
    const svg = getMountedSvg();
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const serializer = new XMLSerializer();
    const serialized = serializer.serializeToString(clone);
    const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = node.name.replace(/[^a-zA-Z0-9._-]+/g, "_");
    a.href = url;
    a.download = `${safeName}_blueprint.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Display layers in top-to-bottom paint order (front-most at top of list)
  const displayLayers = [...layers].reverse();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-6"
      style={{ backgroundColor: "var(--ui-backdrop)" }}
      role="dialog"
      aria-modal="true"
      aria-label={`Inspector and Blueprint Studio for ${node.name}`}
    >
      <div className="flex h-[min(860px,92vh)] w-[min(1220px,96vw)] flex-col overflow-hidden rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--ui-border-subtle)] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              {node.kind === "directory" ? (
                <Folder className="h-4 w-4 shrink-0 text-[var(--ui-accent)]" />
              ) : (
                <FileCode2 className="h-4 w-4 shrink-0 text-[var(--ui-accent)]" />
              )}
              <h2 className="truncate text-base font-semibold text-[var(--ui-text)]">
                {node.name}
              </h2>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--ui-text-muted)] tabular-nums">
              <span className="truncate">{node.relativePath}</span>
              <span aria-hidden="true">·</span>
              <span>
                {node.kind === "directory"
                  ? `${node.totalFileCount} files · ${node.totalDirCount} folders · ${formatBytes(node.totalSize)}`
                  : `${CATEGORY_META[node.category].label} · ${formatBytes(node.size)}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {onToggleBookmark && (
              <button
                type="button"
                onClick={onToggleBookmark}
                aria-pressed={isBookmarked}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  isBookmarked
                    ? "border-[var(--ui-bookmark-border)] bg-[var(--ui-bookmark-bg)] text-[var(--ui-bookmark-text)] hover:bg-[var(--ui-bookmark-hover)]"
                    : "border-[var(--ui-border-strong)] bg-[var(--ui-surface)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)] hover:text-[var(--ui-text)]"
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 ${
                    isBookmarked
                      ? "fill-[var(--ui-bookmark-icon-fill)] text-[var(--ui-bookmark-icon-stroke)]"
                      : ""
                  }`}
                />
                {isBookmarked ? "Bookmarked" : "Bookmark"}
              </button>
            )}

            {/* Functional tab switcher */}
            <div className="flex items-center gap-1 rounded-lg bg-[var(--ui-surface-muted)] p-1">
              <button
                type="button"
                onClick={() => setActiveTab("inspect")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === "inspect"
                    ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                    : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                }`}
              >
                Inspect
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("blueprint")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === "blueprint"
                    ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs"
                    : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
                }`}
              >
                Layered Blueprint
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close studio"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--ui-border-subtle)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)] hover:text-[var(--ui-text)] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tab 1: Real Local Node Inspector */}
        {activeTab === "inspect" && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-6">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--ui-text)]">
                    Node Specifications
                  </h3>
                  <dl className="mt-3 divide-y divide-[var(--ui-border-divider)] border-y border-[var(--ui-border-divider)] text-sm">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--ui-text-muted)]">Kind</dt>
                      <dd className="font-medium text-[var(--ui-text)] capitalize">{node.kind}</dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--ui-text-muted)]">
                        {node.kind === "directory" ? "Total Size" : "File Size"}
                      </dt>
                      <dd className="font-mono text-xs text-[var(--ui-text)] tabular-nums">
                        {formatBytes(node.kind === "directory" ? node.totalSize : node.size)}
                      </dd>
                    </div>
                    {node.kind === "directory" ? (
                      <>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[var(--ui-text-muted)]">Direct Files</dt>
                          <dd className="font-mono text-xs text-[var(--ui-text)] tabular-nums">
                            {directFileCount(node)} ({formatBytes(node.directSize)})
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[var(--ui-text-muted)]">Subdirectories</dt>
                          <dd className="font-mono text-xs text-[var(--ui-text)] tabular-nums">
                            {directDirCount(node)} direct · {node.totalDirCount} nested
                          </dd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[var(--ui-text-muted)]">Category</dt>
                          <dd className="flex items-center gap-2 text-xs font-medium text-[var(--ui-text)]">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-xs"
                              style={{ backgroundColor: CATEGORY_META[node.category].hex }}
                            />
                            {CATEGORY_META[node.category].label}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[var(--ui-text-muted)]">Extension</dt>
                          <dd className="font-mono text-xs text-[var(--ui-text)]">
                            .{node.extension}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[var(--ui-text-muted)]">Last Modified</dt>
                          <dd className="font-mono text-xs text-[var(--ui-text)] tabular-nums">
                            {formatDate(node.lastModified)}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("blueprint")}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--ui-accent)] px-4 py-2.5 text-xs font-medium text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] transition-colors"
                  >
                    <Layers className="h-4 w-4" />
                    Open Layered Blueprint Studio
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7">
                {node.kind === "directory" ? (
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ui-text)]">
                      Direct Contents ({directDirCount(node) + directFileCount(node)})
                    </h3>
                    <div className="mt-3 max-h-[540px] divide-y divide-[var(--ui-border-divider)] overflow-y-auto rounded-lg border border-[var(--ui-border-subtle)]">
                      {node.directories.map((dir) => (
                        <button
                          key={dir.id}
                          type="button"
                          onClick={() => onSelectChildNode?.(dir.id)}
                          className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-[var(--ui-surface-subtle)] transition-colors"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-[var(--ui-text)]">
                            <Folder className="h-4 w-4 shrink-0 text-[var(--ui-accent)]" />
                            <span className="truncate">{dir.name}/</span>
                          </span>
                          <span className="shrink-0 font-mono text-xs text-[var(--ui-text-muted)] tabular-nums">
                            {dir.totalFileCount} files · {formatBytes(dir.totalSize)}
                          </span>
                        </button>
                      ))}
                      {node.files.map((file) => (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() => onSelectChildNode?.(file.id)}
                          className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-[var(--ui-surface-subtle)] transition-colors"
                        >
                          <span className="flex min-w-0 items-center gap-2.5 text-sm text-[var(--ui-text-body)]">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-xs"
                              style={{ backgroundColor: CATEGORY_META[file.category].hex }}
                            />
                            <span className="truncate">{file.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-xs text-[var(--ui-text-muted)] tabular-nums">
                            {formatBytes(file.size)}
                          </span>
                        </button>
                      ))}
                      {node.drive &&
                        (directDirCount(node) > node.directories.length ||
                          directFileCount(node) > node.files.length) && (
                          <div className="px-4 py-3 text-xs text-[var(--ui-text-muted)]">
                            Showing the largest items. Open this folder in the 3D view to see more.
                          </div>
                        )}
                      {directDirCount(node) + directFileCount(node) === 0 && (
                        <div className="px-4 py-8 text-center text-sm text-[var(--ui-text-muted)]">
                          This directory contains no files.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ui-text)]">
                      Local File Preview
                    </h3>
                    <div className="mt-3 overflow-hidden rounded-lg border border-[var(--ui-border-subtle)] bg-[var(--ui-surface-subtle)]">
                      {previewLoading && (
                        <div className="flex h-72 items-center justify-center gap-2 text-sm text-[var(--ui-text-muted)]">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Reading local file…
                        </div>
                      )}
                      {!previewLoading && preview?.kind === "image" && preview.imageUrl && (
                        <div className="flex max-h-[520px] items-center justify-center p-4">
                          <img
                            src={preview.imageUrl}
                            alt={`Preview of ${node.name}`}
                            referrerPolicy="no-referrer"
                            className="max-h-[480px] max-w-full rounded object-contain"
                          />
                        </div>
                      )}
                      {!previewLoading && preview?.kind === "text" && (
                        <div>
                          <pre className="max-h-[500px] overflow-auto p-4 font-mono text-xs leading-relaxed text-[var(--ui-text-body)]">
                            {preview.textContent || "(Empty file)"}
                          </pre>
                          {preview.truncated && (
                            <div className="border-t border-[var(--ui-border-subtle)] bg-[var(--ui-surface)] px-4 py-2 text-xs text-[var(--ui-text-muted)]">
                              Showing first 32 KB of {formatBytes(preview.size ?? node.size)}.
                            </div>
                          )}
                        </div>
                      )}
                      {!previewLoading && preview?.kind === "binary" && (
                        <div className="flex h-64 flex-col items-center justify-center px-6 text-center">
                          <p className="text-sm font-medium text-[var(--ui-text)]">
                            {preview.message ?? "Binary file preview not available"}
                          </p>
                          <p className="mt-1 text-xs text-[var(--ui-text-muted)]">
                            You can still generate an editable architectural blueprint for this file.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Editable Layered SVG Blueprint Studio.
            Kept mounted (hidden when inactive) so the imperatively-mounted
            SVG DOM survives tab switches. */}
          <div
            className={`min-h-0 flex-1 flex-col ${activeTab === "blueprint" ? "flex" : "hidden"}`}
          >
            {/* Generation Controls Toolbar */}
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--ui-border-subtle)] bg-[var(--ui-surface-subtle)] px-6 py-3">
              <input
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder={`Optional direction for ${node.name} blueprint (e.g. isometric exploded view, dependency map)…`}
                className="min-w-[240px] flex-1 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-3 py-2 text-xs text-[var(--ui-text)] placeholder:text-[var(--ui-text-faint)] focus:border-[var(--ui-accent)] focus:outline-none"
              />

              <select
                aria-label="Blueprint aspect ratio"
                value={aspectRatio}
                onChange={(e) =>
                  setAspectRatio(e.target.value as "16:9" | "4:3" | "1:1" | "3:2")
                }
                className="rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-2.5 py-2 text-xs font-medium text-[var(--ui-text)] focus:border-[var(--ui-accent)] focus:outline-none"
              >
                <option value="16:9">16:9 Wide</option>
                <option value="4:3">4:3 Sheet</option>
                <option value="3:2">3:2 Draft</option>
                <option value="1:1">1:1 Square</option>
              </select>

              <button
                type="button"
                disabled={generating}
                onClick={handleGenerateAiBlueprint}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-3.5 py-2 text-xs font-medium text-[var(--ui-accent-fg)] whitespace-nowrap hover:bg-[var(--ui-accent-hover)] disabled:opacity-60 transition-colors"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating ? "Generating Layers…" : "Generate with Nano Banana 3"}
              </button>

              <button
                type="button"
                onClick={handleBuildLocalSchematic}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-3 py-2 text-xs font-medium text-[var(--ui-text)] whitespace-nowrap hover:bg-[var(--ui-surface-hover)] transition-colors"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--ui-accent)]" />
                Local Schematic
              </button>

              <button
                type="button"
                onClick={() => svgImportRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-3 py-2 text-xs font-medium text-[var(--ui-text-secondary)] whitespace-nowrap hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)] transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                Import SVG
              </button>
              <input
                ref={svgImportRef}
                type="file"
                accept=".svg,image/svg+xml"
                className="hidden"
                onChange={handleImportSvgFile}
              />
            </div>

            {errorMsg && (
              <div className="flex items-center justify-between gap-4 border-b border-[var(--ui-error-border)] bg-[var(--ui-error-bg)] px-6 py-2.5 text-xs text-[var(--ui-error-text)]">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={handleBuildLocalSchematic}
                  className="shrink-0 font-medium underline hover:opacity-80"
                >
                  Use Local Schematic Instead
                </button>
              </div>
            )}

            {/* Split Editor Canvas + Layer/Text Controls */}
            <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
              {/* Interactive SVG Canvas */}
              <div className="relative flex min-h-[320px] flex-col bg-[var(--ui-surface-muted)] lg:col-span-8">
                {/* Canvas Utility Strip */}
                <div className="flex items-center justify-between border-b border-[var(--ui-border-subtle)] bg-[var(--ui-surface)] px-4 py-2 text-xs">
                  <span className="truncate font-mono text-[11px] text-[var(--ui-text-muted)]">
                    {blueprintSource
                      ? `${blueprintSource} · ${layers.length} layers · ${texts.length} text nodes`
                      : "Generate or load an SVG to edit layers live"}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                      aria-label="Zoom out"
                      className="rounded border border-[var(--ui-border-subtle)] p-1 text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)] disabled:opacity-40"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-11 text-center font-mono text-[11px] text-[var(--ui-text)] tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                      aria-label="Zoom in"
                      className="rounded border border-[var(--ui-border-subtle)] p-1 text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)] disabled:opacity-40"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={() => setZoom(1)}
                      aria-label="Reset zoom"
                      className="rounded border border-[var(--ui-border-subtle)] p-1 text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)] disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>

                    <div className="mx-1 h-4 w-px bg-[var(--ui-border-subtle)]" />

                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={handleExportSvg}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--ui-contrast-btn-bg)] px-2.5 py-1 text-xs font-medium text-[var(--ui-contrast-btn-fg)] hover:bg-[var(--ui-contrast-btn-hover)] disabled:opacity-40 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export .svg
                    </button>
                  </div>
                </div>

                {/* Live Sanitized SVG Stage */}
                <div className="relative flex flex-1 items-center justify-center overflow-auto p-6">
                  <div
                    ref={svgHostRef}
                    className={`transition-transform duration-150 ${
                      hasSvg
                        ? "w-full max-w-[920px] rounded-lg border border-[var(--ui-border-strong)] bg-white shadow-sm"
                        : "hidden"
                    }`}
                    style={{
                      transform: `scale(${zoom})`,
                      transformOrigin: "center center",
                    }}
                  />

                  {!hasSvg && !generating && (
                    <div className="max-w-md rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-6 text-center shadow-xs">
                      <Layers className="mx-auto h-7 w-7 text-[var(--ui-accent)]" />
                      <h3 className="mt-3 text-sm font-semibold text-[var(--ui-text)]">
                        Editable Layered SVG Studio
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--ui-text-muted)]">
                        Generate a multi-layer architectural SVG for{" "}
                        <span className="font-medium text-[var(--ui-text)]">{node.name}</span>{" "}
                        using Nano Banana 3, or build an instant local schematic from its real structure to toggle layers, reorder stacks, edit labels live, and export .svg.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={handleGenerateAiBlueprint}
                          className="rounded-lg bg-[var(--ui-accent)] px-3.5 py-2 text-xs font-medium text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] transition-colors"
                        >
                          Generate with Nano Banana 3
                        </button>
                        <button
                          type="button"
                          onClick={handleBuildLocalSchematic}
                          className="rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-3.5 py-2 text-xs font-medium text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] transition-colors"
                        >
                          Build Local Schematic
                        </button>
                      </div>
                    </div>
                  )}

                  {generating && (
                    <div className="flex flex-col items-center gap-3 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] px-8 py-6 text-center shadow-xs">
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--ui-accent)]" />
                      <p className="text-sm font-medium text-[var(--ui-text)]">
                        Drafting layered SVG with Nano Banana 3…
                      </p>
                      <p className="text-xs text-[var(--ui-text-muted)]">
                        Separating semantic vector groups and editable text annotations.
                      </p>
                    </div>
                  )}

                  {!hasSvg && !generating && pngFallbackUrl && (
                    <div className="mt-4 max-w-lg rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-3">
                      <img
                        src={pngFallbackUrl}
                        alt="Generated blueprint raster preview"
                        referrerPolicy="no-referrer"
                        className="max-h-64 w-full rounded object-contain"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Right Panel: <g> Layer Stack & Live <text> Editor */}
              <div className="flex min-h-0 flex-col border-t border-[var(--ui-border-subtle)] bg-[var(--ui-surface)] lg:col-span-4 lg:border-t-0 lg:border-l">
                <div className="flex items-center gap-1 border-b border-[var(--ui-border-subtle)] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setEditorSubTab("layers")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      editorSubTab === "layers"
                        ? "bg-[var(--ui-accent-soft-bg)] text-[var(--ui-accent-soft-text)]"
                        : "text-[var(--ui-text-muted)] hover:bg-[var(--ui-surface-subtle)] hover:text-[var(--ui-text)]"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Layers ({layers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorSubTab("text")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      editorSubTab === "text"
                        ? "bg-[var(--ui-accent-soft-bg)] text-[var(--ui-accent-soft-text)]"
                        : "text-[var(--ui-text-muted)] hover:bg-[var(--ui-surface-subtle)] hover:text-[var(--ui-text)]"
                    }`}
                  >
                    <Type className="h-3.5 w-3.5" />
                    Text ({texts.length})
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  {!hasSvg ? (
                    <p className="py-10 text-center text-xs text-[var(--ui-text-subtle)]">
                      Layer controls and live text fields appear here once a blueprint is loaded.
                    </p>
                  ) : editorSubTab === "layers" ? (
                    <div className="space-y-2.5">
                      {displayLayers.map((layer, displayIdx) => {
                        const isSelected = selectedLayerId === layer.id;
                        const canMoveForward = displayIdx > 0;
                        const canMoveBackward = displayIdx < displayLayers.length - 1;

                        return (
                          <div
                            key={layer.id}
                            className={`rounded-lg border p-3 transition-colors ${
                              isSelected
                                ? "border-[var(--ui-accent)] bg-[var(--ui-accent-selected-bg)]"
                                : "border-[var(--ui-border-subtle)] bg-[var(--ui-surface)] hover:border-[var(--ui-border-strong)]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedLayerId(layer.id)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate text-xs font-semibold text-[var(--ui-text)]">
                                  {layer.label}
                                </div>
                                <div className="font-mono text-[11px] text-[var(--ui-text-subtle)] tabular-nums">
                                  #{layer.domId} · {layer.elementCount} items
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={!canMoveForward}
                                  onClick={() => reorderLayer(layer.id, "forward")}
                                  title="Bring layer forward"
                                  className="rounded p-1 text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] disabled:opacity-30"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={!canMoveBackward}
                                  onClick={() => reorderLayer(layer.id, "backward")}
                                  title="Send layer backward"
                                  className="rounded p-1 text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] disabled:opacity-30"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleLayerVisibility(layer.id)}
                                  title={layer.visible ? "Hide layer" : "Show layer"}
                                  className={`rounded p-1 transition-colors ${
                                    layer.visible
                                      ? "text-[var(--ui-text)] hover:bg-[var(--ui-surface-hover)]"
                                      : "text-[var(--ui-text-faint)] hover:bg-[var(--ui-surface-hover)]"
                                  }`}
                                >
                                  {layer.visible ? (
                                    <Eye className="h-3.5 w-3.5" />
                                  ) : (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {isSelected && (
                              <div className="mt-3 space-y-3 border-t border-[var(--ui-border-subtle)] pt-3">
                                {/* Opacity */}
                                <div>
                                  <div className="flex items-center justify-between text-[11px] text-[var(--ui-text-muted)]">
                                    <span>Opacity</span>
                                    <span className="font-mono tabular-nums">
                                      {Math.round(layer.opacity * 100)}%
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={layer.opacity}
                                    onChange={(e) =>
                                      updateLayerOpacity(layer.id, parseFloat(e.target.value))
                                    }
                                    className="mt-1 w-full accent-[var(--ui-accent)]"
                                  />
                                </div>

                                {/* Fill & Stroke Color Restyling */}
                                <div className="grid grid-cols-2 gap-3">
                                  <label className="block">
                                    <span className="text-[11px] text-[var(--ui-text-muted)]">Fill Color</span>
                                    <div className="mt-1 flex items-center gap-1.5">
                                      <input
                                        type="color"
                                        value={layer.fillColor}
                                        onChange={(e) =>
                                          restyleLayerColor(layer.id, "fill", e.target.value)
                                        }
                                        className="h-7 w-7 cursor-pointer rounded border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] p-0.5"
                                      />
                                      <span className="font-mono text-[11px] text-[var(--ui-text-secondary)]">
                                        {layer.fillColor.toUpperCase()}
                                      </span>
                                    </div>
                                  </label>

                                  <label className="block">
                                    <span className="text-[11px] text-[var(--ui-text-muted)]">Stroke Color</span>
                                    <div className="mt-1 flex items-center gap-1.5">
                                      <input
                                        type="color"
                                        value={layer.strokeColor}
                                        onChange={(e) =>
                                          restyleLayerColor(layer.id, "stroke", e.target.value)
                                        }
                                        className="h-7 w-7 cursor-pointer rounded border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] p-0.5"
                                      />
                                      <span className="font-mono text-[11px] text-[var(--ui-text-secondary)]">
                                        {layer.strokeColor.toUpperCase()}
                                      </span>
                                    </div>
                                  </label>
                                </div>

                                {/* Architectural quick swatches for fill */}
                                <div className="flex items-center gap-1.5">
                                  {SWATCH_PALETTE.map((hex) => (
                                    <button
                                      key={hex}
                                      type="button"
                                      title={`Apply fill ${hex}`}
                                      onClick={() => restyleLayerColor(layer.id, "fill", hex)}
                                      className="h-5 w-5 rounded border border-[var(--ui-border-strong)] transition-transform hover:scale-110"
                                      style={{ backgroundColor: hex }}
                                    />
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {texts.length === 0 ? (
                        <p className="py-8 text-center text-xs text-[var(--ui-text-subtle)]">
                          No editable &lt;text&gt; nodes were detected in this SVG.
                        </p>
                      ) : (
                        texts.map((t) => (
                          <div
                            key={t.id}
                            className="rounded-lg border border-[var(--ui-border-subtle)] p-2.5"
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[11px] text-[var(--ui-text-subtle)]">
                                {t.layerLabel}
                              </span>
                              <input
                                type="color"
                                aria-label={`Text color for ${t.content || t.id}`}
                                value={t.fill}
                                onChange={(e) => updateTextColor(t.id, e.target.value)}
                                className="h-5 w-6 cursor-pointer rounded border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] p-0.5"
                              />
                            </div>
                            <input
                              type="text"
                              value={t.content}
                              onChange={(e) => updateTextContent(t.id, e.target.value)}
                              className="w-full rounded border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-2.5 py-1.5 text-xs text-[var(--ui-text)] focus:border-[var(--ui-accent)] focus:outline-none"
                            />
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
      </div>
    </div>
  );
}
