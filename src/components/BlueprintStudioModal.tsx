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
  formatBytes,
  formatDate,
  readLocalFilePreview,
  type LocalFilePreview,
} from "../lib/fsParser";
import {
  buildLocalArchitecturalBlueprintSvg,
  normalizeAndIndexSvg,
  sanitizeSvgMarkup,
} from "../lib/svgLayers";
import type {
  DirectoryNode,
  FSNode,
  SvgLayerDescriptor,
  SvgTextDescriptor,
} from "../types/fs";

interface BlueprintStudioModalProps {
  node: FSNode;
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
      readLocalFilePreview(node)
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
  }, [node]);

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
    // An inline style (e.g. imported `style="opacity:.3"`) would override the attribute.
    group.style.opacity = "";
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

    // Text glyphs are painted with `fill`, so restyle them with the layer too.
    const restyledTextIds = new Set<string>();
    if (attr === "fill") {
      group.querySelectorAll("text").forEach((textEl) => {
        textEl.setAttribute("fill", hex);
        textEl.querySelectorAll("tspan").forEach((span) => {
          if (span.hasAttribute("fill")) span.setAttribute("fill", hex);
        });
        const id = textEl.getAttribute("id");
        if (id) restyledTextIds.add(id);
        updatedAny = true;
      });
      if (restyledTextIds.size > 0) {
        setTexts((prev) =>
          prev.map((t) => (restyledTextIds.has(t.id) ? { ...t, fill: hex } : t))
        );
      }
    }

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
    // Keep <tspan> structure (position/style attributes) intact: write into the first
    // tspan and drop the rest, rather than flattening everything with textContent.
    const firstSpan = el.querySelector("tspan");
    if (firstSpan) {
      el.querySelectorAll("tspan").forEach((span) => {
        if (span !== firstSpan) span.remove();
      });
      Array.from(el.childNodes).forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) child.remove();
      });
      firstSpan.textContent = nextValue;
    } else {
      el.textContent = nextValue;
    }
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspector and Blueprint Studio for ${node.name}`}
    >
      <div className="flex h-[min(860px,92vh)] w-[min(1220px,96vw)] flex-col overflow-hidden rounded-xl border border-[#D4DCE7] bg-white shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E2E8F0] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              {node.kind === "directory" ? (
                <Folder className="h-4 w-4 shrink-0 text-[#2563EB]" />
              ) : (
                <FileCode2 className="h-4 w-4 shrink-0 text-[#2563EB]" />
              )}
              <h2 className="truncate text-base font-semibold text-[#0F172A]">
                {node.name}
              </h2>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[#5A6475] tabular-nums">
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
                    ? "border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]"
                    : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 ${isBookmarked ? "fill-[#F59E0B] text-[#D97706]" : ""}`}
                />
                {isBookmarked ? "Bookmarked" : "Bookmark"}
              </button>
            )}

            {/* Functional tab switcher */}
            <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
              <button
                type="button"
                onClick={() => setActiveTab("inspect")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === "inspect"
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-[#5A6475] hover:text-[#0F172A]"
                }`}
              >
                Inspect
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("blueprint")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === "blueprint"
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-[#5A6475] hover:text-[#0F172A]"
                }`}
              >
                Layered Blueprint
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close studio"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors"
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
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    Node Specifications
                  </h3>
                  <dl className="mt-3 divide-y divide-[#EEF2F6] border-y border-[#EEF2F6] text-sm">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#5A6475]">Kind</dt>
                      <dd className="font-medium text-[#0F172A] capitalize">{node.kind}</dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#5A6475]">
                        {node.kind === "directory" ? "Total Size" : "File Size"}
                      </dt>
                      <dd className="font-mono text-xs text-[#0F172A] tabular-nums">
                        {formatBytes(node.kind === "directory" ? node.totalSize : node.size)}
                      </dd>
                    </div>
                    {node.kind === "directory" ? (
                      <>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[#5A6475]">Direct Files</dt>
                          <dd className="font-mono text-xs text-[#0F172A] tabular-nums">
                            {node.files.length} ({formatBytes(node.directSize)})
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[#5A6475]">Subdirectories</dt>
                          <dd className="font-mono text-xs text-[#0F172A] tabular-nums">
                            {node.directories.length} direct · {node.totalDirCount} nested
                          </dd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[#5A6475]">Category</dt>
                          <dd className="flex items-center gap-2 text-xs font-medium text-[#0F172A]">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-xs"
                              style={{ backgroundColor: CATEGORY_META[node.category].hex }}
                            />
                            {CATEGORY_META[node.category].label}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[#5A6475]">Extension</dt>
                          <dd className="font-mono text-xs text-[#0F172A]">
                            .{node.extension}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-[#5A6475]">Last Modified</dt>
                          <dd className="font-mono text-xs text-[#0F172A] tabular-nums">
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
                    className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors"
                  >
                    <Layers className="h-4 w-4" />
                    Open Layered Blueprint Studio
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7">
                {node.kind === "directory" ? (
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Direct Contents ({node.directories.length + node.files.length})
                    </h3>
                    <div className="mt-3 max-h-[540px] divide-y divide-[#EEF2F6] overflow-y-auto rounded-lg border border-[#E2E8F0]">
                      {node.directories.map((dir) => (
                        <button
                          key={dir.id}
                          type="button"
                          onClick={() => onSelectChildNode?.(dir.id)}
                          className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-[#F8FAFC] transition-colors"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-[#0F172A]">
                            <Folder className="h-4 w-4 shrink-0 text-[#2563EB]" />
                            <span className="truncate">{dir.name}/</span>
                          </span>
                          <span className="shrink-0 font-mono text-xs text-[#5A6475] tabular-nums">
                            {dir.totalFileCount} files · {formatBytes(dir.totalSize)}
                          </span>
                        </button>
                      ))}
                      {node.files.map((file) => (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() => onSelectChildNode?.(file.id)}
                          className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-[#F8FAFC] transition-colors"
                        >
                          <span className="flex min-w-0 items-center gap-2.5 text-sm text-[#1E293B]">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-xs"
                              style={{ backgroundColor: CATEGORY_META[file.category].hex }}
                            />
                            <span className="truncate">{file.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-xs text-[#5A6475] tabular-nums">
                            {formatBytes(file.size)}
                          </span>
                        </button>
                      ))}
                      {node.directories.length === 0 && node.files.length === 0 && (
                        <div className="px-4 py-8 text-center text-sm text-[#5A6475]">
                          This directory contains no files.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Local File Preview
                    </h3>
                    <div className="mt-3 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                      {previewLoading && (
                        <div className="flex h-72 items-center justify-center gap-2 text-sm text-[#5A6475]">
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
                          <pre className="max-h-[500px] overflow-auto p-4 font-mono text-xs leading-relaxed text-[#1E293B]">
                            {preview.textContent || "(Empty file)"}
                          </pre>
                          {preview.truncated && (
                            <div className="border-t border-[#E2E8F0] bg-white px-4 py-2 text-xs text-[#5A6475]">
                              Showing first 32 KB of {formatBytes(node.size)}.
                            </div>
                          )}
                        </div>
                      )}
                      {!previewLoading && preview?.kind === "binary" && (
                        <div className="flex h-64 flex-col items-center justify-center px-6 text-center">
                          <p className="text-sm font-medium text-[#0F172A]">
                            Binary file preview not available
                          </p>
                          <p className="mt-1 text-xs text-[#5A6475]">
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
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3">
              <input
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder={`Optional direction for ${node.name} blueprint (e.g. isometric exploded view, dependency map)…`}
                className="min-w-[240px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />

              <select
                aria-label="Blueprint aspect ratio"
                value={aspectRatio}
                onChange={(e) =>
                  setAspectRatio(e.target.value as "16:9" | "4:3" | "1:1" | "3:2")
                }
                className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-medium text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] whitespace-nowrap hover:bg-[#F1F5F9] transition-colors"
              >
                <Layers className="h-3.5 w-3.5 text-[#2563EB]" />
                Local Schematic
              </button>

              <button
                type="button"
                onClick={() => svgImportRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#475569] whitespace-nowrap hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors"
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
              <div className="flex items-center justify-between gap-4 border-b border-[#FECACA] bg-[#FEF2F2] px-6 py-2.5 text-xs text-[#991B1B]">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={handleBuildLocalSchematic}
                  className="shrink-0 font-medium underline hover:text-[#7F1D1D]"
                >
                  Use Local Schematic Instead
                </button>
              </div>
            )}

            {/* Split Editor Canvas + Layer/Text Controls */}
            <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
              {/* Interactive SVG Canvas */}
              <div className="relative flex min-h-[320px] flex-col bg-[#F1F5F9] lg:col-span-8">
                {/* Canvas Utility Strip */}
                <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-white px-4 py-2 text-xs">
                  <span className="truncate font-mono text-[11px] text-[#5A6475]">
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
                      className="rounded border border-[#E2E8F0] p-1 text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-40"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-11 text-center font-mono text-[11px] text-[#0F172A] tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                      aria-label="Zoom in"
                      className="rounded border border-[#E2E8F0] p-1 text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-40"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={() => setZoom(1)}
                      aria-label="Reset zoom"
                      className="rounded border border-[#E2E8F0] p-1 text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>

                    <div className="mx-1 h-4 w-px bg-[#E2E8F0]" />

                    <button
                      type="button"
                      disabled={!hasSvg}
                      onClick={handleExportSvg}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1E293B] disabled:opacity-40 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export .svg
                    </button>
                  </div>
                </div>

                {/* Live Sanitized SVG Stage */}
                <div className="relative flex flex-1 items-center-safe justify-center-safe overflow-auto p-6">
                  <div
                    ref={svgHostRef}
                    className={
                      hasSvg
                        ? "shrink-0 rounded-lg border border-[#CBD5E1] bg-white shadow-sm"
                        : "hidden"
                    }
                    // Zoom by resizing (not transform: scale) so the scroll area grows and the
                    // top/left edges stay reachable when zoomed in.
                    style={{ width: `calc(min(100%, 920px) * ${zoom})` }}
                  />

                  {!hasSvg && !generating && (
                    <div className="max-w-md rounded-xl border border-[#D4DCE7] bg-white p-6 text-center shadow-xs">
                      <Layers className="mx-auto h-7 w-7 text-[#2563EB]" />
                      <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
                        Editable Layered SVG Studio
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#5A6475]">
                        Generate a multi-layer architectural SVG for{" "}
                        <span className="font-medium text-[#0F172A]">{node.name}</span>{" "}
                        using Nano Banana 3, or build an instant local schematic from its real structure to toggle layers, reorder stacks, edit labels live, and export .svg.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={handleGenerateAiBlueprint}
                          className="rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors"
                        >
                          Generate with Nano Banana 3
                        </button>
                        <button
                          type="button"
                          onClick={handleBuildLocalSchematic}
                          className="rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors"
                        >
                          Build Local Schematic
                        </button>
                      </div>
                    </div>
                  )}

                  {generating && (
                    <div className="flex flex-col items-center gap-3 rounded-xl border border-[#D4DCE7] bg-white px-8 py-6 text-center shadow-xs">
                      <Loader2 className="h-6 w-6 animate-spin text-[#2563EB]" />
                      <p className="text-sm font-medium text-[#0F172A]">
                        Drafting layered SVG with Nano Banana 3…
                      </p>
                      <p className="text-xs text-[#5A6475]">
                        Separating semantic vector groups and editable text annotations.
                      </p>
                    </div>
                  )}

                  {!hasSvg && !generating && pngFallbackUrl && (
                    <div className="mt-4 max-w-lg rounded-lg border border-[#D4DCE7] bg-white p-3">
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
              <div className="flex min-h-0 flex-col border-t border-[#E2E8F0] bg-white lg:col-span-4 lg:border-t-0 lg:border-l">
                <div className="flex items-center gap-1 border-b border-[#E2E8F0] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setEditorSubTab("layers")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      editorSubTab === "layers"
                        ? "bg-[#EFF6FF] text-[#1D4ED8]"
                        : "text-[#5A6475] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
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
                        ? "bg-[#EFF6FF] text-[#1D4ED8]"
                        : "text-[#5A6475] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                    }`}
                  >
                    <Type className="h-3.5 w-3.5" />
                    Text ({texts.length})
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  {!hasSvg ? (
                    <p className="py-10 text-center text-xs text-[#64748B]">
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
                                ? "border-[#2563EB] bg-[#F8FAFF]"
                                : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedLayerId(layer.id)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate text-xs font-semibold text-[#0F172A]">
                                  {layer.label}
                                </div>
                                <div className="font-mono text-[11px] text-[#64748B] tabular-nums">
                                  #{layer.domId} · {layer.elementCount} items
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={!canMoveForward}
                                  onClick={() => reorderLayer(layer.id, "forward")}
                                  title="Bring layer forward"
                                  className="rounded p-1 text-[#475569] hover:bg-[#E2E8F0]/60 disabled:opacity-30"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={!canMoveBackward}
                                  onClick={() => reorderLayer(layer.id, "backward")}
                                  title="Send layer backward"
                                  className="rounded p-1 text-[#475569] hover:bg-[#E2E8F0]/60 disabled:opacity-30"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleLayerVisibility(layer.id)}
                                  title={layer.visible ? "Hide layer" : "Show layer"}
                                  className={`rounded p-1 transition-colors ${
                                    layer.visible
                                      ? "text-[#0F172A] hover:bg-[#E2E8F0]/60"
                                      : "text-[#94A3B8] hover:bg-[#E2E8F0]/60"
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
                              <div className="mt-3 space-y-3 border-t border-[#E2E8F0] pt-3">
                                {/* Opacity */}
                                <div>
                                  <div className="flex items-center justify-between text-[11px] text-[#5A6475]">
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
                                    className="mt-1 w-full accent-[#2563EB]"
                                  />
                                </div>

                                {/* Fill & Stroke Color Restyling */}
                                <div className="grid grid-cols-2 gap-3">
                                  <label className="block">
                                    <span className="text-[11px] text-[#5A6475]">Fill Color</span>
                                    <div className="mt-1 flex items-center gap-1.5">
                                      <input
                                        type="color"
                                        value={layer.fillColor}
                                        onChange={(e) =>
                                          restyleLayerColor(layer.id, "fill", e.target.value)
                                        }
                                        className="h-7 w-7 cursor-pointer rounded border border-[#CBD5E1] bg-white p-0.5"
                                      />
                                      <span className="font-mono text-[11px] text-[#475569]">
                                        {layer.fillColor.toUpperCase()}
                                      </span>
                                    </div>
                                  </label>

                                  <label className="block">
                                    <span className="text-[11px] text-[#5A6475]">Stroke Color</span>
                                    <div className="mt-1 flex items-center gap-1.5">
                                      <input
                                        type="color"
                                        value={layer.strokeColor}
                                        onChange={(e) =>
                                          restyleLayerColor(layer.id, "stroke", e.target.value)
                                        }
                                        className="h-7 w-7 cursor-pointer rounded border border-[#CBD5E1] bg-white p-0.5"
                                      />
                                      <span className="font-mono text-[11px] text-[#475569]">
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
                                      className="h-5 w-5 rounded border border-[#CBD5E1] transition-transform hover:scale-110"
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
                        <p className="py-8 text-center text-xs text-[#64748B]">
                          No editable &lt;text&gt; nodes were detected in this SVG.
                        </p>
                      ) : (
                        texts.map((t) => (
                          <div
                            key={t.id}
                            className="rounded-lg border border-[#E2E8F0] p-2.5"
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[11px] text-[#64748B]">
                                {t.layerLabel}
                              </span>
                              <input
                                type="color"
                                aria-label={`Text color for ${t.content || t.id}`}
                                value={t.fill}
                                onChange={(e) => updateTextColor(t.id, e.target.value)}
                                className="h-5 w-6 cursor-pointer rounded border border-[#CBD5E1] bg-white p-0.5"
                              />
                            </div>
                            <input
                              type="text"
                              value={t.content}
                              onChange={(e) => updateTextContent(t.id, e.target.value)}
                              className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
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
