// Shared by the browser and the local server, so both agree on what can be previewed.

export const TEXT_PREVIEW_BYTES = 32_768;
export const IMAGE_PREVIEW_BYTES = 10 * 1024 * 1024;

const TEXT_EXTS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "jsonc", "md", "mdx", "txt",
  "css", "scss", "html", "htm", "xml", "svg", "yaml", "yml", "toml", "ini",
  "sh", "bash", "py", "rs", "go", "java", "c", "h", "cpp", "hpp",
  "rb", "php", "sql", "csv", "tsv", "gitignore", "license", "dockerfile",
]);

// Files known by their whole name. ".env" files are left out here and above on purpose: they
// tend to hold secrets, and an AI blueprint request includes the start of a previewed text.
const TEXT_NAMES = /^(readme|license)[^.]*$|^(dockerfile|makefile|\.gitignore)$/;

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
};

export type PreviewKind = { kind: "text" } | { kind: "image"; mimeType: string };

/** How a file can be previewed, judging by its name, or null if it cannot. SVG counts as text. */
export function previewKind(filename: string): PreviewKind | null {
  const lower = filename.toLowerCase();
  const lastDot = lower.lastIndexOf(".");
  const ext = lastDot > 0 ? lower.slice(lastDot + 1) : "";
  if (Object.hasOwn(IMAGE_TYPES, ext)) return { kind: "image", mimeType: IMAGE_TYPES[ext] };
  if (TEXT_EXTS.has(ext) || TEXT_NAMES.test(lower)) return { kind: "text" };
  return null;
}
