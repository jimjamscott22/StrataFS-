import type {
  CategoryMeta,
  DirectoryNode,
  FileCategory,
  FileNode,
  FSNode,
  ParsedFileTree,
} from "../types/fs";

export const CATEGORY_META: Record<FileCategory, CategoryMeta> = {
  code: {
    id: "code",
    label: "Code",
    hex: "#3B6FD8",
    accentHex: "#2563EB",
    roughness: 0.36,
    metalness: 0.18,
  },
  media: {
    id: "media",
    label: "Media",
    hex: "#C86D51",
    accentHex: "#B45338",
    roughness: 0.42,
    metalness: 0.1,
  },
  docs: {
    id: "docs",
    label: "Documents",
    hex: "#4D8B74",
    accentHex: "#3A725E",
    roughness: 0.55,
    metalness: 0.06,
  },
  data: {
    id: "data",
    label: "Data & Config",
    hex: "#C98A2E",
    accentHex: "#B0741E",
    roughness: 0.32,
    metalness: 0.28,
  },
  other: {
    id: "other",
    label: "Binaries & Other",
    hex: "#64748B",
    accentHex: "#475569",
    roughness: 0.48,
    metalness: 0.32,
  },
};

const CODE_EXTS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rs", "go", "java", "kt",
  "c", "h", "cpp", "hpp", "cs", "rb", "php", "swift", "sh", "bash", "zsh",
  "vue", "svelte", "html", "htm", "css", "scss", "less", "sql", "glsl", "wgsl",
]);

const MEDIA_EXTS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "ico", "bmp", "tiff",
  "mp4", "mov", "webm", "mkv", "mp3", "wav", "ogg", "flac", "aac", "m4a",
  "obj", "glb", "gltf", "fbx", "stl", "psd", "fig", "sketch", "ai",
]);

const DOCS_EXTS = new Set([
  "md", "mdx", "txt", "pdf", "doc", "docx", "rtf", "odt", "pages", "tex",
  "rst", "adoc", "ppt", "pptx", "key", "epub", "license",
]);

const DATA_EXTS = new Set([
  "json", "jsonc", "yaml", "yml", "toml", "xml", "csv", "tsv", "env",
  "ini", "cfg", "conf", "lock", "graphql", "gql", "proto", "parquet",
]);

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".nuxt",
  ".cache",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv",
  ".DS_Store",
]);

// Dotfile configs such as ".eslintrc" / ".npmrc" (not arbitrary names ending in "rc").
const RC_FILE_PATTERN = /^\.[\w.-]*rc$/;
const DOTFILE_CONFIG_NAMES = new Set([
  ".gitignore", ".gitattributes", ".editorconfig", ".dockerignore", ".npmignore",
  ".prettierignore", ".eslintignore", ".nvmrc",
]);

export function classifyFile(filename: string): { extension: string; category: FileCategory } {
  const lower = filename.toLowerCase();
  const lastDot = lower.lastIndexOf(".");
  const isEnvFile = lower === ".env" || lower.startsWith(".env.");
  // Dotfiles such as ".gitignore" have their only dot at index 0; treat the
  // remainder as the extension instead of discarding it.
  const ext = isEnvFile ? "env" : lastDot >= 0 ? lower.slice(lastDot + 1) : "";

  if (CODE_EXTS.has(ext) || lower === "dockerfile" || lower === "makefile") {
    return { extension: ext || lower, category: "code" };
  }
  if (MEDIA_EXTS.has(ext)) {
    return { extension: ext, category: "media" };
  }
  if (DOCS_EXTS.has(ext) || lower.startsWith("readme") || lower.startsWith("license")) {
    return { extension: ext || "txt", category: "docs" };
  }
  if (DATA_EXTS.has(ext) || isEnvFile || RC_FILE_PATTERN.test(lower) || DOTFILE_CONFIG_NAMES.has(lower)) {
    return { extension: ext || "cfg", category: "data" };
  }
  return { extension: ext || "bin", category: "other" };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return unitIdx === 0 ? `${Math.round(value)} B` : `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIdx]}`;
}

export function formatDate(timestamp: number): string {
  if (!timestamp) return "Unknown";
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(timestamp));
  } catch {
    return "Unknown";
  }
}

export interface RawFileEntry {
  relativePath: string;
  file: File;
}

