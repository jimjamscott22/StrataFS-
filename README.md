# StrataFS — 3D Architectural File System Navigator & Layered Blueprint Studio

**StrataFS** is a modern geometric 3D local file system explorer inspired by Silicon Graphics' classic *Jurassic Park* File System Navigator (`fsn`), paired with an interactive layered SVG blueprint studio powered by **Nano Banana 3** (`gemini-nano-banana-3`).

![StrataFS 3D file system view](docs/img/Strata-FS-Screenshot-1.png)

![Graphify 3D node visualization](docs/img/graphify-3d-nodes.png)

---

## Key Features

- **Whole-Drive Scanning (Local Mode)**
  - Run `bun run local` and open the private link it prints. Pick a drive, or type any folder path, and StrataFS reads the disk directly, with no upload or browser file picker.
  - Each view shows one folder with its 12 largest subfolders; the rest are merged into an "N smaller folders" plinth. Nameplates show size and share. Double-click a folder to go in, press `Backspace` to go up.
  - Search covers the whole drive, not just the folder in view. **Largest Files** lists the 50 largest files at any depth below the current folder, and **All Bookmarks** jumps to any bookmark on the drive.
  - Inspect a file to preview its text (first 32 KB) or image (up to 10 MB). Previews are read from disk on request and stay on this computer; only generating an AI blueprint sends a short excerpt of the text.
  - Explore while the scan is still running. Unreadable items, skipped drives and the 5-million-item limit are reported on screen.
  - Read-only. Sizes are the space used on disk; symlinks are not followed and hard links count once.

- **100% Local Folder Ingestion (Zero Mock Data)**
  - Open any folder from your machine via the **Open Folder** picker (`webkitdirectory`) or drag and drop a folder directly onto the 3D canvas (`webkitGetAsEntry` recursive directory traversal).
  - Optional toggle to skip heavy build/VCS folders (`node_modules`, `.git`, `.next`, `__pycache__`, etc.).
  - Your local files remain private inside your browser session and are never uploaded unless you explicitly generate an AI blueprint for a selected node.

- **Modern Geometric 3D Architecture (Three.js)**
  - **Composite Directory Plinths**: Each directory renders as a multi-part architectural plinth with a grounded foundation skirt, beveled limestone slab, recessed grid deck inlay, brushed anodized aluminum perimeter rails, and a high-anisotropy angled nameplate plaque.
  - **Suspended Skybridges**: Elevated structural walkways connect every parent directory plinth to its child subdirectories. Clicking a bridge flies the camera smoothly to the target subdirectory.
  - **Height-Scaled File Monoliths**: Files stand atop their parent plinth as beveled towers with metallic crown caps, scaled using either **Logarithmic** or **Linear** byte-size scaling and color-coded by file category (`Code`, `Media`, `Documents`, `Data & Config`, `Binaries & Other`).
  - **Calibrated Studio Rendering**: Built with procedural `RoomEnvironment` PMREM reflections, a 3-point warm/cool studio light rig, horizon-matched exponential fog, GPU instancing (`THREE.InstancedMesh`), on-demand rendering (`requestRender()`), and automatic software-WebGL pacing.

- **Full-Scene Theme System (GitHub Dark & Architectural Light)**
  - Starts in **GitHub Dark** (`#0D1117` canvas, `#161B22` surfaces, `#30363D` hairline borders, `#58A6FF` accents) and switches seamlessly to **Architectural Light** via the top-bar theme toggle or by pressing **`T`** (persisted in `localStorage`).
  - Synchronizes the entire experience in-place without resetting the camera: all HUD chrome, Inspector & Blueprint Studio modals, Three.js sky/fog, 3-point lighting, drafting floor grid, plinth slabs, angled directory nameplates, file monolith palettes, and both Local Schematic and Nano Banana 3 SVG blueprints.

- **Ergonomic Spatial Controls**
  - **Orbit / Pan / Zoom**: Drag to orbit, right-drag (or two-finger drag) to pan, scroll to zoom.
  - **Click & Fly**: Single-click any plinth, file monolith, or 3D bookmark flag to select; double-click a directory plinth (or single-click a connecting bridge or breadcrumb segment) to glide the camera smoothly onto that directory.
  - **3D Bookmark Flags & Filter**: Flag important directories or files from the bottom dock, Inspector modal, or by pressing **`B`**. Flagged nodes raise a brushed-brass and amber 3D architectural beacon in the scene (with amber plinth rails and nameplate trim on bookmarked folders), persisted in `localStorage`. Toggle **Bookmarked Only** in the bottom dock to isolate bookmarked nodes and their supporting directory paths.
  - **Collapsible Bottom Dock**: Switch camera presets (`Overview`, `Focus`, `Top-Down`), toggle height scale (`Log` / `Linear`), filter by **Bookmarked Only** or file categories, search across loaded nodes, or press **`H`** to collapse the HUD for an unobstructed view.
  - **Keyboard Shortcuts**: `T` toggles Dark/Light theme, `B` toggles bookmark on the selected node, `H` toggles controls, `Backspace` ascends to the parent directory, `Escape` closes modals or search.

