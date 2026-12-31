import "dotenv/config";
import express from "express";
import { randomBytes } from "crypto";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import { createLocalOnlyGuard } from "./server/fs/guard.ts";
import { createFsRouter } from "./server/fs/routes.ts";
import { ScanManager } from "./server/fs/scanManager.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Local mode (`bun run local`) lets the app read this machine's drives. It is opt-in
// because the default mode listens on every network interface, for hosted use.
const LOCAL_MODE = process.argv.includes("--local");

// Dedicated v1beta client for Nano Banana 3 advanced SVG layering capability
function getImageBetaClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      timeout: 300_000,
      headers: { "User-Agent": "aistudio-build" },
    },
  });
}

interface BlueprintRequestBody {
  nodeType?: "directory" | "file";
  name?: string;
  relativePath?: string;
  totalSize?: number;
  fileCount?: number;
  dirCount?: number;
  category?: string;
  extension?: string;
  childrenSummary?: string[];
  codeExcerpt?: string;
  customPrompt?: string;
  aspectRatio?: string;
  theme?: "dark" | "light";
}

const ALLOWED_ASPECT_RATIOS = new Set(["16:9", "4:3", "1:1", "3:2"]);

async function startServer() {
  const app = express();
  const server = createServer(app);
  const scans = LOCAL_MODE ? new ScanManager() : null;
  const token = randomBytes(32).toString("base64url");

  // First, so that it also covers the Vite middleware and the blueprint route
  if (LOCAL_MODE) app.use(createLocalOnlyGuard(PORT));
  app.use(express.json({ limit: "2mb" }));
  if (scans) app.use("/api/fs", createFsRouter(scans, token));

  // Redirect legacy /favicon.ico requests to our crisp SVG favicon
  app.get("/favicon.ico", (_req, res) => {
    res.redirect(301, "/favicon.svg");
  });

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    const hasKey =
      Boolean(process.env.GEMINI_API_KEY?.trim()) &&
      process.env.GEMINI_API_KEY?.trim() !== "MY_GEMINI_API_KEY";
    res.json({
      ok: true,
      geminiConfigured: hasKey,
      localMode: LOCAL_MODE,
      scanState: scans?.current?.state ?? null,
    });
  });

  // Nano Banana 3 Layered SVG Blueprint generation endpoint
  app.post("/api/blueprint/svg", async (req, res) => {
    try {
      const body = (req.body ?? {}) as BlueprintRequestBody;
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 140) : "";
      const relativePath =
        typeof body.relativePath === "string" ? body.relativePath.trim().slice(0, 320) : name;
      const nodeType = body.nodeType === "file" ? "file" : "directory";

      if (!name) {
        res.status(400).json({ error: "A selected file or folder name is required." });
        return;
      }

      const imageBetaAi = getImageBetaClient();
      if (!imageBetaAi) {
        res.status(403).json({
          code: "API_KEY_MISSING",
          error:
            "A billing-enabled Gemini API key is required for Nano Banana 3 layered SVG generation. Add your key in Settings > Secrets, or use the local schematic generator.",
        });
        return;
      }

      const aspectRatio =
        typeof body.aspectRatio === "string" && ALLOWED_ASPECT_RATIOS.has(body.aspectRatio)
          ? body.aspectRatio
          : "16:9";

      const childrenList = Array.isArray(body.childrenSummary)
        ? body.childrenSummary
            .filter((item): item is string => typeof item === "string")
            .slice(0, 18)
            .join(", ")
        : "";

      const customNotes =
        typeof body.customPrompt === "string" ? body.customPrompt.trim().slice(0, 400) : "";

      const excerpt =
        typeof body.codeExcerpt === "string" ? body.codeExcerpt.trim().slice(0, 600) : "";

      const theme = body.theme === "light" ? "light" : "dark";
      const visualStylePrompt =
        theme === "dark"
          ? "Visual style: GitHub Dark architectural drafting sheet (#0D1117 background), elevated slate modules (#161B22), refined hairline grids (#30363D), GitHub blue accents (#58A6FF and #2F81F7), warm terracotta (#E88266), architectural sage (#56B894), crisp light primary ink (#E6EDF3), and muted secondary ink (#8B949E). Organize the SVG into clearly separated semantic <g> layers (background grid, structural plinths/containers, connectors, data accents, and crisp legible <text> annotations). Avoid cluttered shading or overlapping text."
          : "Visual style: bright architectural drafting sheet (#F8FAFC background), refined hairline grids (#CBD5E1), cobalt blue (#2563EB), architectural terracotta (#C86D51), sage stone (#4D8B74), and deep slate ink (#0F172A). Organize the SVG into clearly separated semantic <g> layers (background grid, structural plinths/containers, connectors, data accents, and crisp legible <text> annotations). Avoid cluttered shading or overlapping text.";

      const promptParts = [
        `Design a crisp, clean modern Swiss architectural vector blueprint diagram in layered SVG format for a local ${nodeType === "directory" ? "directory" : "file"} named "${name}".`,
        `Path: "${relativePath}".`,
        nodeType === "directory"
          ? `Directory metrics: ${Number(body.fileCount) || 0} files, ${Number(body.dirCount) || 0} subdirectories, total size ${Number(body.totalSize) || 0} bytes.`
          : `File metadata: category ${body.category || "other"}, extension ${body.extension || "none"}, size ${Number(body.totalSize) || 0} bytes.`,
        childrenList ? `Key contents to illustrate as clean architectural modules and connections: ${childrenList}.` : "",
        excerpt ? `File content context: ${excerpt}` : "",
        customNotes ? `Additional user art direction: ${customNotes}` : "",
        visualStylePrompt,
      ]
        .filter(Boolean)
        .join("\n");

      const interaction = await imageBetaAi.interactions.create({
        model: "gemini-nano-banana-3",
        input: promptParts,
        response_format: {
          type: "image",
          aspect_ratio: aspectRatio as "16:9" | "4:3" | "1:1" | "3:2",
        },
        generation_config: {
          image_config: {
            task: "svg_layering",
          },
          thinking_level: "medium",
        } as Record<string, unknown>,
        store: false,
      });

      let svgContent: string | null = null;
      let pngPreviewDataUrl: string | null = null;
      const notes: string[] = [];

      for (const step of interaction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "image" && block.data) {
              const mime = (block.mime_type || "").toLowerCase();
              if (mime.includes("svg")) {
                svgContent = Buffer.from(block.data, "base64").toString("utf-8");
              } else {
                pngPreviewDataUrl = `data:${block.mime_type || "image/png"};base64,${block.data}`;
              }
            } else if (block.type === "text" && block.text) {
              notes.push(block.text);
            }
          }
        }
      }

      // Fallback check on convenience output_image if steps didn't surface it
      if (!svgContent && interaction.output_image?.data) {
        const mime = (interaction.output_image.mime_type || "").toLowerCase();
        if (mime.includes("svg")) {
          svgContent = Buffer.from(interaction.output_image.data, "base64").toString("utf-8");
        } else if (!pngPreviewDataUrl) {
          pngPreviewDataUrl = `data:${interaction.output_image.mime_type || "image/png"};base64,${interaction.output_image.data}`;
        }
      }

      if (!svgContent) {
        res.status(502).json({
          error:
            "Nano Banana 3 did not return an SVG layer payload for this prompt. Try refining your prompt or switching aspect ratio.",
          previewDataUrl: pngPreviewDataUrl,
        });
        return;
      }

      res.json({
        svg: svgContent,
        previewDataUrl: pngPreviewDataUrl,
        notes: notes.join("\n").trim() || undefined,
        source: "nano-banana-3",
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string; code?: string };
      const status = typeof errorObj?.status === "number" ? errorObj.status : 500;
      const rawMessage = errorObj?.message || "Failed to generate layered SVG blueprint.";

      if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMessage)) {
        res.status(403).json({
          code: "PERMISSION_DENIED",
          error:
            "Gemini API access was denied. Please verify that a valid, billing-enabled API key is configured in Settings > Secrets.",
        });
        return;
      }

      if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMessage)) {
        res.status(429).json({
          code: "RESOURCE_EXHAUSTED",
          error:
            "Gemini API quota exceeded or paid billing is required for Nano Banana 3. Select a billing-enabled API key in Settings > Secrets.",
        });
        return;
      }

      console.error("[blueprint/svg] Gemini error:", err);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: rawMessage,
      });
    }
  });

  // Unknown API paths must not fall through to the SPA's index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({ code: "NOT_FOUND", error: "Unknown API route." });
  });

  // Vite dev middleware vs production static assets
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      // By default Vite's live-reload socket opens a second port on every interface
      server: { middlewareMode: true, ...(LOCAL_MODE ? { hmr: { server } } : {}) },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, LOCAL_MODE ? "127.0.0.1" : "0.0.0.0", () => {
    if (LOCAL_MODE) {
      console.log("StrataFS can read this computer's drives. Open this private link:");
      console.log(`  http://127.0.0.1:${PORT}/#token=${token}`);
    } else {
      console.log(`StrataFS server listening on http://localhost:${PORT}`);
    }
  });
  server.on("error", (err) => {
    console.error(`Could not listen on port ${PORT}:`, err.message);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error("Failed to start StrataFS server:", err);
  process.exit(1);
});