export function buildFileTree(
  entries: RawFileEntry[],
  options: { ignoreBuildDirs: boolean }
): ParsedFileTree | null {
  if (!entries.length) return null;

  let ignoredCount = 0;
  const filtered: Array<{ segments: string[]; file: File }> = [];

  const normalized: Array<{ segments: string[]; file: File }> = [];
  for (const entry of entries) {
    const cleanPath = entry.relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
    const segments = cleanPath.split("/").filter(Boolean);
    if (segments.length) normalized.push({ segments, file: entry.file });
  }

  // When every entry lives under one selected folder, that folder's own name
  // (segment 0) is the root: never treat it as an ignorable build directory.
  const rootSegment = normalized[0]?.segments[0];
  const hasSelectedRoot =
    normalized.length > 0 &&
    normalized.every((item) => item.segments[0] === rootSegment && item.segments.length > 1);
  const ignoreFrom = hasSelectedRoot ? 1 : 0;

  for (const { segments, file } of normalized) {
    // Only intermediate directory segments are checked; the filename itself is not.
    const dirSegments = segments.slice(ignoreFrom, -1);
    if (
      options.ignoreBuildDirs &&
      dirSegments.some((seg) => IGNORED_DIRS.has(seg))
    ) {
      ignoredCount++;
      continue;
    }

    if (segments[segments.length - 1] === ".DS_Store") {
      ignoredCount++;
      continue;
    }

    filtered.push({ segments, file });
  }

  if (!filtered.length) return null;

  // Determine common root name
  const firstRoot = filtered[0].segments[0];
  const allShareRoot = filtered.every((item) => item.segments[0] === firstRoot && item.segments.length > 1);
  const rootName = allShareRoot ? firstRoot : "Selected Folder";

  const nodesById = new Map<string, FSNode>();
  const dirMap = new Map<string, DirectoryNode>();

  const root: DirectoryNode = {
    id: "dir::root",
    kind: "directory",
    name: rootName,
    relativePath: rootName,
    parentId: null,
    depth: 0,
    files: [],
    directories: [],
    directSize: 0,
    totalSize: 0,
    totalFileCount: 0,
    totalDirCount: 0,
  };

  dirMap.set("", root);
  nodesById.set(root.id, root);

  const ensureDir = (dirSegments: string[]): DirectoryNode => {
    const key = dirSegments.join("/");
    const existing = dirMap.get(key);
    if (existing) return existing;

    const parent = ensureDir(dirSegments.slice(0, -1));
    const dirName = dirSegments[dirSegments.length - 1];
    const relPath = [rootName, ...dirSegments].join("/");
    const node: DirectoryNode = {
      id: `dir::${relPath}`,
      kind: "directory",
      name: dirName,
      relativePath: relPath,
      parentId: parent.id,
      depth: parent.depth + 1,
      files: [],
      directories: [],
      directSize: 0,
      totalSize: 0,
      totalFileCount: 0,
      totalDirCount: 0,
    };
    parent.directories.push(node);
    dirMap.set(key, node);
    nodesById.set(node.id, node);
    return node;
  };

  const allFiles: FileNode[] = [];
  let maxFileSize = 1;

  for (const item of filtered) {
    const relSegments = allShareRoot ? item.segments.slice(1) : item.segments;
    if (!relSegments.length) continue;

    const fileName = relSegments[relSegments.length - 1];
    const dirSegments = relSegments.slice(0, -1);
    const parentDir = ensureDir(dirSegments);
    const { extension, category } = classifyFile(fileName);
    const relPath = [rootName, ...relSegments].join("/");

    const fileNode: FileNode = {
      id: `file::${relPath}`,
      kind: "file",
      name: fileName,
      relativePath: relPath,
      parentId: parentDir.id,
      depth: parentDir.depth + 1,
      size: item.file.size || 0,
      lastModified: item.file.lastModified || 0,
      extension,
      category,
      file: item.file,
    };

    parentDir.files.push(fileNode);
    parentDir.directSize += fileNode.size;
    nodesById.set(fileNode.id, fileNode);
    allFiles.push(fileNode);
    if (fileNode.size > maxFileSize) {
      maxFileSize = fileNode.size;
    }
  }

  // Sort directories and files cleanly, compute recursive stats
  const allDirectories: DirectoryNode[] = [];

  const finalizeDir = (dir: DirectoryNode): void => {
    dir.directories.sort((a, b) => a.name.localeCompare(b.name));
    dir.files.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));

    let totalSize = dir.directSize;
    let totalFileCount = dir.files.length;
    let totalDirCount = dir.directories.length;

    for (const child of dir.directories) {
      finalizeDir(child);
      totalSize += child.totalSize;
      totalFileCount += child.totalFileCount;
      totalDirCount += child.totalDirCount;
    }

    dir.totalSize = totalSize;
    dir.totalFileCount = totalFileCount;
    dir.totalDirCount = totalDirCount;
    allDirectories.push(dir);
  };

  finalizeDir(root);

  return {
    root,
    nodesById,
    allFiles,
    allDirectories,
    maxFileSize,
    totalSize: root.totalSize,
    totalFiles: root.totalFileCount,
    totalDirectories: allDirectories.length,
    ignoredCount,
  };
}

