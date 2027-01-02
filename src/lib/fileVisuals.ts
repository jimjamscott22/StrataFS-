import type { FileCategory, FileNode } from "../types/fs";
import { CATEGORY_META } from "./fsParser";

export type FileArchetype = "tower" | "pavilion" | "folio" | "strata" | "silo";

export interface CategoryShapeSpec {
  archetype: FileArchetype;
  shapeName: string;
  baseWidthFactor: number;
  baseDepthFactor: number;
  roughness: number;
  metalness: number;
}

export interface ExtensionStyleSpec {
  hex: string;
  accentHex: string;
  typeLabel: string;
  shortTag?: string;
}

export interface FileVisualIdentity {
  archetype: FileArchetype;
  shapeName: string;
  badgeTag: string;
  typeLabel: string;
  /** Extension-level canonical hex (used in 2D badges & legends) */
  baseHex: string;
  /** Deterministically nudged per-file hex (gives neighboring files of same ext subtle tonal variation) */
  variedHex: string;
  /** Contrasting architectural band/collar accent color */
  accentHex: string;
  /** Per-file footprint width multiplier (relative to MONOLITH_SIZE) */
  widthFactor: number;
  /** Per-file footprint depth multiplier (relative to MONOLITH_SIZE) */
  depthFactor: number;
  /** Normalized 0..1 hash seed for deterministic per-file nuance */
  seed: number;
}

export const CATEGORY_SHAPE_SPECS: Record<FileCategory, CategoryShapeSpec> = {
  code: {
    archetype: "tower",
    shapeName: "Tower",
    baseWidthFactor: 0.92,
    baseDepthFactor: 0.92,
    roughness: 0.34,
    metalness: 0.2,
  },
  media: {
    archetype: "pavilion",
    shapeName: "Pavilion",
    baseWidthFactor: 1.0,
    baseDepthFactor: 1.0,
    roughness: 0.4,
    metalness: 0.12,
  },
  docs: {
    archetype: "folio",
    shapeName: "Folio",
    baseWidthFactor: 1.04,
    baseDepthFactor: 0.84,
    roughness: 0.56,
    metalness: 0.06,
  },
  data: {
    archetype: "strata",
    shapeName: "Stack",
    baseWidthFactor: 0.98,
    baseDepthFactor: 0.98,
    roughness: 0.32,
    metalness: 0.28,
  },
  other: {
    archetype: "silo",
    shapeName: "Drum",
    baseWidthFactor: 0.92,
    baseDepthFactor: 0.92,
    roughness: 0.46,
    metalness: 0.34,
  },
};

/**
 * Curated architectural color signatures per extension.
 * Harmonized within each category spectrum while making sibling extensions
 * (e.g. .ts vs .tsx vs .css vs .html vs .py vs .rs) immediately distinguishable.
 */
