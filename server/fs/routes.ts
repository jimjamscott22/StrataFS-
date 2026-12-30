import express, { type Request, type Response, type Router } from "express";
import { readContent } from "./content.ts";
import { errnoCode, FsApiError } from "./errors.ts";
import { createTokenGuard } from "./guard.ts";
import { largestFiles, resolvePaths, search } from "./queries.ts";
import { listRoots } from "./roots.ts";
import { type ScanManager, scanStatus } from "./scanManager.ts";
import { buildView } from "./views.ts";

/** A node id from the query string; -1, which no node has, if it is not a number. */
function nodeIdParam(raw: unknown): number {
  return typeof raw === "string" && /^\d{1,9}$/.test(raw) ? Number(raw) : -1;
}

/** Aborts when the browser gives up on the request, e.g. on the next keystroke. */
function closedSignal(res: Response): AbortSignal {
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  return controller.signal;
}

/** Read-only drive API, mounted at /api/fs in local mode only. */
export function createFsRouter(manager: ScanManager, token: string): Router {
  const router = express.Router();
  router.use(createTokenGuard(token));
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  const handle =
    (handler: (req: Request, res: Response) => unknown) =>
    async (req: Request, res: Response): Promise<void> => {
      try {
        await handler(req, res);
      } catch (err) {
        if (err instanceof FsApiError) {
          res.status(err.status).json({ code: err.code, error: err.message });
          return;
        }
        // Raw filesystem errors contain paths; log the code only
        console.error(JSON.stringify({ event: "fs_api_error", errorCode: errnoCode(err) }));
        res.status(500).json({ code: "INTERNAL", error: "Something went wrong reading the disk." });
      }
    };

  router.get(
    "/roots",
    handle(async (_req, res) => {
      res.json({ roots: await listRoots() });
    })
  );

  router.post(
    "/scans",
    handle(async (req, res) => {
      const { scan, created } = await manager.start(req.body?.path, req.body?.crossDevice === true);
      res.status(created ? 201 : 200).json(scanStatus(scan));
    })
  );

  router.get(
    "/scans/current",
    handle((_req, res) => {
      if (!manager.current) throw new FsApiError(404, "NO_SCAN", "Nothing has been scanned yet.");
      res.json(scanStatus(manager.current));
    })
  );

  router.delete(
    "/scans/:scanId",
    handle((req, res) => {
      manager.get(req.params.scanId);
      manager.cancel();
      res.status(204).end();
    })
  );

  router.get(
    "/scans/:scanId/view",
    handle((req, res) => {
      const scan = manager.get(req.params.scanId);
      const view = buildView(
        scan.index,
        nodeIdParam(req.query.node ?? "0"),
        { scanId: scan.id, partial: scan.state !== "complete" },
        nodeIdParam(req.query.include)
      );
      res.json(view);
    })
  );

  router.get(
    "/scans/:scanId/search",
    handle(async (req, res) => {
      const { index } = manager.get(req.params.scanId);
      res.json(await search(index, req.query.q, closedSignal(res)));
    })
  );

  router.get(
    "/scans/:scanId/largest",
    handle(async (req, res) => {
      const { index } = manager.get(req.params.scanId);
      const dirId = nodeIdParam(req.query.node ?? "0");
      res.json({ hits: await largestFiles(index, dirId, closedSignal(res)) });
    })
  );

  router.get(
    "/scans/:scanId/files/:node/content",
    handle(async (req, res) => {
      const { index } = manager.get(req.params.scanId);
      const content = await readContent(index, nodeIdParam(req.params.node));
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (content.kind === "image") {
        res.type(content.mimeType).send(content.bytes);
        return;
      }
      const { text, truncated, size } = content;
      res.json({ text, truncated, size });
    })
  );

  // POST only because a list of paths can outgrow a URL; it changes nothing
  router.post(
    "/scans/:scanId/resolve",
    handle((req, res) => {
      const { index } = manager.get(req.params.scanId);
      res.json({ hits: resolvePaths(index, req.body?.paths) });
    })
  );

  return router;
}