export function extractEntriesFromFileList(fileList: FileList): RawFileEntry[] {
  const entries: RawFileEntry[] = [];
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    entries.push({ relativePath: rel, file });
  }
  return entries;
}

// Drag-and-drop recursive directory reading via FileSystemEntry API
interface MinimalFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (success: (f: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: MinimalFileSystemEntry[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
}

async function readEntryRecursive(
  entry: MinimalFileSystemEntry,
  out: RawFileEntry[],
  prefix = ""
): Promise<void> {
  const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

  if (entry.isFile && entry.file) {
    await new Promise<void>((resolve) => {
      entry.file!(
        (file) => {
          out.push({ relativePath: relPath, file });
          resolve();
        },
        () => resolve()
      );
    });
    return;
  }

  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const readBatch = (): Promise<MinimalFileSystemEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch) => resolve(batch),
          () => resolve([])
        );
      });

    let batch = await readBatch();
    while (batch.length > 0) {
      for (const child of batch) {
        await readEntryRecursive(child, out, relPath);
      }
      batch = await readBatch();
    }
  }
}

export async function extractEntriesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<RawFileEntry[]> {
  const entries: RawFileEntry[] = [];
  const items = dataTransfer.items;

  if (items && items.length > 0) {
    const rootEntries: MinimalFileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as DataTransferItem & {
        webkitGetAsEntry?: () => MinimalFileSystemEntry | null;
      };
      const entry = item.webkitGetAsEntry?.();
      if (entry) {
        rootEntries.push(entry);
      }
    }

    if (rootEntries.length > 0) {
      for (const rootEntry of rootEntries) {
        await readEntryRecursive(rootEntry, entries);
      }
      return entries;
    }
  }

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return extractEntriesFromFileList(dataTransfer.files);
  }

  return entries;
}

export function getAncestorTrail(
  nodeId: string | null,
  nodesById: Map<string, FSNode>
): DirectoryNode[] {
  if (!nodeId) return [];
  const trail: DirectoryNode[] = [];
  let current = nodesById.get(nodeId) ?? null;

  while (current) {
    if (current.kind === "directory") {
      trail.push(current);
    }
    current = current.parentId ? nodesById.get(current.parentId) ?? null : null;
  }

  return trail.reverse();
}

const TEXT_PREVIEW_EXTS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "jsonc", "md", "mdx", "txt",
  "css", "scss", "html", "htm", "xml", "svg", "yaml", "yml", "toml", "ini",
  "env", "sh", "bash", "py", "rs", "go", "java", "c", "h", "cpp", "hpp",
  "rb", "php", "sql", "csv", "tsv", "gitignore", "license", "dockerfile",
  "makefile", "gitattributes", "editorconfig", "dockerignore", "npmignore",
  "cfg", "conf", "jsonc", "graphql", "gql", "proto", "less", "vue", "svelte",
  "kt", "swift", "zsh", "glsl", "wgsl", "rst", "adoc", "tex",
]);

function isTextPreviewable(node: FileNode): boolean {
  const ext = node.extension.toLowerCase();
  if (TEXT_PREVIEW_EXTS.has(ext)) return true;
  return RC_FILE_PATTERN.test(node.name.toLowerCase());
}

const IMAGE_PREVIEW_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"]);

export interface LocalFilePreview {
  kind: "text" | "image" | "binary";
  textContent?: string;
  truncated?: boolean;
  imageUrl?: string;
}

export async function readLocalFilePreview(node: FileNode): Promise<LocalFilePreview> {
  if (!node.file) {
    return { kind: "binary" };
  }

  const ext = node.extension.toLowerCase();
  if (IMAGE_PREVIEW_EXTS.has(ext) && ext !== "svg") {
    return {
      kind: "image",
      imageUrl: URL.createObjectURL(node.file),
    };
  }

  if (isTextPreviewable(node) || node.file.type.startsWith("text/") || ext === "svg") {
    const MAX_BYTES = 32_768;
    const slice = node.file.slice(0, MAX_BYTES);
    const text = await slice.text();
    return {
      kind: "text",
      textContent: text,
      truncated: node.file.size > MAX_BYTES,
    };
  }

  return { kind: "binary" };
}
