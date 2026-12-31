import type { FileCategory, ThemeMode } from "../types/fs";

export const THEME_STORAGE_KEY = "stratafs_theme";

export function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyDocumentTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  const isDark = theme === "dark";
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = theme;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", isDark ? "#0D1117" : "#F3F5F8");
  }
}

export interface SceneThemePalette {
  background: string;
  fogColor: string;
  fogDensity: number;
  exposure: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  rimColor: string;
  rimIntensity: number;
  floorBg: string;
  floorMinorGrid: string;
  floorMajorGrid: string;
  floorCrosshair: string;
  deckBg: string;
  deckMinorGrid: string;
  deckBorder: string;
  originRing: string;
  selectBracket: string;
  hoverBracket: string;
  foundationColor: string;
  plinthSlabColor: string;
  trimDefaultColor: string;
  trimActiveColor: string;
  trimActiveEmissive: string;
  trimActiveEmissiveIntensity: number;
  trimBookmarkedColor: string;
  trimBookmarkedEmissive: string;
  trimBookmarkedEmissiveIntensity: number;
  bridgeBeamColor: string;
  bridgeRailColor: string;
  bridgeRailEmissive: string;
  bridgeRailEmissiveIntensity: number;
  bridgePierColor: string;
  capColor: string;
  beaconMastColor: string;
  beaconCollarColor: string;
  beaconFlagColor: string;
  beaconFlagEmissive: string;
  beaconFlagEmissiveIntensity: number;
  selectedFileColor: string;
  dimmedFileColor: string;
  categoryHex: Record<FileCategory, string>;
  nameplate: {
    bgNormal: string;
    bgHighlighted: string;
    borderNormal: string;
    borderHighlighted: string;
    borderBookmarked: string;
    tickNormal: string;
    tickHighlighted: string;
    tickBookmarked: string;
    titleNormal: string;
    titleHighlighted: string;
    metaNormal: string;
    metaHighlighted: string;
  };
}

export const SCENE_THEME_PALETTES: Record<ThemeMode, SceneThemePalette> = {
  light: {
    background: "#F3F5F8",
    fogColor: "#F3F5F8",
    fogDensity: 0.0072,
    exposure: 1.06,
    hemiSky: "#EAF2FF",
    hemiGround: "#CBD5E1",
    hemiIntensity: 0.95,
    keyColor: "#FFF8EE",
    keyIntensity: 1.75,
    rimColor: "#DBEAFE",
    rimIntensity: 0.65,
    floorBg: "#F3F5F8",
    floorMinorGrid: "#E5EAF1",
    floorMajorGrid: "#D4DCE7",
    floorCrosshair: "#B8C4D4",
    deckBg: "#F9FAFC",
    deckMinorGrid: "#E6EBF2",
    deckBorder: "#DCE3EE",
    originRing: "#CBD5E1",
    selectBracket: "#2563EB",
    hoverBracket: "#64748B",
    foundationColor: "#CBD4E1",
    plinthSlabColor: "#FFFFFF",
    trimDefaultColor: "#94A3B8",
    trimActiveColor: "#2563EB",
    trimActiveEmissive: "#1D4ED8",
    trimActiveEmissiveIntensity: 0.2,
    trimBookmarkedColor: "#D97706",
    trimBookmarkedEmissive: "#B45309",
    trimBookmarkedEmissiveIntensity: 0.16,
    bridgeBeamColor: "#D8E0EB",
    bridgeRailColor: "#3B82F6",
    bridgeRailEmissive: "#000000",
    bridgeRailEmissiveIntensity: 0,
    bridgePierColor: "#94A3B8",
    capColor: "#E2E8F0",
    beaconMastColor: "#B45309",
    beaconCollarColor: "#334155",
    beaconFlagColor: "#F59E0B",
    beaconFlagEmissive: "#D97706",
    beaconFlagEmissiveIntensity: 0.18,
    selectedFileColor: "#2563EB",
    dimmedFileColor: "#D8DFE9",
    categoryHex: {
      code: "#3B6FD8",
      media: "#C86D51",
      docs: "#4D8B74",
      data: "#C98A2E",
      other: "#64748B",
    },
    nameplate: {
      bgNormal: "#FFFFFF",
      bgHighlighted: "#1E3A8A",
      borderNormal: "#CBD5E1",
      borderHighlighted: "#2563EB",
      borderBookmarked: "#D97706",
      tickNormal: "#2563EB",
      tickHighlighted: "#60A5FA",
      tickBookmarked: "#F59E0B",
      titleNormal: "#0F172A",
      titleHighlighted: "#FFFFFF",
      metaNormal: "#64748B",
      metaHighlighted: "#BFDBFE",
    },
  },
  dark: {
    // GitHub Dark Primer architectural studio palette
    background: "#0D1117",
    fogColor: "#0D1117",
    fogDensity: 0.0068,
    exposure: 1.0,
    hemiSky: "#4B6487",
    hemiGround: "#161B22",
    hemiIntensity: 0.82,
    keyColor: "#FFF5E8",
    keyIntensity: 1.62,
    rimColor: "#58A6FF",
    rimIntensity: 0.62,
    floorBg: "#0D1117",
    floorMinorGrid: "#171D26",
    floorMajorGrid: "#262E3A",
    floorCrosshair: "#3B4656",
    deckBg: "#12171E",
    deckMinorGrid: "#1E2530",
    deckBorder: "#2D3542",
    originRing: "#30363D",
    selectBracket: "#58A6FF",
    hoverBracket: "#8B949E",
    foundationColor: "#141920",
    plinthSlabColor: "#1F2630",
    trimDefaultColor: "#444D5A",
    trimActiveColor: "#2F81F7",
    trimActiveEmissive: "#2F81F7",
    trimActiveEmissiveIntensity: 0.34,
    trimBookmarkedColor: "#D29922",
    trimBookmarkedEmissive: "#D29922",
    trimBookmarkedEmissiveIntensity: 0.28,
    bridgeBeamColor: "#252D38",
    bridgeRailColor: "#58A6FF",
    bridgeRailEmissive: "#1F6FEB",
    bridgeRailEmissiveIntensity: 0.22,
    bridgePierColor: "#303845",
    capColor: "#485261",
    beaconMastColor: "#D29922",
    beaconCollarColor: "#21262D",
    beaconFlagColor: "#E3B341",
    beaconFlagEmissive: "#D29922",
    beaconFlagEmissiveIntensity: 0.3,
    selectedFileColor: "#58A6FF",
    dimmedFileColor: "#262D36",
    categoryHex: {
      code: "#58A6FF",
      media: "#E88266",
      docs: "#56B894",
      data: "#E3A947",
      other: "#8B949E",
    },
    nameplate: {
      bgNormal: "#161B22",
      bgHighlighted: "#13294B",
      borderNormal: "#30363D",
      borderHighlighted: "#58A6FF",
      borderBookmarked: "#D29922",
      tickNormal: "#2F81F7",
      tickHighlighted: "#79C0FF",
      tickBookmarked: "#E3B341",
      titleNormal: "#E6EDF3",
      titleHighlighted: "#F0F6FC",
      metaNormal: "#8B949E",
      metaHighlighted: "#A5D6FF",
    },
  },
};

