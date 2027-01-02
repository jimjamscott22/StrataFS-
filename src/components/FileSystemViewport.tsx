import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  createFileArchetypeGeometries,
  createFileCapBadgeTexture,
} from "../lib/fileGeometries";
import {
  CATEGORY_SHAPE_SPECS,
  getFileVisualIdentity,
  type FileVisualIdentity,
} from "../lib/fileVisuals";
import { describePlinth, formatBytes } from "../lib/fsParser";
import type { AppTheme, ViewportThemePalette } from "../lib/themes";
import type {
  CameraPreset,
  FileCategory,
  FileNode,
  FSNode,
  LayoutDirectory,
  LayoutFile,
  SceneLayout,
} from "../types/fs";
import { FileExtensionBadge } from "./FileIdentityBadge";

interface FileSystemViewportProps {
  layout: SceneLayout | null;
  theme: AppTheme;
  selectedNodeId: string | null;
  focusedDirId: string | null;
  activeCategory: FileCategory | "all";
  bookmarkedIds: Set<string>;
  bookmarkedOnly: boolean;
  cameraCommand: { preset: CameraPreset; nonce: number } | null;
  /** The layout refreshes in place while a drive is scanned; keep the camera where it is. */
  keepCameraOnRefresh?: boolean;
  onSelectNode: (nodeId: string | null) => void;
  onFocusDirectory: (dirId: string) => void;
  onHoverNode?: (node: FSNode | null) => void;
}

interface HoverTooltip {
  name: string;
  subtitle: string;
  file?: FileNode;
  x: number;
  y: number;
}

// Reusable module-scope math objects (zero per-frame GC)
const _tmpMat4 = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _mouse = new THREE.Vector2();
const _dirVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Subzero/i.test(gpu);
  } catch {
    return true;
  }
}

