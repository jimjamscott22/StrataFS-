import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLocalOnlyGuard } from "./guard";
import { createFsRouter } from "./routes";
import { ScanManager } from "./scanManager";

const TOKEN = "test-token";
let server: http.Server;
let port: number;
let root: string;

beforeAll(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "stratafs-api-")));
  await writeFile(path.join(root, "a.txt"), "hello");
  server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  const app = express();
  app.use(createLocalOnlyGuard(port));
  app.use(express.json());
  app.use("/api/fs", createFsRouter(new ScanManager({ log: () => {} }), TOKEN));
  server.on("request", app);
});
afterAll(async () => {
  server.close();
  await rm(root, { recursive: true, force: true });
});

// http.request rather than fetch, which does not allow a forged Host header
function call(method: string, url: string, headers: Record<string, string> = {}, body?: unknown) {
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const req = http.request(
      {
        port, host: "127.0.0.1", method, path: `/api/fs${url}`,
        headers: { "x-stratafs-token": TOKEN, "content-type": "application/json", ...headers },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode!, body: text ? JSON.parse(text) : null }));
      }
    );
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const own = () => ({ origin: `http://127.0.0.1:${port}` });

it("blocks foreign hosts, foreign origins and missing tokens", async () => {
  expect((await call("GET", "/roots", { host: `evil.example:${port}` })).status).toBe(403);
  expect((await call("GET", "/roots", { origin: "https://evil.example" })).status).toBe(403);
  expect((await call("GET", "/roots", { origin: "null" })).status).toBe(403);
  expect((await call("POST", "/scans", {}, { path: root })).status).toBe(403);
  expect((await call("GET", "/roots", { "x-stratafs-token": "wrong" })).status).toBe(401);
  expect((await call("GET", "/roots")).status).toBe(200);
});

it("scans, reports status, serves views and goes stale", async () => {
  expect((await call("GET", "/scans/current")).body.code).toBe("NO_SCAN");
  const started = await call("POST", "/scans", own(), { path: root });
  expect(started.status).toBe(201);
  const { scanId } = started.body;

  let status = started.body;
  while (status.state === "running") status = (await call("GET", "/scans/current")).body;
  expect(status).toMatchObject({ scanId, state: "complete", files: 1 });

  const view = await call("GET", `/scans/${scanId}/view`);
  expect(view.body).toMatchObject({ scanId, partial: false, path: root });
  expect(view.body.focus.files[0].name).toBe("a.txt");
  expect((await call("GET", `/scans/${scanId}/view?node=abc`)).status).toBe(404);

  const found = await call("GET", `/scans/${scanId}/search?q=A.TXT`);
  expect(found.body).toMatchObject({ total: 1, hits: [{ name: "a.txt", parentId: 0 }] });
  expect((await call("GET", `/scans/${scanId}/search`)).body.code).toBe("INVALID_QUERY");
  expect((await call("GET", `/scans/${scanId}/largest`)).body.hits).toHaveLength(1);
  const file = `/scans/${scanId}/files/${found.body.hits[0].id}/content`;
  expect((await call("GET", file)).body).toEqual({ text: "hello", truncated: false, size: 5 });
  expect((await call("GET", file, { "x-stratafs-token": "" })).status).toBe(401);
  expect((await call("GET", `/scans/${scanId}/files/..%2Fa.txt/content`)).status).toBe(404);
  const paths = [path.join(root, "a.txt"), path.join(root, "b.txt")];
  expect((await call("POST", `/scans/${scanId}/resolve`, own(), { paths })).body.hits).toHaveLength(1);

  expect((await call("DELETE", `/scans/${scanId}`, own())).status).toBe(204);
  await call("POST", "/scans", own(), { path: root });
  expect((await call("GET", `/scans/${scanId}/view`)).body.code).toBe("SCAN_STALE");
});
