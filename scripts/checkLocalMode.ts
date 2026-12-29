// Starts local mode on this computer and checks it end to end: lists the drives, scans the
// system drive (for up to 90 seconds), then finds and previews a file. Prints counts, no names.
// Read-only. Run with `bun run check:local`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { FsHit, ScanRoot, ScanStatus, SearchResponse, TextPreview, ViewResponse } from "../src/types/fsApi.ts";

const SCAN_LIMIT_MS = 90_000;
const PORT = Number(process.env.PORT) || 3987;
const origin = `http://127.0.0.1:${PORT}`;
const projectDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const server = spawn(process.execPath, ["server.ts", "--local"], {
  cwd: projectDir,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "inherit"],
});

function readToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("The server did not start in 60 s.")), 60_000);
    server.stdout.on("data", (chunk) => {
      output += chunk;
      const token = /#token=(\S+)\s/.exec(output)?.[1];
      if (token) {
        clearTimeout(timer);
        resolve(token);
      }
    });
    server.on("exit", (code) => reject(new Error(`The server stopped (exit code ${code}).`)));
  });
}

try {
  const token = await readToken();
  const api = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${origin}/api/fs${url}`, {
      method,
      headers: { "x-stratafs-token": token, origin, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    assert(response.ok, `${method} ${url.split("?")[0]} answered ${response.status}: ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  };

  const scan = async (root: string): Promise<ScanStatus> => {
    await api("POST", "/scans", { path: root });
    const deadline = Date.now() + SCAN_LIMIT_MS;
    for (;;) {
      const status = await api<ScanStatus>("GET", "/scans/current");
      if (status.state !== "running") return status;
      if (Date.now() > deadline) await api("DELETE", `/scans/${status.scanId}`);
      await sleep(500);
    }
  };

  const page = await fetch(origin);
  assert(page.ok && (await page.text()).includes("<div id=\"root\">"), "The page did not load.");

  const { roots } = await api<{ roots: ScanRoot[] }>("GET", "/roots");
  const drive = path.parse(process.cwd()).root;
  assert(roots.some((root) => root.path === drive && root.totalBytes), `${drive} is not listed.`);
  console.log(`Drives listed: ${roots.length - 1}`);

  const system = process.platform === "win32" ? "C:\\" : "/";
  const whole = await scan(system);
  assert(whole.state !== "failed", "The scan of the system drive failed.");
  assert(whole.files > 1000, `Only ${whole.files} files were found on the system drive.`);
  const view = await api<ViewResponse>("GET", `/scans/${whole.scanId}/view?node=0`);
  assert(view.focus.dirs.length > 0, "The system drive shows no folders.");
  const started = performance.now();
  await api("GET", `/scans/${whole.scanId}/search?q=e`);
  console.log(
    `Scan of ${system}: ${whole.state} after ${(whole.durationMs / 1000).toFixed(1)} s, ` +
      `${whole.files} files, ${whole.directories} folders, ${(whole.bytes / 1e9).toFixed(1)} GB on disk, ` +
      `${whole.errors} unreadable; search took ${Math.round(performance.now() - started)} ms`
  );

  const project = await scan(projectDir);
  assert.equal(project.state, "complete");
  const found = await api<SearchResponse>("GET", `/scans/${project.scanId}/search?q=checkLocalMode.ts`);
  assert.equal(found.total, 1, "Search did not find this script.");
  const script = found.hits[0];
  const { hits } = await api<{ hits: FsHit[] }>("POST", `/scans/${project.scanId}/resolve`, {
    paths: [script.path],
  });
  assert.equal(hits[0]?.id, script.id, "The bookmark lookup did not find this script.");
  const preview = await api<TextPreview>("GET", `/scans/${project.scanId}/files/${script.id}/content`);
  assert(preview.text.startsWith("// Starts local mode"), "The preview shows the wrong text.");
  console.log("Search, bookmark lookup and preview: OK");
} finally {
  server.removeAllListeners("exit");
  server.kill();
}