const EXTENSION_STYLES: Record<string, ExtensionStyleSpec> = {
  // Code family (cool architectural blues, teals, steels, indigos)
  ts: { hex: "#2F66D4", accentHex: "#60A5FA", typeLabel: "TypeScript" },
  tsx: { hex: "#2176C7", accentHex: "#38BDF8", typeLabel: "React TSX" },
  js: { hex: "#3C82B5", accentHex: "#7DD3FC", typeLabel: "JavaScript" },
  jsx: { hex: "#2986A8", accentHex: "#67E8F9", typeLabel: "React JSX" },
  mjs: { hex: "#4677B8", accentHex: "#93C5FD", typeLabel: "ES Module" },
  cjs: { hex: "#4F6DA8", accentHex: "#93C5FD", typeLabel: "CommonJS" },
  css: { hex: "#24879B", accentHex: "#5EEAD4", typeLabel: "Stylesheet" },
  scss: { hex: "#2B7A8E", accentHex: "#5EEAD4", typeLabel: "Sass Style" },
  html: { hex: "#4965B5", accentHex: "#818CF8", typeLabel: "HTML Markup" },
  htm: { hex: "#4965B5", accentHex: "#818CF8", typeLabel: "HTML Markup" },
  vue: { hex: "#2C8A7B", accentHex: "#6EE7B7", typeLabel: "Vue SFC" },
  svelte: { hex: "#3E6FB0", accentHex: "#7DD3FC", typeLabel: "Svelte" },
  py: { hex: "#2E7D96", accentHex: "#67E8F9", typeLabel: "Python" },
  rs: { hex: "#3D6A8A", accentHex: "#93C5FD", typeLabel: "Rust" },
  go: { hex: "#1F8A9C", accentHex: "#67E8F9", typeLabel: "Go" },
  java: { hex: "#4A6FA0", accentHex: "#93C5FD", typeLabel: "Java" },
  kt: { hex: "#446499", accentHex: "#93C5FD", typeLabel: "Kotlin" },
  c: { hex: "#506E96", accentHex: "#94A3B8", typeLabel: "C Source" },
  h: { hex: "#5C789E", accentHex: "#CBD5E1", typeLabel: "C Header" },
  cpp: { hex: "#3B5E8C", accentHex: "#7DD3FC", typeLabel: "C++ Source" },
  sql: { hex: "#35668F", accentHex: "#7DD3FC", typeLabel: "SQL Query" },
  sh: { hex: "#3B707D", accentHex: "#5EEAD4", typeLabel: "Shell Script" },
  bash: { hex: "#3B707D", accentHex: "#5EEAD4", typeLabel: "Bash Script" },
  glsl: { hex: "#2E6D9E", accentHex: "#38BDF8", typeLabel: "GLSL Shader" },
  wgsl: { hex: "#2B6CA3", accentHex: "#38BDF8", typeLabel: "WGSL Shader" },
  dockerfile: { hex: "#2876A8", accentHex: "#7DD3FC", typeLabel: "Dockerfile", shortTag: "DKR" },
  makefile: { hex: "#4A6585", accentHex: "#94A3B8", typeLabel: "Makefile", shortTag: "MK" },

  // Media family (terracotta, coral, rose clay, vermilion, burnt sienna)
  svg: { hex: "#D46046", accentHex: "#FDBA74", typeLabel: "SVG Vector" },
  png: { hex: "#C46A4D", accentHex: "#FDBA74", typeLabel: "PNG Image" },
  jpg: { hex: "#B95D48", accentHex: "#FCA5A5", typeLabel: "JPEG Image" },
  jpeg: { hex: "#B95D48", accentHex: "#FCA5A5", typeLabel: "JPEG Image", shortTag: "JPG" },
  webp: { hex: "#CC6E46", accentHex: "#FDE68A", typeLabel: "WebP Image" },
  gif: { hex: "#CA5D5E", accentHex: "#FDA4AF", typeLabel: "GIF Image" },
  ico: { hex: "#BA6C56", accentHex: "#FED7AA", typeLabel: "Icon Asset" },
  mp4: { hex: "#AD4D3C", accentHex: "#FCA5A5", typeLabel: "MP4 Video" },
  mov: { hex: "#A8493A", accentHex: "#FCA5A5", typeLabel: "QuickTime" },
  webm: { hex: "#B85240", accentHex: "#FDBA74", typeLabel: "WebM Video" },
  mp3: { hex: "#BF5564", accentHex: "#FDA4AF", typeLabel: "MP3 Audio" },
  wav: { hex: "#B54D5D", accentHex: "#FDA4AF", typeLabel: "WAV Audio" },
  ogg: { hex: "#C45E6C", accentHex: "#FDA4AF", typeLabel: "OGG Audio" },
  glb: { hex: "#D1763E", accentHex: "#FDE68A", typeLabel: "3D Model" },
  gltf: { hex: "#D1763E", accentHex: "#FDE68A", typeLabel: "3D Scene" },
  fig: { hex: "#C85A53", accentHex: "#FCA5A5", typeLabel: "Figma File" },

  // Documents family (botanical emerald, sage, pine, olive, eucalyptus)
  md: { hex: "#3B8668", accentHex: "#6EE7B7", typeLabel: "Markdown" },
  mdx: { hex: "#2F846B", accentHex: "#6EE7B7", typeLabel: "MDX Doc" },
  txt: { hex: "#578C79", accentHex: "#A7F3D0", typeLabel: "Plain Text" },
  pdf: { hex: "#2E745B", accentHex: "#6EE7B7", typeLabel: "PDF Document" },
  doc: { hex: "#4D8563", accentHex: "#86EFAC", typeLabel: "Document" },
  docx: { hex: "#4D8563", accentHex: "#86EFAC", typeLabel: "Document", shortTag: "DOC" },
  rst: { hex: "#5E8B6E", accentHex: "#BBF7D0", typeLabel: "reStructuredText" },
  license: { hex: "#628674", accentHex: "#A7F3D0", typeLabel: "License", shortTag: "LIC" },

  // Data & Config family (architectural gold, amber, copper, brass, ochre)
  json: { hex: "#C88B28", accentHex: "#FDE68A", typeLabel: "JSON Data" },
  jsonc: { hex: "#C28426", accentHex: "#FDE68A", typeLabel: "JSON Config", shortTag: "JSNC" },
  yaml: { hex: "#C4752B", accentHex: "#FED7AA", typeLabel: "YAML Config", shortTag: "YML" },
  yml: { hex: "#C4752B", accentHex: "#FED7AA", typeLabel: "YAML Config" },
  toml: { hex: "#B56F2E", accentHex: "#FDBA74", typeLabel: "TOML Config" },
  env: { hex: "#A87032", accentHex: "#FDE68A", typeLabel: "Environment" },
  csv: { hex: "#D19A32", accentHex: "#FEF08A", typeLabel: "CSV Table" },
  tsv: { hex: "#C99534", accentHex: "#FEF08A", typeLabel: "TSV Table" },
  xml: { hex: "#B58B2E", accentHex: "#FDE68A", typeLabel: "XML Data" },
  lock: { hex: "#9E7E46", accentHex: "#FDE68A", typeLabel: "Lockfile" },
  ini: { hex: "#AD7C38", accentHex: "#FDE68A", typeLabel: "INI Config" },
  graphql: { hex: "#BD7A30", accentHex: "#FED7AA", typeLabel: "GraphQL", shortTag: "GQL" },
  gql: { hex: "#BD7A30", accentHex: "#FED7AA", typeLabel: "GraphQL" },

  // Binaries & Other family (pewter, graphite steel, slate, mineral)
  zip: { hex: "#687B91", accentHex: "#CBD5E1", typeLabel: "ZIP Archive" },
  tar: { hex: "#607388", accentHex: "#CBD5E1", typeLabel: "TAR Archive" },
  gz: { hex: "#5C6F84", accentHex: "#CBD5E1", typeLabel: "GZip Archive" },
  wasm: { hex: "#53657D", accentHex: "#93C5FD", typeLabel: "WebAssembly" },
  ttf: { hex: "#788594", accentHex: "#E2E8F0", typeLabel: "Font File" },
  otf: { hex: "#788594", accentHex: "#E2E8F0", typeLabel: "Font File" },
  woff2: { hex: "#707E8E", accentHex: "#E2E8F0", typeLabel: "Web Font", shortTag: "WOFF" },
};