- **Local File Inspector & Editable Layered SVG Blueprint Studio**
  - Inspect metadata and preview local text/code files (up to 32 KB) and images right inside the browser.
  - **Nano Banana 3 Layered SVG Generation**: Generate multi-layer architectural SVG diagrams for any selected file or directory via the server-side `POST /api/blueprint/svg` route (`gemini-nano-banana-3` on `v1beta` with `image_config.task: "svg_layering"`).
  - **Local Schematic & SVG Import**: Also supports instant deterministic local architectural SVG generation and `.svg` file import.
  - **Live Vector Layer Editor**: All SVGs are sanitized with `DOMPurify` (`USE_PROFILES: { svg: true }`) before mounting so you can:
    - Toggle visibility on individual `<g>` layers
    - Reorder `<g>` layers forward/backward in z-order
    - Adjust layer opacity and restyle fill/stroke colors live
    - Edit `<text>` labels and colors in-place
    - Zoom, inspect, and export the customized `.svg`

---

## Architecture Overview

- **Frontend (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 + Three.js (`FileSystemViewport`) + DOMPurify (`BlueprintStudioModal`, `svgLayers.ts`) + client-side folder parser (`fsParser.ts`) and spatial tree layout engine (`spatialLayout.ts`).
- **Backend (`server.ts`)**: Express + Vite middleware serving the SPA on port `3000` and exposing:
  - `GET /api/health` — Server and Gemini configuration status.
  - `/api/fs/*` — Drive scanning (`server/fs/`), in local mode only. The scan index lives in memory, so restarting the server means scanning again. Local mode listens on `127.0.0.1` only, rejects foreign `Host` and `Origin` headers, and requires the token from the startup link.
  - `POST /api/blueprint/svg` — Dedicated `v1beta` `@google/genai` client (`imageBetaAi`) invoking `gemini-nano-banana-3` with `task: "svg_layering"` and decoding the returned `image/svg+xml` payload.

---

## Scanning Your Drives

You need [Bun](https://bun.sh) and Node.js 22.18 or later.

1. Run `bun install` once, then `bun run local`.
2. Open the private link printed in the terminal. The link changes every time the server starts.
3. Pick a drive, or type the full path of a folder.

StrataFS only ever sees what your own account may read. Anything else is counted as unreadable and skipped.

- **Windows**: folders such as `System Volume Information` are unreadable without administrator rights. Junctions are listed but not followed. Network paths (`\\server\share`) are not supported.
- **macOS**: to include protected folders such as Mail, give your terminal app **Full Disk Access** in System Settings > Privacy & Security, then restart it. Without it, macOS may ask for permission folder by folder.
- **Linux**: `/proc`, `/sys`, `/dev` and `/run` are skipped, except for removable drives under `/run/media`.
- **All systems**: other drives mounted inside the scanned one are skipped and listed on screen. Scan them separately.

A scan stops at 5 million items. An index of 3 million items took about 425 MB of memory in a test.

---

## Environment Configuration

Copy `.env.example` to `.env` (or configure secrets in AI Studio **Settings > Secrets**):

```env
# Billing-enabled Gemini API key required for Nano Banana 3 layered SVG generation
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
```

> **Note:** Local 3D folder browsing, file previews, local architectural schematics, and the full interactive SVG layer editor all work without an API key. A paid Gemini API key is only required when clicking **Generate with Nano Banana 3**.

---

## Development & Build Scripts

```bash
# Install dependencies
bun install

# Run full-stack Express + Vite dev server on http://localhost:3000
bun run dev

# Same, plus scanning of this computer's drives (listens on 127.0.0.1 only)
bun run local

# Type-check with TypeScript
bun run lint

# Run the unit tests
bun run test

# Start local mode for real and check it by scanning this computer's system drive
bun run check:local

# Production build
bun run build

# Serve the build with the full server (in PowerShell, first set $env:NODE_ENV = "production")
NODE_ENV=production bun run start

# Preview the built page only, without the server's API
bun run preview
```
