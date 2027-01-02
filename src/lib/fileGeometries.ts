import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { FileArchetype } from "./fileVisuals";
import type { ViewportThemePalette } from "./themes";

function stripToPosNorm(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom.clone();
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== "position" && attrName !== "normal") {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function normalizeUnitHeight(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const minY = geom.boundingBox.min.y;
    const height = geom.boundingBox.max.y - minY || 1;
    geom.translate(0, -minY, 0);
    geom.scale(1, 1 / height, 1);
  }
  geom.computeVertexNormals();
  return geom;
}

function createRoundedSquareShape(halfSize: number, radius: number): THREE.Shape {
  const s = halfSize;
  const r = Math.min(radius, s * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-s + r, -s);
  shape.lineTo(s - r, -s);
  shape.quadraticCurveTo(s, -s, s, -s + r);
  shape.lineTo(s, s - r);
  shape.quadraticCurveTo(s, s, s - r, s);
  shape.lineTo(-s + r, s);
  shape.quadraticCurveTo(-s, s, -s, s - r);
  shape.lineTo(-s, -s + r);
  shape.quadraticCurveTo(-s, -s, -s + r, -s);
  return shape;
}

/**
 * Code archetype: Stepped architectural monolith tower with chamfered crown setback.
 */
function createTowerGeometry(): THREE.BufferGeometry {
  const mainShape = createRoundedSquareShape(0.47, 0.055);
  const main = new THREE.ExtrudeGeometry(mainShape, {
    depth: 0.84,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: 2,
    steps: 1,
  });
  main.rotateX(-Math.PI / 2);
  main.computeBoundingBox();
  if (main.boundingBox) {
    main.translate(0, -main.boundingBox.min.y, 0);
  }

  const crownShape = createRoundedSquareShape(0.41, 0.045);
  const crown = new THREE.ExtrudeGeometry(crownShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    steps: 1,
  });
  crown.rotateX(-Math.PI / 2);
  crown.computeBoundingBox();
  if (crown.boundingBox) {
    crown.translate(0, 0.86 - crown.boundingBox.min.y, 0);
  }

  const merged = mergeGeometries([stripToPosNorm(main), stripToPosNorm(crown)], false);
  main.dispose();
  crown.dispose();
  return normalizeUnitHeight(merged ?? new THREE.BoxGeometry(0.92, 1, 0.92));
}

/**
 * Media archetype: Octagonal faceted gallery pavilion column.
 */
function createPavilionGeometry(): THREE.BufferGeometry {
  const sides = 8;
  const radius = 0.48;
  const shape = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.96,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.022,
    bevelSegments: 2,
    steps: 1,
  });
  geom.rotateX(-Math.PI / 2);
  const cleaned = stripToPosNorm(geom);
  geom.dispose();
  return normalizeUnitHeight(cleaned);
}

/**
 * Docs archetype: Slanted-roof architectural lectern/folio sloping toward +Z.
 */
function createFolioGeometry(): THREE.BufferGeometry {
  const profile = new THREE.Shape();
  profile.moveTo(-0.45, 0);
  profile.lineTo(0.45, 0);
  profile.lineTo(0.45, 0.8);
  profile.lineTo(-0.45, 1.0);
  profile.closePath();

  const geom = new THREE.ExtrudeGeometry(profile, {
    depth: 0.88,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.016,
    bevelSegments: 2,
    steps: 1,
  });
  geom.translate(0, 0, -0.44);
  // Rotate so profile X (+0.45 low edge, -0.45 high edge) maps to +Z front / -Z back
  geom.rotateY(-Math.PI / 2);
  const cleaned = stripToPosNorm(geom);
  geom.dispose();
  return normalizeUnitHeight(cleaned);
}

/**
 * Data & Config archetype: 3-tier stepped ziggurat stack with shadow reveals.
 */
function createStrataGeometry(): THREE.BufferGeometry {
  const tiers = [
    { y0: 0.0, h: 0.28, half: 0.47 },
    { y0: 0.34, h: 0.28, half: 0.43 },
    { y0: 0.68, h: 0.3, half: 0.39 },
  ];

  const parts: THREE.BufferGeometry[] = [];
  for (const tier of tiers) {
    const shape = createRoundedSquareShape(tier.half, 0.04);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: tier.h,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 1,
      steps: 1,
    });
    g.rotateX(-Math.PI / 2);
    g.computeBoundingBox();
    if (g.boundingBox) {
      g.translate(0, tier.y0 - g.boundingBox.min.y, 0);
    }
    parts.push(stripToPosNorm(g));
    g.dispose();
  }

  // Recessed central spine connecting the 3 strata slabs
  const core = new THREE.BoxGeometry(0.68, 0.72, 0.68);
  core.translate(0, 0.5, 0);
  parts.push(stripToPosNorm(core));
  core.dispose();

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return normalizeUnitHeight(merged ?? new THREE.BoxGeometry(0.92, 1, 0.92));
}

/**
 * Binaries & Other archetype: Cylindrical architectural drum/silo with recessed neck groove.
 */
function createSiloGeometry(): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.46, 0.03),
    new THREE.Vector2(0.46, 0.8),
    new THREE.Vector2(0.41, 0.83),
    new THREE.Vector2(0.41, 0.88),
    new THREE.Vector2(0.45, 0.91),
    new THREE.Vector2(0.45, 0.98),
    new THREE.Vector2(0.42, 1.0),
    new THREE.Vector2(0.0, 1.0),
  ];

  const geom = new THREE.LatheGeometry(points, 24);
  const cleaned = stripToPosNorm(geom);
  geom.dispose();
  return normalizeUnitHeight(cleaned);
}

export function createFileArchetypeGeometries(): Record<FileArchetype, THREE.BufferGeometry> {
  return {
    tower: createTowerGeometry(),
    pavilion: createPavilionGeometry(),
    folio: createFolioGeometry(),
    strata: createStrataGeometry(),
    silo: createSiloGeometry(),
  };
}

/**
 * Crisp theme-aware top-cap extension badge texture cached per unique extension tag.
 */
export function createFileCapBadgeTexture(
  tag: string,
  headerHex: string,
  accentHex: string,
  palette: ViewportThemePalette,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // Base tile plate
  ctx.fillStyle = palette.fileBadgeBg;
  ctx.fillRect(0, 0, size, size);

  // Color-coded top identification band
  const bandH = 42;
  ctx.fillStyle = headerHex;
  ctx.fillRect(0, 0, size, bandH);

  // Fine architectural accent hairline under the band
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, bandH, size, 6);

  // Subtle corner technical tick mark
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.fillRect(14, 15, 18, 5);
  ctx.fillRect(14, 15, 5, 14);

  // Crisp outer perimeter frame
  ctx.strokeStyle = palette.fileBadgeBorder;
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);

  // High-contrast uppercase monospace extension tag
  const displayTag = tag.slice(0, 4).toUpperCase();
  const fontSize = displayTag.length <= 2 ? 52 : displayTag.length === 3 ? 46 : 38;
  ctx.fillStyle = palette.fileBadgeText;
  ctx.font = `700 ${fontSize}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(displayTag, size / 2, bandH + 6 + (size - bandH - 6) / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}
