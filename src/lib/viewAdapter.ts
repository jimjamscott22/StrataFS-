import type { DirectoryNode, FileNode, FSNode, ParsedFileTree } from "../types/fs";
import type { ViewDir, ViewResponse } from "../types/fsApi";
import { classifyFile } from "./fsParser";

/** The scan id is part of the node id, so an id kept from an earlier scan never matches. */
export function nativeNodeId(scanId: string, id: number): string {
  return `scan:${scanId}:${id}`;
}

/** The server's id for a node of this scan, or null for any other node. */
export function parseNativeNodeId(nodeId: string | null, scanId: string): number | null {
  const prefix = `scan:${scanId}:`;
  if (!nodeId?.startsWith(prefix)) return null;
  const id = nodeId.slice(prefix.length);
  return /^\d+$/.test(id) ? Number(id) : null;
}

/**
 * Presents one server view as the tree the rest of the app already understands.
 * The focused folder is the root. Folders above it exist only in `nodesById`, enough
 * for breadcrumbs and for moving up.
 */
export function viewToTree(view: ViewResponse): ParsedFileTree {
  const nodesById = new Map<string, FSNode>();
  const allFiles: FileNode[] = [];
  const allDirectories: DirectoryNode[] = [];
  let maxFileSize = 1;
  const join = (dir: string, name: string) =>
    dir.endsWith(view.separator) ? dir + name : dir + view.separator + name;

  let parentId: string | null = null;
  view.ancestors.forEach((ancestor, i) => {
    const stub: DirectoryNode = {
      id: nativeNodeId(view.scanId, ancestor.id),
      kind: "directory",
      name: ancestor.name,
      relativePath: ancestor.path,
      parentId,
      depth: i - view.ancestors.length,
      files: [],
      directories: [],
      directSize: 0,
      totalSize: ancestor.size,
      totalFileCount: ancestor.fileCount,
      totalDirCount: ancestor.dirCount,
    };
    nodesById.set(stub.id, stub);
    parentId = stub.id;
  });

  const convert = (
    dir: ViewDir,
    dirPath: string,
    dirParentId: string | null,
    depth: number
  ): DirectoryNode => {
    const node: DirectoryNode = {
      id: nativeNodeId(view.scanId, dir.id),
      kind: "directory",
      name: dir.name,
      relativePath: dirPath,
      parentId: dirParentId,
      depth,
      files: [],
      directories: [],
      directSize: dir.directSize,
      totalSize: dir.size,
      totalFileCount: dir.fileCount,
      totalDirCount: dir.dirCount,
      drive: {
        directFileCount: dir.directFileCount,
        directDirCount: dir.directDirCount,
        shareOfView: view.focus.size > 0 ? dir.size / view.focus.size : 0,
        unreadable: dir.errors,
      },
    };
    nodesById.set(node.id, node);
    allDirectories.push(node);

    for (const file of dir.files) {
      const fileNode: FileNode = {
        id: nativeNodeId(view.scanId, file.id),
        kind: "file",
        name: file.name,
        relativePath: join(dirPath, file.name),
        parentId: node.id,
        depth: depth + 1,
        size: file.size,
        lastModified: file.mtime,
        ...classifyFile(file.name),
      };
      node.files.push(fileNode);
      nodesById.set(fileNode.id, fileNode);
      allFiles.push(fileNode);
      maxFileSize = Math.max(maxFileSize, file.size);
    }

    for (const child of dir.dirs) {
      node.directories.push(convert(child, join(dirPath, child.name), node.id, depth + 1));
    }

    if (dir.folded) {
      const { folders, size, fileCount, dirCount } = dir.folded;
      const rest: DirectoryNode = {
        id: `${node.id}:rest`,
        kind: "directory",
        name: `${folders.toLocaleString()} smaller folder${folders === 1 ? "" : "s"}`,
        relativePath: dirPath,
        parentId: node.id,
        depth: depth + 1,
        files: [],
        directories: [],
        directSize: 0,
        totalSize: size,
        totalFileCount: fileCount,
        totalDirCount: dirCount,
        drive: {
          directFileCount: 0,
          directDirCount: folders,
          shareOfView: view.focus.size > 0 ? size / view.focus.size : 0,
          unreadable: 0,
          isGroup: true,
        },
      };
      node.directories.push(rest);
      // Selectable, but left out of allDirectories: it is not a folder to search for
      nodesById.set(rest.id, rest);
    }
    return node;
  };

  const root = convert(view.focus, view.path, parentId, 0);
  return {
    root,
    nodesById,
    allFiles,
    allDirectories,
    maxFileSize,
    totalSize: root.totalSize,
    totalFiles: root.totalFileCount,
    totalDirectories: root.totalDirCount + 1,
    ignoredCount: 0,
  };
}