/** FNV-1a 32-bit hash for deterministic, well-distributed per-file variation */
function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, l];

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;

  return [h * 360, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function formatExtensionTag(file: Pick<FileNode, "name" | "extension">): string {
  const ext = (file.extension || "").toLowerCase();
  const known = EXTENSION_STYLES[ext];
  if (known?.shortTag) return known.shortTag;

  if (ext && ext !== "file") {
    return ext.slice(0, 4).toUpperCase();
  }

  // Handle dotfiles like .gitignore or .prettierrc cleanly
  const lower = file.name.toLowerCase();
  if (lower.startsWith(".") && lower.length > 1) {
    return lower.slice(1, 5).toUpperCase();
  }
  return "FILE";
}

export function getFileVisualIdentity(file: FileNode): FileVisualIdentity {
  const shapeSpec = CATEGORY_SHAPE_SPECS[file.category];
  const catMeta = CATEGORY_META[file.category];
  const extKey = (file.extension || "").toLowerCase();
  const extSpec = EXTENSION_STYLES[extKey];

  const baseHex = extSpec?.hex ?? catMeta.hex;
  const accentHex = extSpec?.accentHex ?? catMeta.accentHex;
  const badgeTag = formatExtensionTag(file);
  const typeLabel = extSpec?.typeLabel ?? catMeta.label;

  // Deterministic per-file hash so sibling files have tasteful tonal & footprint individuality
  const h1 = hashString(file.relativePath || file.name);
  const h2 = hashString(`${file.name}::${file.size}`);
  const seed = (h1 % 1000) / 1000;
  const seed2 = (h2 % 1000) / 1000;

  // Subtle hue (±7 deg), saturation (±6%), and lightness (±6.5%) offset within family
  const [h, s, l] = hexToHsl(baseHex);
  const hueOffset = (seed - 0.5) * 14;
  const satOffset = (seed2 - 0.5) * 12;
  const lightOffset = (((h1 >> 8) % 1000) / 1000 - 0.5) * 13;
  const variedHex = hslToHex(h + hueOffset, s + satOffset, Math.max(26, Math.min(68, l + lightOffset)));

  // Subtle footprint proportion variation while staying strictly inside the plinth grid cell
  const sizeNudgeW = 0.92 + seed * 0.14; // 0.92 .. 1.06
  const sizeNudgeD = 0.92 + seed2 * 0.14;
  const widthFactor = Math.min(1.06, shapeSpec.baseWidthFactor * sizeNudgeW);
  const depthFactor = Math.min(1.06, shapeSpec.baseDepthFactor * sizeNudgeD);

  return {
    archetype: shapeSpec.archetype,
    shapeName: shapeSpec.shapeName,
    badgeTag,
    typeLabel,
    baseHex,
    variedHex,
    accentHex,
    widthFactor,
    depthFactor,
    seed,
  };
}
