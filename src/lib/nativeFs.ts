import type { FsHit, ScanRoot, ScanStatus, SearchResponse, TextPreview, ViewResponse } from "../types/fsApi";
import type { LocalFilePreview } from "./fsParser";
import { previewKind } from "./previewKind";

const TOKEN_KEY = "stratafs_local_token";

/** Moves the token from the startup link into this tab's storage and out of the URL. */
function readToken(): string | null {
  const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("token");
  if (fromLink) {
    sessionStorage.setItem(TOKEN_KEY, fromLink);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return sessionStorage.getItem(TOKEN_KEY);
}

export class NativeFsError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Resolves only with a successful response; everything else becomes a NativeFsError. */
async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/fs${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", "X-StrataFS-Token": readToken() ?? "" },
    });
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new NativeFsError("OFFLINE", "StrataFS stopped running. Start it again to continue.");
  }
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new NativeFsError(
    body?.code ?? "UNEXPECTED",
    body?.error ?? "StrataFS gave an unexpected answer. Try again."
  );
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

export const nativeFs = {
  /** Whether the server runs in local mode, i.e. can read this machine's drives. */
  async isAvailable(): Promise<boolean> {
    try {
      const health = await (await fetch("/api/health")).json();
      return health.localMode === true;
    } catch {
      return false;
    }
  },
  roots: async () => (await request<{ roots: ScanRoot[] }>("/roots")).roots,
  start: (path: string, crossDevice: boolean) =>
    request<ScanStatus>("/scans", { method: "POST", body: JSON.stringify({ path, crossDevice }) }),
  current: (signal?: AbortSignal) => request<ScanStatus>("/scans/current", { signal }),
  stop: (scanId: string) => request<void>(`/scans/${scanId}`, { method: "DELETE" }),
  /** `include` names a file to show even if it is not among the folder's largest. */
  view: (scanId: string, node: number, include: number | null, signal: AbortSignal) =>
    request<ViewResponse>(
      `/scans/${scanId}/view?node=${node}${include === null ? "" : `&include=${include}`}`,
      { signal }
    ),
  /** Failures come back as a preview that says why there is nothing to show. */
  preview: async (scanId: string, fileId: number, name: string): Promise<LocalFilePreview> => {
    const path = `/scans/${scanId}/files/${fileId}/content`;
    try {
      if (previewKind(name)?.kind === "image") {
        const blob = await (await send(path)).blob();
        return { kind: "image", imageUrl: URL.createObjectURL(blob) };
      }
      const { text, truncated, size } = await request<TextPreview>(path);
      return { kind: "text", textContent: text, truncated, size };
    } catch (err) {
      return { kind: "binary", message: (err as Error).message };
    }
  },
  search: (scanId: string, query: string, signal: AbortSignal) =>
    request<SearchResponse>(`/scans/${scanId}/search?q=${encodeURIComponent(query)}`, { signal }),
  largest: async (scanId: string, node: number, signal: AbortSignal) =>
    (await request<{ hits: FsHit[] }>(`/scans/${scanId}/largest?node=${node}`, { signal })).hits,
  resolve: async (scanId: string, paths: string[], signal: AbortSignal) =>
    (
      await request<{ hits: FsHit[] }>(`/scans/${scanId}/resolve`, {
        method: "POST",
        body: JSON.stringify({ paths }),
        signal,
      })
    ).hits,
};
