import DOMPurify from "dompurify";
import { CATEGORY_META, formatBytes } from "./fsParser";
import type {
  DirectoryNode,
  FSNode,
  SvgLayerDescriptor,
  SvgTextDescriptor,
} from "../types/fs";

export function sanitizeSvgMarkup(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true },
    ADD_ATTR: ["data-layer-label", "viewBox", "preserveAspectRatio"],
  });
}

function normalizeColor(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

function getFirstShapeColor(
  group: SVGGElement,
  attr: "fill" | "stroke",
  fallback: string
): string {
  const own = group.getAttribute(attr);
  if (own && own !== "none" && own !== "transparent") {
    return normalizeColor(own, fallback);
  }
  const shapes = group.querySelectorAll("path, rect, circle, ellipse, polygon, polyline, line");
  for (let i = 0; i < shapes.length; i++) {
    const val = shapes[i].getAttribute(attr);
    if (val && val !== "none" && val !== "transparent") {
      return normalizeColor(val, fallback);
    }
  }
  return fallback;
}

/** Returns `candidate` if unused, otherwise the first free `candidate-2`, `candidate-3`, ... */
function uniqueId(candidate: string, used: Set<string>): string {
  let id = candidate;
  let n = 2;
  while (used.has(id)) {
    id = `${candidate}-${n++}`;
  }
  used.add(id);
  return id;
}

export function normalizeAndIndexSvg(svgElement: SVGSVGElement): {
  layers: SvgLayerDescriptor[];
  texts: SvgTextDescriptor[];
} {
  // Ensure viewBox exists for crisp scaling
  if (!svgElement.getAttribute("viewBox")) {
    const w = parseFloat(svgElement.getAttribute("width") || "1200") || 1200;
    const h = parseFloat(svgElement.getAttribute("height") || "675") || 675;
    svgElement.setAttribute("viewBox", `0 0 ${w} ${h}`);
  }
  svgElement.setAttribute("width", "100%");
  svgElement.setAttribute("height", "100%");

  // Collect direct child <g> layers; if SVG has flat top-level elements without <g>, wrap them into a primary layer
  let topGroups = Array.from(svgElement.children).filter(
    (el): el is SVGGElement => el.tagName.toLowerCase() === "g"
  );

  if (topGroups.length === 0) {
    const wrapper = document.createElementNS("http://www.w3.org/2000/svg", "g");
    wrapper.setAttribute("id", "layer-primary");
    wrapper.setAttribute("data-layer-label", "Primary Artwork");
    const movable = Array.from(svgElement.children).filter(
      (el) => !["defs", "title", "desc", "style"].includes(el.tagName.toLowerCase())
    );
    movable.forEach((child) => wrapper.appendChild(child));
    svgElement.appendChild(wrapper);
    topGroups = [wrapper];
  }

  // Layer and text IDs are used as lookup keys (getElementById / React keys), so they
  // must be unique even if the source SVG repeats or omits them.
  const usedIds = new Set<string>();
  const layers: SvgLayerDescriptor[] = topGroups.map((group, index) => {
    const existingId = uniqueId(group.getAttribute("id") || `layer-${index + 1}`, usedIds);
    group.setAttribute("id", existingId);

    const rawLabel =
      group.getAttribute("data-layer-label") ||
      group.getAttribute("inkscape:label") ||
      existingId.replace(/[-_]+/g, " ");
    const label = rawLabel.replace(/\b\w/g, (c) => c.toUpperCase());

    const displayStyle = group.style.display;
    const attrDisplay = group.getAttribute("display");
    const visible = displayStyle !== "none" && attrDisplay !== "none";

    const opacityRaw = group.getAttribute("opacity") || group.style.opacity;
    const opacity = opacityRaw ? Math.max(0, Math.min(1, parseFloat(opacityRaw))) : 1;

    return {
      id: existingId,
      domId: existingId,
      label,
      visible,
      opacity: Number.isFinite(opacity) ? opacity : 1,
      fillColor: getFirstShapeColor(group, "fill", "#2563EB"),
      strokeColor: getFirstShapeColor(group, "stroke", "#0F172A"),
      elementCount: group.querySelectorAll("*").length,
    };
  });

  // Extract all <text> nodes for live editing
  const textEls = Array.from(svgElement.querySelectorAll("text"));
  const texts: SvgTextDescriptor[] = textEls.map((el, idx) => {
    const textId = uniqueId(el.getAttribute("id") || `svg-text-${idx + 1}`, usedIds);
    el.setAttribute("id", textId);
    const parentGroup = el.closest("g");
    const layerLabel =
      parentGroup?.getAttribute("data-layer-label") ||
      parentGroup?.getAttribute("id") ||
      "Root";
    const fill = normalizeColor(el.getAttribute("fill"), "#0F172A");

    return {
      index: idx,
      id: textId,
      layerLabel,
      content: (el.textContent || "").trim(),
      fill,
    };
  });

  return { layers, texts };
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Deterministic local architectural SVG blueprint generator.
 * Produces a cleanly layered SVG from the selected local directory or file's real data,
 * so users can immediately inspect, toggle/reorder <g> layers, edit <text>, restyle colors,
 * and export .svg even without a paid Gemini API key configured.
 */
export function buildLocalArchitecturalBlueprintSvg(node: FSNode): string {
  const title = escapeXml(node.name);
  const pathText = escapeXml(node.relativePath);
  const subtitle =
    node.kind === "directory"
      ? `${node.totalFileCount} files · ${node.totalDirCount} subdirectories · ${formatBytes(node.totalSize)}`
      : `${CATEGORY_META[node.category].label} · .${escapeXml(node.extension)} · ${formatBytes(node.size)}`;

  const gridLines: string[] = [];
  for (let x = 60; x <= 1140; x += 60) {
    gridLines.push(`<line x1="${x}" y1="40" x2="${x}" y2="635" stroke="#E2E8F0" stroke-width="1" />`);
  }
  for (let y = 40; y <= 635; y += 60) {
    gridLines.push(`<line x1="60" y1="${y}" x2="1140" y2="${y}" stroke="#E2E8F0" stroke-width="1" />`);
  }

  let modulesSvg = "";
  let connectorsSvg = "";
  let annotationsSvg = "";

  if (node.kind === "directory") {
    const dir = node as DirectoryNode;
    const subdirs = dir.directories.slice(0, 5);
    const topFiles = dir.files.slice(0, 6);

    // Central parent plinth
    modulesSvg += `
      <rect x="110" y="175" width="320" height="190" rx="8" fill="#FFFFFF" stroke="#1E293B" stroke-width="2.5" />
      <rect x="124" y="189" width="292" height="162" rx="4" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2" />
      <rect x="110" y="175" width="320" height="10" rx="4" fill="#2563EB" />
    `;

    annotationsSvg += `
      <text x="142" y="226" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="700" fill="#0F172A">${title}</text>
      <text x="142" y="252" font-family="IBM Plex Mono, monospace" font-size="13" fill="#475569">Direct files: ${dir.files.length} (${formatBytes(dir.directSize)})</text>
      <text x="142" y="274" font-family="IBM Plex Mono, monospace" font-size="13" fill="#475569">Subdirectories: ${dir.directories.length}</text>
      <text x="142" y="324" font-family="IBM Plex Mono, monospace" font-size="12" fill="#2563EB">ROOT PLINTH ELEVATION</text>
    `;

    // File monolith bar elevation inside right-lower block
    if (topFiles.length > 0) {
      const maxSize = Math.max(...topFiles.map((f) => f.size), 1);
      topFiles.forEach((f, idx) => {
        const bx = 120 + idx * 165;
        const barH = Math.max(24, Math.round((Math.log10(f.size + 10) / Math.max(Math.log10(maxSize + 10), 2)) * 96));
        const by = 560 - barH;
        const cat = CATEGORY_META[f.category];
        modulesSvg += `
          <rect x="${bx}" y="${by}" width="136" height="${barH}" rx="4" fill="${cat.hex}" stroke="#0F172A" stroke-width="1.4" />
          <rect x="${bx}" y="${by}" width="136" height="6" rx="2" fill="#E2E8F0" />
        `;
        const shortName = escapeXml(f.name.length > 16 ? `${f.name.slice(0, 14)}…` : f.name);
        annotationsSvg += `
          <text x="${bx}" y="582" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="500" fill="#0F172A">${shortName}</text>
          <text x="${bx}" y="598" font-family="IBM Plex Mono, monospace" font-size="10" fill="#64748B">${formatBytes(f.size)}</text>
        `;
      });
    } else {
      annotationsSvg += `
        <text x="120" y="520" font-family="IBM Plex Mono, monospace" font-size="13" fill="#64748B">No direct files at this level — inspect subdirectories above.</text>
      `;
    }

    // Connected subdirectory plinths on right
    if (subdirs.length > 0) {
      const startY = 165;
      const stepY = subdirs.length > 1 ? Math.min(72, 230 / subdirs.length) : 0;
      subdirs.forEach((child, idx) => {
        const cy = startY + idx * stepY;
        const midX = 515;
        connectorsSvg += `
          <path d="M 430 270 L ${midX} 270 L ${midX} ${cy + 24} L 610 ${cy + 24}" fill="none" stroke="#2563EB" stroke-width="2" />
          <circle cx="430" cy="270" r="4" fill="#2563EB" />
          <circle cx="610" cy="${cy + 24}" r="4" fill="#2563EB" />
        `;
        modulesSvg += `
          <rect x="610" y="${cy}" width="470" height="48" rx="6" fill="#FFFFFF" stroke="#475569" stroke-width="1.6" />
          <rect x="610" y="${cy}" width="8" height="48" rx="3" fill="#4D8B74" />
        `;
        const cName = escapeXml(child.name.length > 26 ? `${child.name.slice(0, 24)}…` : child.name);
        annotationsSvg += `
          <text x="632" y="${cy + 21}" font-family="Plus Jakarta Sans, sans-serif" font-size="14" font-weight="600" fill="#0F172A">${cName}/</text>
          <text x="632" y="${cy + 39}" font-family="IBM Plex Mono, monospace" font-size="11" fill="#64748B">${child.totalFileCount} files · ${formatBytes(child.totalSize)}</text>
        `;
      });
    } else {
      connectorsSvg += `<line x1="430" y1="270" x2="610" y2="270" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="6 4" />`;
      modulesSvg += `<rect x="610" y="232" width="470" height="76" rx="6" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />`;
      annotationsSvg += `<text x="636" y="275" font-family="IBM Plex Mono, monospace" font-size="13" fill="#64748B">Leaf directory plinth — no child subdirectories</text>`;
    }
  } else {
    const cat = CATEGORY_META[node.category];
    // File monolith isometric/elevation cross-section
    modulesSvg += `
      <rect x="130" y="185" width="340" height="340" rx="8" fill="#FFFFFF" stroke="#1E293B" stroke-width="2" />
      <rect x="235" y="230" width="130" height="230" rx="5" fill="${cat.hex}" stroke="#0F172A" stroke-width="2" />
      <rect x="235" y="230" width="130" height="14" rx="2" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.5" />
      <rect x="190" y="460" width="220" height="22" rx="3" fill="#CBD5E1" stroke="#475569" stroke-width="1.5" />
      <rect x="560" y="185" width="510" height="340" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.8" />
    `;
    connectorsSvg += `
      <line x1="365" y1="290" x2="560" y2="290" stroke="#2563EB" stroke-width="2" />
      <line x1="365" y1="395" x2="560" y2="395" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="5 4" />
      <circle cx="365" cy="290" r="4.5" fill="#2563EB" />
      <circle cx="560" cy="290" r="4.5" fill="#2563EB" />
    `;
    annotationsSvg += `
      <text x="592" y="232" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="700" fill="#0F172A">${title}</text>
      <text x="592" y="264" font-family="IBM Plex Mono, monospace" font-size="13" fill="#475569">Category: ${escapeXml(cat.label)}</text>
      <text x="592" y="294" font-family="IBM Plex Mono, monospace" font-size="13" fill="#0F172A">File Size: ${formatBytes(node.size)} (${node.size.toLocaleString()} bytes)</text>
      <text x="592" y="324" font-family="IBM Plex Mono, monospace" font-size="13" fill="#475569">Extension: .${escapeXml(node.extension)}</text>
      <text x="592" y="399" font-family="IBM Plex Mono, monospace" font-size="12" fill="#2563EB">MONOLITH SPEC SHEET</text>
      <text x="592" y="425" font-family="DM Sans, sans-serif" font-size="13" fill="#64748B">Toggle layers, edit labels, or restyle fills in the studio panel.</text>
    `;
  }

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" width="1200" height="675">
  <g id="layer-backdrop" data-layer-label="Drafting Sheet &amp; Grid">
    <rect x="0" y="0" width="1200" height="675" fill="#F8FAFC" />
    ${gridLines.join("\n    ")}
    <rect x="40" y="36" width="1120" height="603" rx="6" fill="none" stroke="#94A3B8" stroke-width="1.5" />
  </g>
  <g id="layer-header-band" data-layer-label="Title Block Frame">
    <rect x="64" y="56" width="1072" height="78" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
    <rect x="64" y="56" width="8" height="78" fill="#2563EB" />
  </g>
  <g id="layer-connectors" data-layer-label="Structural Bridges">
    ${connectorsSvg}
  </g>
  <g id="layer-modules" data-layer-label="Architectural Plinths &amp; Monoliths">
    ${modulesSvg}
  </g>
  <g id="layer-annotations" data-layer-label="Typography &amp; Callouts">
    <text x="90" y="88" font-family="Plus Jakarta Sans, sans-serif" font-size="22" font-weight="700" fill="#0F172A">StrataFS Blueprint — ${title}</text>
    <text x="90" y="116" font-family="IBM Plex Mono, monospace" font-size="12" fill="#475569">${pathText}  |  ${escapeXml(subtitle)}</text>
    ${annotationsSvg}
  </g>
</svg>`.trim();
}