function createDraftingFloorTexture(
  palette: ViewportThemePalette,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = palette.floorBase;
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural minor grid
  ctx.strokeStyle = palette.floorMinorGrid;
  ctx.lineWidth = 1;
  const step = size / 8;
  for (let i = 0; i <= 8; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major structural axis line
  ctx.strokeStyle = palette.floorMajorGrid;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, size - 1.5, size - 1.5);

  // Crisp drafting crosshair at corner
  ctx.strokeStyle = palette.floorCrosshair;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 10);
  ctx.lineTo(0, 0);
  ctx.lineTo(10, 0);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(60, 60);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createPlinthDeckTexture(
  palette: ViewportThemePalette,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = palette.deckBase;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = palette.deckMinorGrid;
  ctx.lineWidth = 1;
  const step = size / 4;
  for (let i = 1; i < 4; i++) {
    const p = i * step + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.deckBorder;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createNameplateTexture(
  title: string,
  meta: string,
  isHighlighted: boolean,
  isBookmarked: boolean,
  palette: ViewportThemePalette,
  maxAnisotropy: number,
  largeText = false
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = isHighlighted ? palette.nameplateBgActive : palette.nameplateBg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = isHighlighted
    ? palette.nameplateBorderActive
    : isBookmarked
      ? palette.nameplateBorderBookmarked
      : palette.nameplateBorder;
  ctx.lineWidth = isBookmarked && !isHighlighted ? 6 : 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  // Subtle architectural corner tick (amber when bookmarked, theme accent otherwise)
  ctx.fillStyle = isBookmarked
    ? palette.nameplateTickBookmarked
    : isHighlighted
      ? palette.nameplateTickActive
      : palette.nameplateTick;
  ctx.fillRect(18, 22, 6, 68);

  const maxTitle = largeText ? 20 : 26;
  const clippedTitle = title.length > maxTitle ? `${title.slice(0, maxTitle - 2)}…` : title;
  ctx.fillStyle = isHighlighted ? palette.nameplateTitleActive : palette.nameplateTitle;
  ctx.font = `600 ${largeText ? 42 : 32}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(clippedTitle, 38, largeText ? 36 : 44);

  ctx.fillStyle = isHighlighted ? palette.nameplateMetaActive : palette.nameplateMeta;
  ctx.font = `500 ${largeText ? 34 : 20}px "IBM Plex Mono", monospace`;
  ctx.fillText(meta, 38, largeText ? 80 : 82);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createFlagBladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.46, 0.08);
  shape.lineTo(0.36, 0.2);
  shape.lineTo(0.46, 0.32);
  shape.lineTo(0, 0.36);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
    steps: 1,
  });
  geom.translate(0, -0.18, -0.0225);
  geom.computeVertexNormals();
  return geom;
}

function composeFileBadgeMatrix(
  lf: LayoutFile,
  identity: FileVisualIdentity,
  outMat: THREE.Matrix4
): void {
  const minSpan = Math.min(lf.width, lf.depth);
  if (identity.archetype === "folio") {
    // Sit flush on the slanted lectern roof (drops from 1.0 at back to 0.80 at front)
    const tilt = Math.atan2(0.2 * lf.height, 0.9 * lf.depth);
    const lift = 0.016;
    _tmpPos.set(
      lf.x,
      lf.y + lf.height * 0.9 + Math.cos(tilt) * lift,
      lf.z + Math.sin(tilt) * lift
    );
    _tmpEuler.set(-Math.PI / 2 + tilt, 0, 0);
    _tmpQuat.setFromEuler(_tmpEuler);
    const badgeScale = minSpan * 0.68;
    _tmpScale.set(badgeScale, badgeScale, 1);
  } else {
    const scaleFactor =
      identity.archetype === "tower"
        ? 0.68
        : identity.archetype === "strata"
          ? 0.62
          : 0.64;
    _tmpPos.set(lf.x, lf.y + lf.height + 0.014, lf.z);
    _tmpEuler.set(-Math.PI / 2, 0, 0);
    _tmpQuat.setFromEuler(_tmpEuler);
    const badgeScale = minSpan * scaleFactor;
    _tmpScale.set(badgeScale, badgeScale, 1);
  }
  outMat.compose(_tmpPos, _tmpQuat, _tmpScale);
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.userData.sharedGeometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material && !mesh.userData.sharedMaterial) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => {
          const mat = m as THREE.MeshStandardMaterial;
          if (mat.map && !mat.userData?.sharedTexture) mat.map.dispose();
          mat.dispose();
        });
      } else {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.map && !mat.userData?.sharedTexture) mat.map.dispose();
        mat.dispose();
      }
    }
  });
}

export function FileSystemViewport({
  layout,
  theme,
  selectedNodeId,
  focusedDirId,
  activeCategory,
  bookmarkedIds,
  bookmarkedOnly,
  cameraCommand,
  keepCameraOnRefresh = false,
  onSelectNode,
  onFocusDirectory,
  onHoverNode,
}: FileSystemViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [tooltip, setTooltip] = useState<HoverTooltip | null>(null);

  // Refs for stable callbacks inside single-mount WebGL lifecycle
  const callbacksRef = useRef({ onSelectNode, onFocusDirectory, onHoverNode });
  callbacksRef.current = { onSelectNode, onFocusDirectory, onHoverNode };

  const layoutRef = useRef<SceneLayout | null>(layout);
  layoutRef.current = layout;

  const themeRef = useRef<AppTheme>(theme);
  themeRef.current = theme;

  const selectedRef = useRef<string | null>(selectedNodeId);
  selectedRef.current = selectedNodeId;

  const focusedRef = useRef<string | null>(focusedDirId);
  focusedRef.current = focusedDirId;

  const categoryRef = useRef<FileCategory | "all">(activeCategory);
  categoryRef.current = activeCategory;

  const bookmarkedRef = useRef<Set<string>>(bookmarkedIds);
  bookmarkedRef.current = bookmarkedIds;

  const bookmarkedOnlyRef = useRef<boolean>(bookmarkedOnly);
  bookmarkedOnlyRef.current = bookmarkedOnly;

  // Imperative handles exposed from the WebGL setup effect
  const engineRef = useRef<{
    rebuildScene: (nextLayout: SceneLayout | null) => void;
    rebuildBookmarks: () => void;
    updateVisualStates: () => void;
    applyTheme: (nextTheme: AppTheme) => void;
    flyToDirectory: (dir: LayoutDirectory, mode?: "focus" | "topdown") => void;
    flyToOverview: (targetLayout: SceneLayout | null) => void;
    requestRender: () => void;
  } | null>(null);

  // Single-mount Three.js scene lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialPalette = themeRef.current.viewport;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialPalette.background);
    scene.fog = new THREE.FogExp2(initialPalette.fog, initialPalette.fogDensity);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 450);
    camera.position.set(11, 10, 15);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
      });
    } catch {
      // No WebGL: engineRef stays null, and the rest of the app works without the scene
      setUnavailable(true);
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialPalette.exposure;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Procedural RoomEnvironment studio reflection map on all devices
    const buildEnvironment = () => {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const rt = pmremGenerator.fromScene(roomEnv, 0.04);
      roomEnv.dispose();
      pmremGenerator.dispose();
      return rt;
    };
    let envRT = buildEnvironment();
    scene.environment = envRT.texture;

    // 3-Point Architectural Studio Lighting (warm key + cool hemisphere + cool rim)
    const hemiLight = new THREE.HemisphereLight(
      initialPalette.hemiSky,
      initialPalette.hemiGround,
      initialPalette.hemiIntensity
    );
    scene.add(hemiLight);

    const shadowMapDim = renderer.capabilities.maxTextureSize >= 4096 ? 2048 : 1024;
    const keyLight = new THREE.DirectionalLight(
      initialPalette.keyColor,
      initialPalette.keyIntensity
    );
    keyLight.position.set(22, 36, 20);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(shadowMapDim, shadowMapDim);
    keyLight.shadow.radius = 2;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 160;
    keyLight.shadow.camera.left = -45;
    keyLight.shadow.camera.right = 45;
    keyLight.shadow.camera.top = 45;
    keyLight.shadow.camera.bottom = -45;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(
      initialPalette.rimColor,
      initialPalette.rimIntensity
    );
    rimLight.position.set(-24, 18, -26);
    scene.add(rimLight);

    // Infinite architectural drafting floor plane
    let floorTexture = createDraftingFloorTexture(initialPalette, maxAnisotropy);
    const floorGeom = new THREE.PlaneGeometry(420, 420);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTexture,
      roughness: 0.92,
      metalness: 0.0,
    });
    const floorMesh = new THREE.Mesh(floorGeom, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.01;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Subtle origin compass marker for empty studio arrival
    const originGroup = new THREE.Group();
    const ringGeom = new THREE.RingGeometry(2.1, 2.22, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: initialPalette.originRing,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const originRing = new THREE.Mesh(ringGeom, ringMat);
    originRing.rotation.x = -Math.PI / 2;
    originRing.position.y = 0.01;
    originGroup.add(originRing);
    scene.add(originGroup);

    // Dynamic world root where folder architecture mounts
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    // Dedicated sub-group for 3D architectural bookmark flag beacons
    const bookmarkGroup = new THREE.Group();
    scene.add(bookmarkGroup);

    // Selection & hover architectural wireframe brackets
    const highlightGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const selectHighlightMat = new THREE.LineBasicMaterial({
      color: initialPalette.selectHighlight,
    });
    const selectHighlight = new THREE.LineSegments(highlightGeom, selectHighlightMat);
    selectHighlight.visible = false;
    scene.add(selectHighlight);

    const hoverHighlightMat = new THREE.LineBasicMaterial({
      color: initialPalette.hoverHighlight,
    });
    const hoverHighlight = new THREE.LineSegments(highlightGeom, hoverHighlightMat);
    hoverHighlight.visible = false;
    scene.add(hoverHighlight);

    // Shared geometries & materials for efficiency
    const archetypeGeoms = createFileArchetypeGeometries();
    const sharedBaseCollarGeom = new THREE.BoxGeometry(1.0, 0.055, 1.0);
    const sharedBadgeGeom = new THREE.PlaneGeometry(1, 1);
    const sharedFlagBladeGeom = createFlagBladeGeometry();
    const sharedMastGeom = new THREE.CylinderGeometry(0.024, 0.028, 1, 12);
    const sharedCollarGeom = new THREE.CylinderGeometry(0.085, 0.11, 0.07, 16);
    let sharedDeckTexture = createPlinthDeckTexture(initialPalette, maxAnisotropy);

    const foundationMat = new THREE.MeshStandardMaterial({
      color: initialPalette.foundation,
      roughness: 0.78,
      metalness: 0.06,
    });
    const plinthSlabMat = new THREE.MeshStandardMaterial({
      color: initialPalette.plinthSlab,
      roughness: 0.44,
      metalness: 0.04,
    });
    const plinthDeckMat = new THREE.MeshStandardMaterial({
      map: sharedDeckTexture,
      roughness: 0.65,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    plinthDeckMat.userData = { sharedTexture: true };

    const trimDefaultMat = new THREE.MeshStandardMaterial({
      color: initialPalette.trimDefault,
      roughness: 0.28,
      metalness: 0.72,
    });
    const trimActiveMat = new THREE.MeshStandardMaterial({
      color: initialPalette.trimActive,
      roughness: 0.25,
      metalness: 0.45,
      emissive: new THREE.Color(initialPalette.trimActiveEmissive),
      emissiveIntensity: 0.2,
    });
    const trimBookmarkedMat = new THREE.MeshStandardMaterial({
      color: initialPalette.trimBookmarked,
      roughness: 0.26,
      metalness: 0.62,
      emissive: new THREE.Color(initialPalette.trimBookmarkedEmissive),
      emissiveIntensity: 0.16,
    });
    const bridgeBeamMat = new THREE.MeshStandardMaterial({
      color: initialPalette.bridgeBeam,
      roughness: 0.38,
      metalness: 0.42,
    });
    const bridgeRailMat = new THREE.MeshStandardMaterial({
      color: initialPalette.bridgeRail,
      roughness: 0.3,
      metalness: 0.35,
    });
    const bridgePierMat = new THREE.MeshStandardMaterial({
      color: initialPalette.bridgePier,
      roughness: 0.52,
      metalness: 0.35,
    });
    const beaconMastMat = new THREE.MeshStandardMaterial({
      color: initialPalette.beaconMast,
      roughness: 0.24,
      metalness: 0.82,
    });
    const beaconCollarMat = new THREE.MeshStandardMaterial({
      color: initialPalette.beaconCollar,
      roughness: 0.42,
      metalness: 0.58,
    });
    const beaconFlagMat = new THREE.MeshStandardMaterial({
      color: initialPalette.beaconFlag,
      roughness: 0.32,
      metalness: 0.14,
      emissive: new THREE.Color(initialPalette.beaconFlagEmissive),
      emissiveIntensity: 0.18,
    });

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minPolarAngle = 0.08;
    controls.minDistance = 2.5;
    controls.maxDistance = 160;
    controls.target.set(0, 0.5, 0);
    controls.update();

    container.appendChild(renderer.domElement);

    // Camera transition state
    let transitionActive = false;
    const transitionCamTarget = new THREE.Vector3();
    const transitionLookTarget = new THREE.Vector3();
    let lastFrameTime = performance.now();

    // Cancel scripted camera flight immediately when user starts orbiting/panning
    controls.addEventListener("start", () => {
      transitionActive = false;
    });

    // On-demand render scheduler with software-WebGL fence pacing
    let frameId = 0;
    let disposed = false;
    let isContextLost = false;
    let shadowsDisabledByFallback = false;
    let shadowFallbackInFlight = false;
    let renderBusy = false;
    let renderDirty = false;

    const isGlUnavailable = () =>
      disposed || isContextLost || renderer.getContext().isContextLost();

    // Guard shader validation errors (e.g. mid-frame context loss or drivers rejecting depth/PCF shadow shaders)
    renderer.debug.onShaderError = (gl, program, glVertexShader, glFragmentShader) => {
      if (gl.isContextLost() || isContextLost || disposed) {
        if (!isContextLost && !disposed) {
          isContextLost = true;
          setContextLost(true);
        }
        return;
      }

      const programLog = (gl.getProgramInfoLog(program) || "").trim();
      const vertexLog = (gl.getShaderInfoLog(glVertexShader) || "").trim();
      const fragmentLog = (gl.getShaderInfoLog(glFragmentShader) || "").trim();
      const hasNoLogs = !programLog && !vertexLog && !fragmentLog;

      // Ignore remaining empty-log errors from the same in-flight frame while switching off shadows
      if (shadowFallbackInFlight && hasNoLogs) {
        return;
      }

      // If shadows are active and the GPU driver rejected linking with an empty log,
      // gracefully disable shadow maps so the scene renders cleanly instead of looping GL_INVALID_OPERATION.
      if (renderer.shadowMap.enabled && !shadowsDisabledByFallback && hasNoLogs) {
        shadowsDisabledByFallback = true;
        shadowFallbackInFlight = true;
        renderer.shadowMap.enabled = false;
        keyLight.castShadow = false;
        if (keyLight.shadow.map) {
          keyLight.shadow.map.dispose();
          keyLight.shadow.map = null;
        }
        scene.traverse((obj) => {
          const mat = (obj as THREE.Mesh).material;
          if (!mat) return;
          if (Array.isArray(mat)) {
            mat.forEach((m) => {
              m.needsUpdate = true;
            });
          } else {
            mat.needsUpdate = true;
          }
        });
        renderDirty = true;
        return;
      }

      console.error(
        `THREE.WebGLProgram: Shader Error ${gl.getError()} - VALIDATE_STATUS ${gl.getProgramParameter(program, gl.VALIDATE_STATUS)}`,
        { programLog, vertexLog, fragmentLog }
      );
    };

    function afterDraw(cb: () => void) {
      if (isGlUnavailable()) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== "function") {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isGlUnavailable()) {
          if (sync && !gl.isContextLost()) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (isGlUnavailable()) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (isGlUnavailable()) {
          renderBusy = false;
          return;
        }
        renderDirty = false;

        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;

        let needsMoreFrames = false;

        if (transitionActive) {
          if (isSoftwareGl) {
            // Smooth multi-step glide even on software GL without starving
            camera.position.lerp(transitionCamTarget, 0.35);
            controls.target.lerp(transitionLookTarget, 0.35);
          } else {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, transitionCamTarget.x, 7, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, transitionCamTarget.y, 7, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, transitionCamTarget.z, 7, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, transitionLookTarget.x, 7, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, transitionLookTarget.y, 7, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, transitionLookTarget.z, 7, dt);
          }

          const camDist = camera.position.distanceTo(transitionCamTarget);
          const lookDist = controls.target.distanceTo(transitionLookTarget);
          if (camDist < 0.03 && lookDist < 0.03) {
            camera.position.copy(transitionCamTarget);
            controls.target.copy(transitionLookTarget);
            transitionActive = false;
          } else {
            needsMoreFrames = true;
          }
        }

        const dampingChanged = controls.update();
        if (controls.enableDamping && dampingChanged) {
          needsMoreFrames = true;
        }

        if (isGlUnavailable()) {
          renderBusy = false;
          return;
        }
        renderer.render(scene, camera);
        shadowFallbackInFlight = false;

        const done = () => {
          renderBusy = false;
          if (!isGlUnavailable() && (renderDirty || needsMoreFrames)) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    controls.addEventListener("change", () => {
      requestRender();
    });

    // Picking & scene index references
    let worldPickables: THREE.Object3D[] = [];
    let beaconPickables: THREE.Object3D[] = [];
    let fileBatches: Array<{
      category: FileCategory;
      mesh: THREE.InstancedMesh;
      files: LayoutFile[];
      identities: FileVisualIdentity[];
    }> = [];
    let fileBaseCollarMesh: THREE.InstancedMesh | null = null;
    let renderedFiles: LayoutFile[] = [];
    let renderedIdentities: FileVisualIdentity[] = [];
    let badgeBatches: Array<{
      tag: string;
      headerHex: string;
      accentHex: string;
      mesh: THREE.InstancedMesh;
      material: THREE.MeshStandardMaterial;
      files: LayoutFile[];
      identities: FileVisualIdentity[];
    }> = [];
    const dirGroups = new Map<string, THREE.Group>();
    const bridgeEntries: Array<{
      group: THREE.Group;
      pier: THREE.Mesh | null;
      parentId: string;
      childId: string;
    }> = [];
    const dirTrimMeshes = new Map<string, THREE.Mesh[]>();
    const dirSignMeshes = new Map<
      string,
      { mesh: THREE.Mesh; dir: LayoutDirectory; highlighted: boolean; bookmarked: boolean }
    >();

    function computeVisibleDirSet(
      currentLayout: SceneLayout,
      bookmarks: Set<string>
    ): Set<string> {
      const visible = new Set<string>();
      const addAncestors = (dirId: string | null) => {
        let curId = dirId;
        while (curId && !visible.has(curId)) {
          visible.add(curId);
          const d = currentLayout.dirMap.get(curId);
          curId = d?.node.parentId ?? null;
        }
      };

      for (const id of bookmarks) {
        if (currentLayout.dirMap.has(id)) {
          addAncestors(id);
        } else {
          const lf = currentLayout.fileMap.get(id);
          if (lf) {
            addAncestors(lf.dirId);
          }
        }
      }
      return visible;
    }

    function rebuildBookmarks() {
      disposeObjectTree(bookmarkGroup);
      bookmarkGroup.clear();
      beaconPickables = [];

      const currentLayout = layoutRef.current;
      const bookmarks = bookmarkedRef.current;
      if (!currentLayout || bookmarks.size === 0) {
        requestRender();
        return;
      }

      const mountBeacon = (
        x: number,
        baseY: number,
        z: number,
        mastHeight: number,
        flagScale: number,
        pickType: "directory" | "file",
        nodeId: string
      ) => {
        const pin = new THREE.Group();
        pin.position.set(x, baseY, z);

        // Part 1: Grounded chamfered base collar
        const collar = new THREE.Mesh(sharedCollarGeom, beaconCollarMat);
        collar.position.y = 0.035;
        collar.scale.setScalar(flagScale);
        collar.userData = { sharedGeometry: true, sharedMaterial: true, pickType, nodeId };
        pin.add(collar);

        // Part 2: Slender brushed-brass vertical mast
        const mast = new THREE.Mesh(sharedMastGeom, beaconMastMat);
        mast.position.y = mastHeight / 2;
        mast.scale.set(flagScale, mastHeight, flagScale);
        mast.castShadow = !isSoftwareGl;
        mast.userData = { sharedGeometry: true, sharedMaterial: true, pickType, nodeId };
        pin.add(mast);

        // Part 3: Crisp beveled amber architectural flag pennant
        const flag = new THREE.Mesh(sharedFlagBladeGeom, beaconFlagMat);
        flag.position.set(0.01, mastHeight - 0.17 * flagScale, 0);
        flag.rotation.y = -Math.PI / 6;
        flag.scale.setScalar(flagScale);
        flag.castShadow = !isSoftwareGl;
        flag.userData = { sharedGeometry: true, sharedMaterial: true, pickType, nodeId };
        pin.add(flag);

        beaconPickables.push(flag, mast, collar);
        bookmarkGroup.add(pin);
      };

      for (const id of bookmarks) {
        const ld = currentLayout.dirMap.get(id);
        if (ld) {
          mountBeacon(
            ld.x + ld.width / 2 - 0.34,
            ld.y + ld.plinthHeight + 0.015,
            ld.z + ld.depth / 2 - 0.34,
            1.15,
            1.1,
            "directory",
            ld.node.id
          );
          continue;
        }
        const lf = currentLayout.fileMap.get(id);
        if (lf) {
          mountBeacon(
            lf.x,
            lf.y + lf.height + 0.045,
            lf.z,
            0.78,
            0.85,
            "file",
            lf.node.id
          );
        }
      }

      requestRender();
    }

    function updateVisualStates() {
      const currentLayout = layoutRef.current;
      const selId = selectedRef.current;
      const focId = focusedRef.current;
      const activeCat = categoryRef.current;
      const bookmarks = bookmarkedRef.current;
      const onlyBookmarked = bookmarkedOnlyRef.current;

      const visibleDirSet =
        currentLayout && onlyBookmarked
          ? computeVisibleDirSet(currentLayout, bookmarks)
          : null;

      // Update directory visibility, trims, and nameplate highlight/bookmark accents
      for (const [dirId, trims] of dirTrimMeshes.entries()) {
        const dirGroup = dirGroups.get(dirId);
        const isVisible = !visibleDirSet || visibleDirSet.has(dirId);
        if (dirGroup) {
          dirGroup.visible = isVisible;
        }

        const isActive = dirId === selId || dirId === focId;
        const isBookmarked = bookmarks.has(dirId);
        const targetMat = isActive
          ? trimActiveMat
          : isBookmarked
            ? trimBookmarkedMat
            : trimDefaultMat;
        for (const m of trims) {
          m.material = targetMat;
        }

        const signEntry = dirSignMeshes.get(dirId);
        if (
          signEntry &&
          (signEntry.highlighted !== isActive || signEntry.bookmarked !== isBookmarked)
        ) {
          signEntry.highlighted = isActive;
          signEntry.bookmarked = isBookmarked;
          const oldMat = signEntry.mesh.material as THREE.MeshStandardMaterial;
          if (oldMat.map) oldMat.map.dispose();
          const itemLabel = describePlinth(signEntry.dir.node);
          oldMat.map = createNameplateTexture(
            signEntry.dir.node.name,
            itemLabel,
            isActive,
            isBookmarked,
            themeRef.current.viewport,
            maxAnisotropy,
            Boolean(signEntry.dir.node.drive)
          );
          oldMat.needsUpdate = true;
        }
      }

      // Update bridge visibility in bookmarked-only mode
      for (const entry of bridgeEntries) {
        const showBridge =
          !visibleDirSet ||
          (visibleDirSet.has(entry.parentId) && visibleDirSet.has(entry.childId));
        entry.group.visible = showBridge;
        if (entry.pier) entry.pier.visible = showBridge;
      }

      // Update per-archetype file monoliths, accent base collars, and top-cap extension badges
      const palette = themeRef.current.viewport;
      _tmpQuat.identity();

      for (const batch of fileBatches) {
        for (let i = 0; i < batch.files.length; i++) {
          const lf = batch.files[i];
          const identity = batch.identities[i];
          const isBookmarked = bookmarks.has(lf.node.id);
          const showFile = !onlyBookmarked || isBookmarked;

          if (showFile) {
            _tmpPos.set(lf.x, lf.y + 0.032, lf.z);
            _tmpScale.set(lf.width, Math.max(0.24, lf.height - 0.032), lf.depth);
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
            batch.mesh.setMatrixAt(i, _tmpMat4);
          } else {
            _tmpPos.set(0, -100, 0);
            _tmpScale.set(0, 0, 0);
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
            batch.mesh.setMatrixAt(i, _tmpMat4);
          }

          const isMatch = activeCat === "all" || lf.node.category === activeCat;
          const isSelected = lf.node.id === selId;

          if (isSelected) {
            _tmpColor.set(palette.selectedFile);
          } else if (isMatch) {
            _tmpColor.set(identity.variedHex);
          } else {
            _tmpColor.set(palette.subduedFile);
          }
          batch.mesh.setColorAt(i, _tmpColor);
        }
        batch.mesh.instanceMatrix.needsUpdate = true;
        if (batch.mesh.instanceColor) {
          batch.mesh.instanceColor.needsUpdate = true;
        }
      }

      if (fileBaseCollarMesh && renderedFiles.length > 0) {
        _tmpQuat.identity();
        for (let i = 0; i < renderedFiles.length; i++) {
          const lf = renderedFiles[i];
          const identity = renderedIdentities[i];
          const isBookmarked = bookmarks.has(lf.node.id);
          const showFile = !onlyBookmarked || isBookmarked;

          if (showFile) {
            _tmpPos.set(lf.x, lf.y + 0.028, lf.z);
            _tmpScale.set(lf.width * 1.02, 1, lf.depth * 1.02);
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
            fileBaseCollarMesh.setMatrixAt(i, _tmpMat4);
          } else {
            _tmpPos.set(0, -100, 0);
            _tmpScale.set(0, 0, 0);
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
            fileBaseCollarMesh.setMatrixAt(i, _tmpMat4);
          }

          const isMatch = activeCat === "all" || lf.node.category === activeCat;
          const isSelected = lf.node.id === selId;

          if (isSelected) {
            _tmpColor.set(palette.selectedFile);
          } else if (isBookmarked) {
            _tmpColor.set(palette.beaconFlag);
          } else if (isMatch) {
            _tmpColor.set(identity.accentHex);
          } else {
            _tmpColor.set(palette.subduedFile);
          }
          fileBaseCollarMesh.setColorAt(i, _tmpColor);
        }
        fileBaseCollarMesh.instanceMatrix.needsUpdate = true;
        if (fileBaseCollarMesh.instanceColor) {
          fileBaseCollarMesh.instanceColor.needsUpdate = true;
        }
      }

      for (const bBatch of badgeBatches) {
        for (let i = 0; i < bBatch.files.length; i++) {
          const lf = bBatch.files[i];
          const identity = bBatch.identities[i];
          const isBookmarked = bookmarks.has(lf.node.id);
          const isMatch = activeCat === "all" || lf.node.category === activeCat;
          const isSelected = lf.node.id === selId;
          const showBadge = (!onlyBookmarked || isBookmarked) && (isMatch || isSelected);

          if (showBadge) {
            composeFileBadgeMatrix(lf, identity, _tmpMat4);
            bBatch.mesh.setMatrixAt(i, _tmpMat4);
          } else {
            _tmpPos.set(0, -100, 0);
            _tmpQuat.identity();
            _tmpScale.set(0, 0, 0);
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
            bBatch.mesh.setMatrixAt(i, _tmpMat4);
          }
        }
        bBatch.mesh.instanceMatrix.needsUpdate = true;
      }

      // Position selection wireframe bracket (hide if selected node is filtered out)
      if (currentLayout && selId) {
        const lf = currentLayout.fileMap.get(selId);
        const ld = currentLayout.dirMap.get(selId);
        if (lf && (!onlyBookmarked || bookmarks.has(lf.node.id))) {
          selectHighlight.position.set(lf.x, lf.y + lf.height / 2, lf.z);
          selectHighlight.scale.set(lf.width + 0.12, lf.height + 0.14, lf.depth + 0.12);
          selectHighlight.visible = true;
        } else if (ld && (!visibleDirSet || visibleDirSet.has(ld.node.id))) {
          selectHighlight.position.set(ld.x, ld.y + ld.plinthHeight / 2, ld.z);
          selectHighlight.scale.set(ld.width + 0.18, ld.plinthHeight + 0.14, ld.depth + 0.18);
          selectHighlight.visible = true;
        } else {
          selectHighlight.visible = false;
        }
      } else {
        selectHighlight.visible = false;
      }

      requestRender();
    }

    function rebuildScene(nextLayout: SceneLayout | null) {
      disposeObjectTree(worldGroup);
      worldGroup.clear();
      disposeObjectTree(bookmarkGroup);
      bookmarkGroup.clear();
      worldPickables = [];
      beaconPickables = [];
      fileBatches = [];
      fileBaseCollarMesh = null;
      renderedFiles = [];
      renderedIdentities = [];
      badgeBatches = [];
      dirGroups.clear();
      bridgeEntries.length = 0;
      dirTrimMeshes.clear();
      dirSignMeshes.clear();
      hoverHighlight.visible = false;
      selectHighlight.visible = false;

      if (!nextLayout) {
        originGroup.visible = true;
        requestRender();
        return;
      }

      originGroup.visible = false;

      // Update key light shadow frustum to tightly cover the loaded folder architecture
      const halfSpan = Math.min(95, Math.max(24, nextLayout.bounds.span * 0.72));
      keyLight.position.set(
        nextLayout.bounds.centerX + halfSpan * 0.65,
        Math.max(30, halfSpan * 1.15),
        nextLayout.bounds.centerZ + halfSpan * 0.55
      );
      keyLight.target.position.set(nextLayout.bounds.centerX, 0, nextLayout.bounds.centerZ);
      keyLight.target.updateMatrixWorld();
      keyLight.shadow.camera.left = -halfSpan;
      keyLight.shadow.camera.right = halfSpan;
      keyLight.shadow.camera.top = halfSpan;
      keyLight.shadow.camera.bottom = -halfSpan;
      keyLight.shadow.camera.far = halfSpan * 4.5;
      keyLight.shadow.camera.updateProjectionMatrix();

      // 1. Build composite multi-part Directory Plinths
      for (const dir of nextLayout.directories) {
        const group = new THREE.Group();
        group.position.set(dir.x, 0, dir.z);

        // Part A: Grounded Foundation Pedestal (extends flush to y = 0 so nothing floats)
        const foundHeight = Math.max(0.14, dir.y + dir.plinthHeight * 0.35);
        const foundGeom = new THREE.BoxGeometry(dir.width + 0.24, foundHeight, dir.depth + 0.24);
        const foundMesh = new THREE.Mesh(foundGeom, foundationMat);
        foundMesh.userData = { sharedMaterial: true, pickType: "directory", nodeId: dir.node.id };
        foundMesh.position.y = foundHeight / 2;
        foundMesh.castShadow = !isSoftwareGl;
        foundMesh.receiveShadow = true;
        group.add(foundMesh);

        // Part B: Primary Limestone Architectural Slab
        const slabHeight = dir.plinthHeight * 0.72;
        const slabGeom = new THREE.BoxGeometry(dir.width, slabHeight, dir.depth);
        const slabMesh = new THREE.Mesh(slabGeom, plinthSlabMat);
        slabMesh.userData = { sharedMaterial: true, pickType: "directory", nodeId: dir.node.id };
        slabMesh.position.y = dir.y + dir.plinthHeight - slabHeight / 2;
        slabMesh.castShadow = !isSoftwareGl;
        slabMesh.receiveShadow = true;
        group.add(slabMesh);
        worldPickables.push(slabMesh);

        // Part C: Recessed Drafting Deck Inlay (offset +0.012 above slab to prevent Z-fighting)
        const inlayGeom = new THREE.PlaneGeometry(dir.width - 0.32, dir.depth - 0.32);
        const inlayMesh = new THREE.Mesh(inlayGeom, plinthDeckMat);
        inlayMesh.userData = { sharedMaterial: true };
        inlayMesh.rotation.x = -Math.PI / 2;
        inlayMesh.position.y = dir.y + dir.plinthHeight + 0.012;
        inlayMesh.receiveShadow = true;
        group.add(inlayMesh);

        // Part D: Brushed Anodized Perimeter Trim Rails (4 crisp chamfered edge bars)
        const trimThick = 0.06;
        const trimY = dir.y + dir.plinthHeight + 0.01;
        const trimFront = new THREE.Mesh(
          new THREE.BoxGeometry(dir.width + 0.04, trimThick, trimThick),
          trimDefaultMat
        );
        trimFront.position.set(0, trimY, dir.depth / 2);
        const trimBack = new THREE.Mesh(
          new THREE.BoxGeometry(dir.width + 0.04, trimThick, trimThick),
          trimDefaultMat
        );
        trimBack.position.set(0, trimY, -dir.depth / 2);
        const trimLeft = new THREE.Mesh(
          new THREE.BoxGeometry(trimThick, trimThick, dir.depth + 0.04),
          trimDefaultMat
        );
        trimLeft.position.set(-dir.width / 2, trimY, 0);
        const trimRight = new THREE.Mesh(
          new THREE.BoxGeometry(trimThick, trimThick, dir.depth + 0.04),
          trimDefaultMat
        );
        trimRight.position.set(dir.width / 2, trimY, 0);

        const trims = [trimFront, trimBack, trimLeft, trimRight];
        for (const t of trims) {
          t.userData = { sharedMaterial: true };
          group.add(t);
        }
        dirTrimMeshes.set(dir.node.id, trims);

        // Part E: Angled Front Architectural Nameplate Sign
        const signW = dir.node.drive ? 4.6 : Math.min(dir.width - 0.25, 3.2);
        const signH = signW * (112 / 512);
        const itemLabel = describePlinth(dir.node);
        const signTex = createNameplateTexture(
          dir.node.name,
          itemLabel,
          false,
          false,
          themeRef.current.viewport,
          maxAnisotropy,
          Boolean(dir.node.drive)
        );
        // Drive nameplates carry the sizes and are read from afar: no glare, no fog
        const signMat = dir.node.drive
          ? new THREE.MeshBasicMaterial({ map: signTex, fog: false, toneMapped: false })
          : new THREE.MeshStandardMaterial({
              map: signTex,
              roughness: 0.9,
              metalness: 0.0,
              envMapIntensity: 0.12,
            });
        const signGeom = new THREE.BoxGeometry(signW, signH, 0.06);
        const signMesh = new THREE.Mesh(signGeom, signMat);
        signMesh.position.set(0, dir.y + dir.plinthHeight * 0.45, dir.depth / 2 + 0.22);
        signMesh.rotation.x = -Math.PI / 5;
        signMesh.castShadow = !isSoftwareGl;
        signMesh.userData = { pickType: "directory", nodeId: dir.node.id };
        group.add(signMesh);
        worldPickables.push(signMesh);
        dirSignMeshes.set(dir.node.id, {
          mesh: signMesh,
          dir,
          highlighted: false,
          bookmarked: false,
        });

        dirGroups.set(dir.node.id, group);
        worldGroup.add(group);
      }

      // 2. Build Elevated Architectural Walkway Bridges (Parent -> Child Plinths)
      for (const bridge of nextLayout.bridges) {
        const start = new THREE.Vector3(bridge.startX, bridge.startY, bridge.startZ);
        const end = new THREE.Vector3(bridge.endX, bridge.endY, bridge.endZ);
        const mid = start.clone().add(end).multiplyScalar(0.5);
        _dirVec.subVectors(end, start);
        const spanLen = _dirVec.length();

        const bGroup = new THREE.Group();
        bGroup.position.copy(mid);
        bGroup.lookAt(end);

        // Main structural beam
        const deckGeom = new THREE.BoxGeometry(0.42, 0.12, spanLen);
        const deckMesh = new THREE.Mesh(deckGeom, bridgeBeamMat);
        deckMesh.userData = {
          sharedMaterial: true,
          pickType: "bridge",
          childId: bridge.childId,
        };
        deckMesh.castShadow = !isSoftwareGl;
        deckMesh.receiveShadow = true;
        bGroup.add(deckMesh);
        worldPickables.push(deckMesh);

        // Center cobalt architectural guide inlay
        const guideGeom = new THREE.BoxGeometry(0.08, 0.025, spanLen);
        const guideMesh = new THREE.Mesh(guideGeom, bridgeRailMat);
        guideMesh.position.y = 0.068;
        guideMesh.userData = { sharedMaterial: true };
        bGroup.add(guideMesh);

        worldGroup.add(bGroup);

        // Mid-span structural pier grounded flush to y = 0
        let pierMesh: THREE.Mesh | null = null;
        if (mid.y > 0.1) {
          const pierGeom = new THREE.BoxGeometry(0.18, mid.y, 0.18);
          pierMesh = new THREE.Mesh(pierGeom, bridgePierMat);
          pierMesh.position.set(mid.x, mid.y / 2, mid.z);
          pierMesh.userData = { sharedMaterial: true };
          pierMesh.castShadow = !isSoftwareGl;
          worldGroup.add(pierMesh);
        }

        bridgeEntries.push({
          group: bGroup,
          pier: pierMesh,
          parentId: bridge.parentId,
          childId: bridge.childId,
        });
      }

      // 3. Build Varied Architectural File Monoliths (5 Category Silhouettes + Accent Collars + Top-Cap Extension Badges)
      renderedFiles = nextLayout.files;
      renderedIdentities = renderedFiles.map((lf) => getFileVisualIdentity(lf.node));
      const count = renderedFiles.length;
      if (count > 0) {
        const palette = themeRef.current.viewport;

        // Group files by category archetype so each category gets its distinct 3D form & PBR finish
        const byCategory = new Map<
          FileCategory,
          { files: LayoutFile[]; identities: FileVisualIdentity[] }
        >();
        // Group files by extension badge signature so each unique extension shares 1 crisp texture
        const byBadge = new Map<
          string,
          {
            tag: string;
            headerHex: string;
            accentHex: string;
            files: LayoutFile[];
            identities: FileVisualIdentity[];
          }
        >();

        for (let i = 0; i < count; i++) {
          const lf = renderedFiles[i];
          const identity = renderedIdentities[i];

          let catGroup = byCategory.get(lf.node.category);
          if (!catGroup) {
            catGroup = { files: [], identities: [] };
            byCategory.set(lf.node.category, catGroup);
          }
          catGroup.files.push(lf);
          catGroup.identities.push(identity);

          const badgeKey = `${identity.badgeTag}::${identity.baseHex}`;
          let bGroup = byBadge.get(badgeKey);
          if (!bGroup) {
            bGroup = {
              tag: identity.badgeTag,
              headerHex: identity.baseHex,
              accentHex: identity.accentHex,
              files: [],
              identities: [],
            };
            byBadge.set(badgeKey, bGroup);
          }
          bGroup.files.push(lf);
          bGroup.identities.push(identity);
        }

        _tmpQuat.identity();

        // Part A: Per-category architectural form batches
        for (const [category, group] of byCategory.entries()) {
          const shapeSpec = CATEGORY_SHAPE_SPECS[category];
          const geom = archetypeGeoms[shapeSpec.archetype];
          const shaftMat = new THREE.MeshStandardMaterial({
            color: "#FFFFFF",
            roughness: shapeSpec.roughness,
            metalness: shapeSpec.metalness,
          });

          const mesh = new THREE.InstancedMesh(geom, shaftMat, group.files.length);
          mesh.userData = {
            sharedGeometry: true,
            pickType: "file-instanced",
            files: group.files,
          };
          mesh.castShadow = !isSoftwareGl;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;

          for (let i = 0; i < group.files.length; i++) {
            const lf = group.files[i];
            const identity = group.identities[i];
            _tmpPos.set(lf.x, lf.y + 0.032, lf.z);
            _tmpScale.set(lf.width, Math.max(0.24, lf.height - 0.032), lf.depth);
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
            mesh.setMatrixAt(i, _tmpMat4);

            _tmpColor.set(identity.variedHex);
            mesh.setColorAt(i, _tmpColor);
          }

          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.computeBoundingSphere();

          fileBatches.push({
            category,
            mesh,
            files: group.files,
            identities: group.identities,
          });
          worldGroup.add(mesh);
          worldPickables.push(mesh);
        }

        // Part B: Grounded contrasting base accent collars under each file
        const collarMat = new THREE.MeshStandardMaterial({
          color: "#FFFFFF",
          roughness: 0.28,
          metalness: 0.52,
        });
        const collars = new THREE.InstancedMesh(sharedBaseCollarGeom, collarMat, count);
        collars.userData = { sharedGeometry: true };
        collars.castShadow = false;
        collars.receiveShadow = true;
        collars.frustumCulled = false;

        for (let i = 0; i < count; i++) {
          const lf = renderedFiles[i];
          const identity = renderedIdentities[i];
          _tmpPos.set(lf.x, lf.y + 0.028, lf.z);
          _tmpScale.set(lf.width * 1.02, 1, lf.depth * 1.02);
          _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
          collars.setMatrixAt(i, _tmpMat4);

          _tmpColor.set(identity.accentHex);
          collars.setColorAt(i, _tmpColor);
        }
        collars.instanceMatrix.needsUpdate = true;
        if (collars.instanceColor) collars.instanceColor.needsUpdate = true;
        collars.computeBoundingSphere();
        fileBaseCollarMesh = collars;
        worldGroup.add(collars);

        // Part C: Crisp instanced top-cap extension badge tiles (1 texture per unique extension)
        for (const group of byBadge.values()) {
          const badgeTex = createFileCapBadgeTexture(
            group.tag,
            group.headerHex,
            group.accentHex,
            palette,
            maxAnisotropy
          );
          const badgeMat = new THREE.MeshStandardMaterial({
            map: badgeTex,
            roughness: 0.92,
            metalness: 0.0,
            envMapIntensity: 0.12,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          });
          const badgeMesh = new THREE.InstancedMesh(
            sharedBadgeGeom,
            badgeMat,
            group.files.length
          );
          badgeMesh.userData = { sharedGeometry: true };
          badgeMesh.castShadow = false;
          badgeMesh.receiveShadow = true;
          badgeMesh.frustumCulled = false;

          for (let i = 0; i < group.files.length; i++) {
            composeFileBadgeMatrix(group.files[i], group.identities[i], _tmpMat4);
            badgeMesh.setMatrixAt(i, _tmpMat4);
          }
          badgeMesh.instanceMatrix.needsUpdate = true;
          badgeMesh.computeBoundingSphere();

          badgeBatches.push({
            tag: group.tag,
            headerHex: group.headerHex,
            accentHex: group.accentHex,
            mesh: badgeMesh,
            material: badgeMat,
            files: group.files,
            identities: group.identities,
          });
          worldGroup.add(badgeMesh);
        }
      }

      rebuildBookmarks();
      updateVisualStates();
    }

    function flyToDirectory(dir: LayoutDirectory, mode: "focus" | "topdown" = "focus") {
      const footprint = Math.max(dir.width, dir.depth, 4);
      if (mode === "topdown") {
        transitionLookTarget.set(dir.x, dir.y + dir.plinthHeight, dir.z);
        transitionCamTarget.set(dir.x, dir.y + footprint * 2.2 + 6, dir.z + 1.5);
      } else {
        transitionLookTarget.set(dir.x, dir.y + dir.plinthHeight + 0.6, dir.z);
        transitionCamTarget.set(
          dir.x + footprint * 0.55,
          dir.y + footprint * 1.05 + 3.2,
          dir.z + footprint * 1.35 + 3.8
        );
      }
      transitionActive = true;
      requestRender();
    }

    function flyToOverview(targetLayout: SceneLayout | null) {
      if (!targetLayout) {
        transitionLookTarget.set(0, 0.5, 0);
        transitionCamTarget.set(11, 10, 15);
      } else {
        const { centerX, centerZ, span } = targetLayout.bounds;
        if (targetLayout.directories[0]?.node.drive) {
          // Straight on and close, so every folder's nameplate can be read at once
          const reach = Math.max(18, span * 0.82) * Math.max(1, 1.5 / camera.aspect);
          transitionLookTarget.set(centerX, 0, centerZ + 5);
          transitionCamTarget.set(centerX, reach * 0.66, centerZ + reach);
          transitionActive = true;
          requestRender();
          return;
        }
        const dist = Math.min(95, Math.max(14, span * 0.92));
        transitionLookTarget.set(centerX, 0.8, centerZ);
        transitionCamTarget.set(centerX + dist * 0.42, dist * 0.72, centerZ + dist * 0.95);
      }
      transitionActive = true;
      requestRender();
    }

    function applyTheme(nextTheme: AppTheme) {
      const palette = nextTheme.viewport;

      scene.background = new THREE.Color(palette.background);
      scene.fog = new THREE.FogExp2(palette.fog, palette.fogDensity);
      renderer.toneMappingExposure = palette.exposure;

      hemiLight.color.set(palette.hemiSky);
      hemiLight.groundColor.set(palette.hemiGround);
      hemiLight.intensity = palette.hemiIntensity;

      keyLight.color.set(palette.keyColor);
      keyLight.intensity = palette.keyIntensity;

      rimLight.color.set(palette.rimColor);
      rimLight.intensity = palette.rimIntensity;

      const nextFloorTex = createDraftingFloorTexture(palette, maxAnisotropy);
      floorMat.map = nextFloorTex;
      floorMat.needsUpdate = true;
      floorTexture.dispose();
      floorTexture = nextFloorTex;

      const nextDeckTex = createPlinthDeckTexture(palette, maxAnisotropy);
      plinthDeckMat.map = nextDeckTex;
      plinthDeckMat.needsUpdate = true;
      sharedDeckTexture.dispose();
      sharedDeckTexture = nextDeckTex;

      ringMat.color.set(palette.originRing);
      selectHighlightMat.color.set(palette.selectHighlight);
      hoverHighlightMat.color.set(palette.hoverHighlight);

      foundationMat.color.set(palette.foundation);
      plinthSlabMat.color.set(palette.plinthSlab);
      trimDefaultMat.color.set(palette.trimDefault);
      trimActiveMat.color.set(palette.trimActive);
      trimActiveMat.emissive.set(palette.trimActiveEmissive);
      trimBookmarkedMat.color.set(palette.trimBookmarked);
      trimBookmarkedMat.emissive.set(palette.trimBookmarkedEmissive);
      bridgeBeamMat.color.set(palette.bridgeBeam);
      bridgeRailMat.color.set(palette.bridgeRail);
      bridgePierMat.color.set(palette.bridgePier);
      beaconMastMat.color.set(palette.beaconMast);
      beaconCollarMat.color.set(palette.beaconCollar);
      beaconFlagMat.color.set(palette.beaconFlag);
      beaconFlagMat.emissive.set(palette.beaconFlagEmissive);

      // Refresh all directory nameplate textures for the new theme palette
      for (const signEntry of dirSignMeshes.values()) {
        const mat = signEntry.mesh.material as THREE.MeshStandardMaterial;
        if (mat.map) mat.map.dispose();
        const itemLabel = describePlinth(signEntry.dir.node);
        mat.map = createNameplateTexture(
          signEntry.dir.node.name,
          itemLabel,
          signEntry.highlighted,
          signEntry.bookmarked,
          palette,
          maxAnisotropy,
          Boolean(signEntry.dir.node.drive)
        );
        mat.needsUpdate = true;
      }

      // Refresh cached top-cap extension badge textures for the new theme palette
      for (const bBatch of badgeBatches) {
        if (bBatch.material.map) bBatch.material.map.dispose();
        bBatch.material.map = createFileCapBadgeTexture(
          bBatch.tag,
          bBatch.headerHex,
          bBatch.accentHex,
          palette,
          maxAnisotropy
        );
        bBatch.material.needsUpdate = true;
      }

      updateVisualStates();
    }

    engineRef.current = {
      rebuildScene,
      rebuildBookmarks,
      updateVisualStates,
      applyTheme,
      flyToDirectory,
      flyToOverview,
      requestRender,
    };

    // Raycasting & Pointer Interactions
    const raycaster = new THREE.Raycaster();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastHoverCheck = 0;
    let currentHoveredId: string | null = null;

    function updateMouseCoords(e: PointerEvent | MouseEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    function isObjectTreeVisible(obj: THREE.Object3D): boolean {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    }

    function pickAtEvent(e: PointerEvent | MouseEvent): {
      kind: "file" | "directory" | "bridge";
      nodeId: string;
    } | null {
      const activePickables = [...beaconPickables, ...worldPickables];
      if (!activePickables.length) return null;
      updateMouseCoords(e);
      raycaster.setFromCamera(_mouse, camera);
      const hits = raycaster.intersectObjects(activePickables, false);
      if (!hits.length) return null;

      const onlyBookmarked = bookmarkedOnlyRef.current;
      const bookmarks = bookmarkedRef.current;

      for (const hit of hits) {
        if (!isObjectTreeVisible(hit.object)) continue;
        const data = hit.object.userData;
        if (data.pickType === "file-instanced" && typeof hit.instanceId === "number") {
          const batchFiles = (data.files as LayoutFile[] | undefined) ?? renderedFiles;
          const lf = batchFiles[hit.instanceId];
          if (!lf) continue;
          if (onlyBookmarked && !bookmarks.has(lf.node.id)) continue;
          return { kind: "file", nodeId: lf.node.id };
        }
        if (data.pickType === "file" && typeof data.nodeId === "string") {
          return { kind: "file", nodeId: data.nodeId };
        }
        if (data.pickType === "directory" && typeof data.nodeId === "string") {
          return { kind: "directory", nodeId: data.nodeId };
        }
        if (data.pickType === "bridge" && typeof data.childId === "string") {
          return { kind: "bridge", nodeId: data.childId };
        }
      }
      return null;
    }

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 35) return;
      lastHoverCheck = now;

      const picked = pickAtEvent(e);
      const currentLayout = layoutRef.current;

      if (!picked || !currentLayout) {
        if (currentHoveredId !== null) {
          currentHoveredId = null;
          hoverHighlight.visible = false;
          renderer.domElement.style.cursor = "grab";
          setTooltip(null);
          callbacksRef.current.onHoverNode?.(null);
          requestRender();
        }
        return;
      }

      renderer.domElement.style.cursor = "pointer";

      if (picked.kind === "file") {
        const lf = currentLayout.fileMap.get(picked.nodeId);
        if (lf) {
          hoverHighlight.position.set(lf.x, lf.y + lf.height / 2, lf.z);
          hoverHighlight.scale.set(lf.width + 0.08, lf.height + 0.08, lf.depth + 0.08);
          hoverHighlight.visible = true;
          const identity = getFileVisualIdentity(lf.node);
          const bookmarkPrefix = bookmarkedRef.current.has(lf.node.id) ? "Bookmarked · " : "";
          setTooltip({
            name: lf.node.name,
            subtitle: `${bookmarkPrefix}${identity.typeLabel} · ${formatBytes(lf.node.size)}`,
            file: lf.node,
            x: e.clientX,
            y: e.clientY,
          });
          if (currentHoveredId !== lf.node.id) {
            currentHoveredId = lf.node.id;
            callbacksRef.current.onHoverNode?.(lf.node);
            requestRender();
          }
        }
      } else {
        const ld = currentLayout.dirMap.get(picked.nodeId);
        if (ld) {
          hoverHighlight.position.set(ld.x, ld.y + ld.plinthHeight / 2, ld.z);
          hoverHighlight.scale.set(ld.width + 0.12, ld.plinthHeight + 0.1, ld.depth + 0.12);
          hoverHighlight.visible = true;
          const bookmarkPrefix = bookmarkedRef.current.has(ld.node.id) ? "Bookmarked · " : "";
          setTooltip({
            name: ld.node.name,
            subtitle:
              picked.kind === "bridge"
                ? `Walkway to ${ld.node.name} · ${ld.node.totalFileCount} files`
                : `${bookmarkPrefix}Directory · ${ld.node.totalFileCount} files · ${formatBytes(ld.node.totalSize)}`,
            x: e.clientX,
            y: e.clientY,
          });
          if (currentHoveredId !== ld.node.id) {
            currentHoveredId = ld.node.id;
            callbacksRef.current.onHoverNode?.(ld.node);
            requestRender();
          }
        }
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownX;
      const dy = e.clientY - pointerDownY;
      if (dx * dx + dy * dy > 36) return; // Ignore orbit drag

      const picked = pickAtEvent(e);
      if (!picked) {
        callbacksRef.current.onSelectNode(null);
        return;
      }

      if (picked.kind === "bridge") {
        callbacksRef.current.onFocusDirectory(picked.nodeId);
        callbacksRef.current.onSelectNode(picked.nodeId);
      } else {
        callbacksRef.current.onSelectNode(picked.nodeId);
      }
    };

    const handleDoubleClick = (e: MouseEvent) => {
      const picked = pickAtEvent(e);
      const currentLayout = layoutRef.current;
      if (!picked || !currentLayout) return;

      if (picked.kind === "directory" || picked.kind === "bridge") {
        callbacksRef.current.onFocusDirectory(picked.nodeId);
        callbacksRef.current.onSelectNode(picked.nodeId);
      } else if (picked.kind === "file") {
        const lf = currentLayout.fileMap.get(picked.nodeId);
        if (lf) {
          callbacksRef.current.onFocusDirectory(lf.dirId);
          callbacksRef.current.onSelectNode(picked.nodeId);
        }
      }
    };

    const handlePointerLeave = () => {
      if (currentHoveredId !== null) {
        currentHoveredId = null;
        hoverHighlight.visible = false;
        setTooltip(null);
        callbacksRef.current.onHoverNode?.(null);
        requestRender();
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderBusy = false;
      renderDirty = false;
      setContextLost(true);
    };

    const handleContextRestored = () => {
      isContextLost = false;
      if (disposed) return;

      // Rebuild PMREM environment map and force procedural CanvasTextures to re-upload
      envRT.dispose();
      envRT = buildEnvironment();
      scene.environment = envRT.texture;

      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
      keyLight.shadow.needsUpdate = true;

      floorTexture.needsUpdate = true;
      sharedDeckTexture.needsUpdate = true;
      for (const signEntry of dirSignMeshes.values()) {
        const mat = signEntry.mesh.material as THREE.MeshStandardMaterial;
        if (mat.map) mat.map.needsUpdate = true;
      }

      setContextLost(false);
      requestRender();
    };

    const handleResize = () => {
      if (isGlUnavailable()) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    renderer.domElement.style.cursor = "grab";
    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointerleave", handlePointerLeave);
    renderer.domElement.addEventListener("dblclick", handleDoubleClick);
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", handleContextRestored);
    window.addEventListener("resize", handleResize);

    // Pre-warm shaders on hardware GPU
    if (!isSoftwareGl && !renderer.getContext().isContextLost()) {
      renderer.compile(scene, camera);
      shadowFallbackInFlight = false;
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      engineRef.current = null;

      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
      renderer.domElement.removeEventListener("dblclick", handleDoubleClick);
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);

      controls.dispose();
      disposeObjectTree(worldGroup);
      disposeObjectTree(bookmarkGroup);
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
      floorGeom.dispose();
      floorMat.dispose();
      floorTexture.dispose();
      ringGeom.dispose();
      ringMat.dispose();
      highlightGeom.dispose();
      (selectHighlight.material as THREE.Material).dispose();
      (hoverHighlight.material as THREE.Material).dispose();
      Object.values(archetypeGeoms).forEach((g) => g.dispose());
      sharedBaseCollarGeom.dispose();
      sharedBadgeGeom.dispose();
      sharedFlagBladeGeom.dispose();
      sharedMastGeom.dispose();
      sharedCollarGeom.dispose();
      sharedDeckTexture.dispose();
      foundationMat.dispose();
      plinthSlabMat.dispose();
      plinthDeckMat.dispose();
      trimDefaultMat.dispose();
      trimActiveMat.dispose();
      trimBookmarkedMat.dispose();
      bridgeBeamMat.dispose();
      bridgeRailMat.dispose();
      bridgePierMat.dispose();
      beaconMastMat.dispose();
      beaconCollarMat.dispose();
      beaconFlagMat.dispose();
      envRT.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild 3D geometry when layout changes (also mounts initial layout / empty studio once)
  const lastFlightRef = useRef<string | null>(null);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.rebuildScene(layout);
    const flight = layout && `${layout.directories[0]?.node.id}>${focusedRef.current}`;
    const isRefresh = keepCameraOnRefresh && flight === lastFlightRef.current;
    lastFlightRef.current = flight;
    if (layout && isRefresh) return;
    if (layout) {
      const targetDir = focusedRef.current && !layout.directories[0]?.node.drive ? layout.dirMap.get(focusedRef.current) : null;
      if (targetDir) {
        engine.flyToDirectory(targetDir, "focus");
      } else {
        engine.flyToOverview(layout);
      }
    } else {
      setTooltip(null);
      engine.flyToOverview(null);
    }
  }, [layout]);

  // Rebuild 3D bookmark flag beacons when bookmarks change
  const hasMountedBookmarksRef = useRef(false);
  useEffect(() => {
    if (!hasMountedBookmarksRef.current) {
      hasMountedBookmarksRef.current = true;
      return;
    }
    engineRef.current?.rebuildBookmarks();
    engineRef.current?.updateVisualStates();
  }, [bookmarkedIds]);

  // Update highlight, category tinting, and bookmarked-only visibility without tearing down geometry
  const hasMountedVisualsRef = useRef(false);
  useEffect(() => {
    if (!hasMountedVisualsRef.current) {
      hasMountedVisualsRef.current = true;
      return;
    }
    engineRef.current?.updateVisualStates();
  }, [selectedNodeId, focusedDirId, activeCategory, bookmarkedOnly]);

  // Apply live 3D scene theme updates without rebuilding geometry or WebGL context
  const appliedThemeIdRef = useRef(theme.id);
  useEffect(() => {
    if (appliedThemeIdRef.current === theme.id) return;
    appliedThemeIdRef.current = theme.id;
    engineRef.current?.applyTheme(theme);
  }, [theme]);

  // Smoothly fly camera when focusedDirId changes
  useEffect(() => {
    if (!layout || !focusedDirId) return;
    const flight = `${layout.directories[0]?.node.id}>${focusedDirId}`;
    if (keepCameraOnRefresh && flight === lastFlightRef.current) return;
    lastFlightRef.current = flight;
    const dir = layout.dirMap.get(focusedDirId);
    if (dir?.node.drive && dir === layout.directories[0]) {
      engineRef.current?.flyToOverview(layout);
    } else if (dir) {
      engineRef.current?.flyToDirectory(dir, "focus");
    }
  }, [focusedDirId, layout]);

  // Respond to bottom dock camera preset buttons. Each command is handled exactly
  // once (tracked by nonce); current layout/focus/selection are read from refs so that
  // later state changes never replay a stale preset and hijack the camera.
  const handledCameraNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!cameraCommand || !engineRef.current) return;
    if (handledCameraNonceRef.current === cameraCommand.nonce) return;
    handledCameraNonceRef.current = cameraCommand.nonce;

    const currentLayout = layoutRef.current;
    const focusedId = focusedRef.current;
    const selectedId = selectedRef.current;
    const { preset } = cameraCommand;

    if (preset === "overview" || preset === "reset") {
      engineRef.current.flyToOverview(currentLayout);
    } else if (preset === "focus" && currentLayout) {
      const selectedFile = selectedId ? currentLayout.fileMap.get(selectedId) : undefined;
      const dir =
        (focusedId && currentLayout.dirMap.get(focusedId)) ||
        (selectedId && currentLayout.dirMap.get(selectedId)) ||
        (selectedFile && currentLayout.dirMap.get(selectedFile.dirId)) ||
        currentLayout.directories[0];
      if (dir) engineRef.current.flyToDirectory(dir, "focus");
    } else if (preset === "topdown" && currentLayout) {
      const dir =
        (focusedId && currentLayout.dirMap.get(focusedId)) || currentLayout.directories[0];
      if (dir) engineRef.current.flyToDirectory(dir, "topdown");
    }
  }, [cameraCommand]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Dedicated isolated WebGL mount container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Crisp floating hover tooltip (solid surface, zero backdrop-filter over WebGL) */}
      {tooltip && (
        <div
          className="pointer-events-none fixed z-30 max-w-xs rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2 shadow-sm"
          style={{
            left: Math.min(tooltip.x + 14, window.innerWidth - 260),
            top: Math.max(tooltip.y - 52, 68),
          }}
        >
          <div className="flex items-center gap-2">
            {tooltip.file && <FileExtensionBadge file={tooltip.file} compact />}
            <div className="min-w-0 truncate text-xs font-semibold text-[var(--ui-text)]">
              {tooltip.name}
            </div>
          </div>
          <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--ui-text-muted)] tabular-nums">
            {tooltip.subtitle}
          </div>
        </div>
      )}

      {/* No WebGL at all. Without a z-index, so that the start screen and panels stay usable */}
      {unavailable && (
        <div
          role="alert"
          className={`absolute inset-x-0 flex justify-center px-6 ${layout ? "top-1/4" : "bottom-4"}`}
        >
          <div className="max-w-lg rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] px-5 py-4 text-center shadow-sm">
            <h2 className="text-sm font-semibold text-[var(--ui-text)]">3D view unavailable</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ui-text-muted)]">
              Your browser could not start WebGL. Restart the browser, then check that hardware
              acceleration is on and your graphics driver works. Search, lists and Inspect still
              work without it.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-medium text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] transition-colors"
            >
              Try Again
            </button>
          </div>
        </div>
      )}

      {/* WebGL context loss graceful fallback */}
      {contextLost && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center p-6"
          style={{ backgroundColor: "var(--ui-canvas-overlay)" }}
        >
          <div className="max-w-md rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-6 text-center shadow-sm">
            <h2 className="text-base font-semibold text-[var(--ui-text)]">
              3D Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-[var(--ui-text-muted)]">
              Your browser temporarily released the WebGL context. Reload or click below to restore the 3D viewport.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-medium text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] transition-colors"
            >
              Restore Viewport
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
