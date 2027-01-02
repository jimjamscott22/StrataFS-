import type {
  DirectoryNode,
  HeightScaleMode,
  LayoutBridge,
  LayoutDirectory,
  LayoutFile,
  ParsedFileTree,
  SceneLayout,
} from "../types/fs";
import { getFileVisualIdentity } from "./fileVisuals";
import { directFileCount } from "./fsParser";

const MAX_FILES_PER_PLINTH = 96;
const MONOLITH_SIZE = 0.72;
const MONOLITH_GAP = 0.28;
const PLINTH_PADDING_X = 0.85;
const PLINTH_PADDING_Z = 0.95;
const MIN_PLINTH_WIDTH = 3.2;
const MIN_PLINTH_DEPTH = 2.6;
const PLINTH_HEIGHT = 0.42;
const SIBLING_GAP_X = 2.6;
const DEPTH_GAP_Z = 5.4;
const STEP_Y_PER_DEPTH = 0.14;

export function computeMonolithHeight(
  size: number,
  maxFileSize: number,
  mode: HeightScaleMode
): number {
  const minH = 0.34;
  const maxH = 5.2;

  if (size <= 0) return minH;

  if (mode === "linear") {
    const ratio = Math.min(1, size / Math.max(maxFileSize, 1));
    return minH + ratio * (maxH - minH);
  }

  // Logarithmic architectural scale so both 200B scripts and 20MB videos remain legible
  const logVal = Math.log10(size + 10);
  const logMax = Math.max(Math.log10(maxFileSize + 10), 4.5);
  const normalized = Math.max(0, Math.min(1, (logVal - 1) / (logMax - 1)));
  return minH + Math.pow(normalized, 0.85) * (maxH - minH);
}

// Scanned drives show one folder and its largest subfolders. Those stand on two arcs
// behind it, staggered so that walkways to the outer arc pass between inner plinths.
const FAN_STEP = Math.PI / 6;
const FAN_INNER_SLOTS = 6;
const FAN_INNER_RADIUS = 12;
const FAN_OUTER_RADIUS = 20;
// Walkways stop short of the child so that they do not cover its nameplate
const NAMEPLATE_CLEARANCE = 1;

/** Offsets from the centre of the fan, first child in the middle. */
export function fanPositions(count: number): Array<{ x: number; z: number }> {
  const inner = Math.min(count, FAN_INNER_SLOTS);
  return Array.from({ length: count }, (_, i) => {
    const onInner = i < inner;
    const n = onInner ? i : i - inner;
    // 0, 1, -1, 2, -2, ... steps from the middle; an even inner arc is shifted half a step
    const alternating = Math.ceil(n / 2) * (n % 2 === 1 ? 1 : -1);
    const shift = onInner && inner % 2 === 0 ? -0.5 : 0;
    const angle = (alternating + shift) * FAN_STEP;
    const radius = onInner ? FAN_INNER_RADIUS : FAN_OUTER_RADIUS;
    return { x: Math.sin(angle) * radius, z: -Math.cos(angle) * radius };
  });
}

/** Where the line from a plinth's centre towards (dx, dz) crosses its edge, plus a gap. */
function edgeToward(dir: LayoutDirectory, dx: number, dz: number, gap = 0): { x: number; z: number } {
  const t = Math.min(
    (dir.width / 2 + gap) / Math.max(Math.abs(dx), 1e-6),
    (dir.depth / 2 + gap) / Math.max(Math.abs(dz), 1e-6)
  );
  return { x: dir.x + dx * t, z: dir.z + dz * t };
}

interface PlinthFootprint {
  dir: DirectoryNode;
  width: number;
  depth: number;
  cols: number;
  rows: number;
  renderedFileCount: number;
  overflowFileCount: number;
  subtreeWidth: number;
  children: PlinthFootprint[];
}

function measureFootprint(dir: DirectoryNode): PlinthFootprint {
  const renderedFileCount = Math.min(dir.files.length, MAX_FILES_PER_PLINTH);
  const overflowFileCount = Math.max(0, directFileCount(dir) - renderedFileCount);

  const cols =
    renderedFileCount <= 0
      ? 1
      : Math.min(10, Math.max(2, Math.ceil(Math.sqrt(renderedFileCount * 1.25))));
  const rows = renderedFileCount <= 0 ? 1 : Math.ceil(renderedFileCount / cols);

  const cellPitch = MONOLITH_SIZE + MONOLITH_GAP;
  const contentWidth = renderedFileCount > 0 ? cols * cellPitch - MONOLITH_GAP : 0;
  const contentDepth = renderedFileCount > 0 ? rows * cellPitch - MONOLITH_GAP : 0;

  const width = Math.max(MIN_PLINTH_WIDTH, contentWidth + PLINTH_PADDING_X * 2);
  const depth = Math.max(MIN_PLINTH_DEPTH, contentDepth + PLINTH_PADDING_Z * 2);

  const children = dir.directories.map((child) => measureFootprint(child));

  let childrenSpan = 0;
  if (children.length > 0) {
    childrenSpan =
      children.reduce((acc, c) => acc + c.subtreeWidth, 0) +
      (children.length - 1) * SIBLING_GAP_X;
  }

  const subtreeWidth = Math.max(width, childrenSpan);

  return {
    dir,
    width,
    depth,
    cols,
    rows,
    renderedFileCount,
    overflowFileCount,
    subtreeWidth,
    children,
  };
}

