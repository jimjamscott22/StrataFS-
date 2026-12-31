export type FileCategory = "code" | "media" | "docs" | "data" | "other";

export type HeightScaleMode = "log" | "linear";

export type CameraPreset = "overview" | "focus" | "topdown" | "reset";

export type ThemeMode = "dark" | "light";

export interface FileNode {
  id: string;
  kind: "file";
  name: string;
  relativePath: string;
  parentId: string;
  depth: number;
  size: number;
  lastModified: number;
  extension: string;
  category: FileCategory;
  file?: File;
}

export interface DirectoryNode {
  id: string;
  kind: "directory";
  name: string;
  relativePath: string;
  parentId: string | null;
  depth: number;
  files: FileNode[];
  directories: DirectoryNode[];
  directSize: number;
  totalSize: number;
  totalFileCount: number;
  totalDirCount: number;
  /** Set for scanned drives, where `files` and `directories` hold only the largest entries. */
  drive?: {
    directFileCount: number;
    directDirCount: number;
    /** Fraction (0-1) of the bytes in the folder currently in focus. */
    shareOfView: number;
    /** Entries in this subtree that could not be read. */
    unreadable: number;
    /** Stands for several small folders, so it cannot be opened or bookmarked. */
    isGroup?: boolean;
  };
}

export type FSNode = DirectoryNode | FileNode;

export interface ParsedFileTree {
  root: DirectoryNode;
  nodesById: Map<string, FSNode>;
  allFiles: FileNode[];
  allDirectories: DirectoryNode[];
  maxFileSize: number;
  totalSize: number;
  totalFiles: number;
  totalDirectories: number;
  ignoredCount: number;
}

export interface LayoutDirectory {
  node: DirectoryNode;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  plinthHeight: number;
  renderedFileCount: number;
  overflowFileCount: number;
}

export interface LayoutFile {
  node: FileNode;
  dirId: string;
  x: number;
  y: number; // base Y (top of parent plinth)
  z: number;
  width: number;
  depth: number;
  height: number;
}

export interface LayoutBridge {
  id: string;
  parentId: string;
  childId: string;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
}

export interface SceneLayout {
  directories: LayoutDirectory[];
  files: LayoutFile[];
  bridges: LayoutBridge[];
  dirMap: Map<string, LayoutDirectory>;
  fileMap: Map<string, LayoutFile>;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    maxY: number;
    centerX: number;
    centerZ: number;
    span: number;
  };
}

export interface CategoryMeta {
  id: FileCategory;
  label: string;
  hex: string;
  accentHex: string;
  roughness: number;
  metalness: number;
}

export interface SvgLayerDescriptor {
  id: string;
  domId: string;
  label: string;
  visible: boolean;
  opacity: number;
  fillColor: string;
  strokeColor: string;
  elementCount: number;
}

export interface SvgTextDescriptor {
  index: number;
  id: string;
  layerLabel: string;
  content: string;
  fill: string;
}