export interface BlueprintThemePalette {
  sheetBg: string;
  gridLine: string;
  outerBorder: string;
  headerBg: string;
  headerBorder: string;
  headerAccent: string;
  cardBg: string;
  cardInnerBg: string;
  cardBorder: string;
  cardStrongBorder: string;
  cardSubtleBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  subdirAccent: string;
  connectorStroke: string;
  connectorMuted: string;
  monolithStroke: string;
  monolithCapFill: string;
  pedestalFill: string;
  pedestalStroke: string;
  categoryHex: Record<FileCategory, string>;
  swatches: string[];
  defaultFillFallback: string;
  defaultStrokeFallback: string;
  defaultTextFallback: string;
}

export const BLUEPRINT_THEME_PALETTES: Record<ThemeMode, BlueprintThemePalette> = {
  light: {
    sheetBg: "#F8FAFC",
    gridLine: "#E2E8F0",
    outerBorder: "#94A3B8",
    headerBg: "#FFFFFF",
    headerBorder: "#CBD5E1",
    headerAccent: "#2563EB",
    cardBg: "#FFFFFF",
    cardInnerBg: "#F8FAFC",
    cardBorder: "#CBD5E1",
    cardStrongBorder: "#1E293B",
    cardSubtleBorder: "#475569",
    textPrimary: "#0F172A",
    textSecondary: "#475569",
    textMuted: "#64748B",
    accent: "#2563EB",
    subdirAccent: "#4D8B74",
    connectorStroke: "#2563EB",
    connectorMuted: "#94A3B8",
    monolithStroke: "#0F172A",
    monolithCapFill: "#E2E8F0",
    pedestalFill: "#CBD5E1",
    pedestalStroke: "#475569",
    categoryHex: {
      code: "#3B6FD8",
      media: "#C86D51",
      docs: "#4D8B74",
      data: "#C98A2E",
      other: "#64748B",
    },
    swatches: [
      "#2563EB",
      "#0F172A",
      "#C86D51",
      "#4D8B74",
      "#C98A2E",
      "#64748B",
      "#FFFFFF",
      "#F8FAFC",
    ],
    defaultFillFallback: "#2563EB",
    defaultStrokeFallback: "#0F172A",
    defaultTextFallback: "#0F172A",
  },
  dark: {
    sheetBg: "#0D1117",
    gridLine: "#1C232D",
    outerBorder: "#30363D",
    headerBg: "#161B22",
    headerBorder: "#30363D",
    headerAccent: "#2F81F7",
    cardBg: "#161B22",
    cardInnerBg: "#0D1117",
    cardBorder: "#30363D",
    cardStrongBorder: "#484F58",
    cardSubtleBorder: "#30363D",
    textPrimary: "#E6EDF3",
    textSecondary: "#8B949E",
    textMuted: "#7D8590",
    accent: "#58A6FF",
    subdirAccent: "#56B894",
    connectorStroke: "#58A6FF",
    connectorMuted: "#484F58",
    monolithStroke: "#0D1117",
    monolithCapFill: "#484F58",
    pedestalFill: "#21262D",
    pedestalStroke: "#484F58",
    categoryHex: {
      code: "#58A6FF",
      media: "#E88266",
      docs: "#56B894",
      data: "#E3A947",
      other: "#8B949E",
    },
    swatches: [
      "#58A6FF",
      "#2F81F7",
      "#E88266",
      "#56B894",
      "#E3A947",
      "#8B949E",
      "#E6EDF3",
      "#161B22",
    ],
    defaultFillFallback: "#58A6FF",
    defaultStrokeFallback: "#E6EDF3",
    defaultTextFallback: "#E6EDF3",
  },
};

export function getCategoryHex(category: FileCategory, theme: ThemeMode): string {
  return SCENE_THEME_PALETTES[theme].categoryHex[category];
}