export function computeSceneLayout(
  tree: ParsedFileTree,
  scaleMode: HeightScaleMode
): SceneLayout {
  const rootFootprint = measureFootprint(tree.root);
  const isDrive = tree.root.drive !== undefined;

  const directories: LayoutDirectory[] = [];
  const files: LayoutFile[] = [];
  const bridges: LayoutBridge[] = [];
  const dirMap = new Map<string, LayoutDirectory>();
  const fileMap = new Map<string, LayoutFile>();

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxY = PLINTH_HEIGHT;

  const placeSubtree = (
    fp: PlinthFootprint,
    centerX: number,
    frontEdgeZ: number,
    parentLayout: LayoutDirectory | null
  ): void => {
    const centerZ = frontEdgeZ - fp.depth / 2;
    const baseY = fp.dir.depth * STEP_Y_PER_DEPTH;

    const layoutDir: LayoutDirectory = {
      node: fp.dir,
      x: centerX,
      y: baseY,
      z: centerZ,
      width: fp.width,
      depth: fp.depth,
      plinthHeight: PLINTH_HEIGHT,
      renderedFileCount: fp.renderedFileCount,
      overflowFileCount: fp.overflowFileCount,
    };

    directories.push(layoutDir);
    dirMap.set(fp.dir.id, layoutDir);

    minX = Math.min(minX, centerX - fp.width / 2);
    maxX = Math.max(maxX, centerX + fp.width / 2);
    minZ = Math.min(minZ, centerZ - fp.depth / 2);
    maxZ = Math.max(maxZ, centerZ + fp.depth / 2);

    // Bridge from parent back edge to this plinth's front edge
    if (parentLayout) {
      const dx = layoutDir.x - parentLayout.x;
      const dz = layoutDir.z - parentLayout.z;
      const start = isDrive
        ? edgeToward(parentLayout, dx, dz)
        : { x: parentLayout.x, z: parentLayout.z - parentLayout.depth / 2 };
      const end = isDrive
        ? edgeToward(layoutDir, -dx, -dz, NAMEPLATE_CLEARANCE)
        : { x: centerX, z: centerZ + fp.depth / 2 };
      bridges.push({
        id: `bridge::${parentLayout.node.id}->${fp.dir.id}`,
        parentId: parentLayout.node.id,
        childId: fp.dir.id,
        startX: start.x,
        startY: parentLayout.y + parentLayout.plinthHeight * 0.55,
        startZ: start.z,
        endX: end.x,
        endY: baseY + PLINTH_HEIGHT * 0.55,
        endZ: end.z,
      });
    }

    // Place file monoliths neatly in a grid on top of the plinth
    const cellPitch = MONOLITH_SIZE + MONOLITH_GAP;
    const topY = baseY + PLINTH_HEIGHT;
    const gridWidth = fp.cols * cellPitch - MONOLITH_GAP;
    const gridDepth = fp.rows * cellPitch - MONOLITH_GAP;
    const startX = centerX - gridWidth / 2 + MONOLITH_SIZE / 2;
    const startZ = centerZ - gridDepth / 2 + MONOLITH_SIZE / 2;

    for (let i = 0; i < fp.renderedFileCount; i++) {
      const fileNode = fp.dir.files[i];
      const col = i % fp.cols;
      const row = Math.floor(i / fp.cols);
      const height = computeMonolithHeight(fileNode.size, tree.maxFileSize, scaleMode);
      const visual = getFileVisualIdentity(fileNode);

      const layoutFile: LayoutFile = {
        node: fileNode,
        dirId: fp.dir.id,
        x: startX + col * cellPitch,
        y: topY,
        z: startZ + row * cellPitch,
        width: Number((MONOLITH_SIZE * visual.widthFactor).toFixed(4)),
        depth: Number((MONOLITH_SIZE * visual.depthFactor).toFixed(4)),
        height,
      };

      files.push(layoutFile);
      fileMap.set(fileNode.id, layoutFile);
      maxY = Math.max(maxY, topY + height);
    }

    if (isDrive) {
      fanPositions(fp.children.length).forEach((offset, i) => {
        const child = fp.children[i];
        placeSubtree(child, centerX + offset.x, centerZ + offset.z + child.depth / 2, layoutDir);
      });
      return;
    }

    // Place child directories along -Z in a balanced fan
    if (fp.children.length > 0) {
      const childrenTotalWidth =
        fp.children.reduce((acc, c) => acc + c.subtreeWidth, 0) +
        (fp.children.length - 1) * SIBLING_GAP_X;

      let cursorX = centerX - childrenTotalWidth / 2;
      const childFrontEdgeZ = centerZ - fp.depth / 2 - DEPTH_GAP_Z;

      for (const child of fp.children) {
        const childCenterX = cursorX + child.subtreeWidth / 2;
        placeSubtree(child, childCenterX, childFrontEdgeZ, layoutDir);
        cursorX += child.subtreeWidth + SIBLING_GAP_X;
      }
    }
  };

  placeSubtree(rootFootprint, 0, rootFootprint.depth / 2, null);

  if (!Number.isFinite(minX)) {
    minX = -4;
    maxX = 4;
    minZ = -4;
    maxZ = 4;
  }

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const span = Math.max(maxX - minX, maxZ - minZ, 12);

  return {
    directories,
    files,
    bridges,
    dirMap,
    fileMap,
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      maxY,
      centerX,
      centerZ,
      span,
    },
  };
}
