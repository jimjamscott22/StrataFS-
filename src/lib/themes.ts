export type ThemeId =
  | "atelier"
  | "parchment"
  | "botanical"
  | "obsidian"
  | "blueprint"
  | "graphite";

export type ThemeMode = "light" | "dark";

export interface ViewportThemePalette {
  background: string;
  fog: string;
  fogDensity: number;
  exposure: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  rimColor: string;
  rimIntensity: number;
  floorBase: string;
  floorMinorGrid: string;
  floorMajorGrid: string;
  floorCrosshair: string;
  originRing: string;
  deckBase: string;
  deckMinorGrid: string;
  deckBorder: string;
  foundation: string;
  plinthSlab: string;
  trimDefault: string;
  trimActive: string;
  trimActiveEmissive: string;
  trimBookmarked: string;
  trimBookmarkedEmissive: string;
  bridgeBeam: string;
  bridgeRail: string;
  bridgePier: string;
  cap: string;
  fileCollar: string;
  fileBadgeBg: string;
  fileBadgeText: string;
  fileBadgeBorder: string;
  beaconMast: string;
  beaconCollar: string;
  beaconFlag: string;
  beaconFlagEmissive: string;
  selectHighlight: string;
  hoverHighlight: string;
  selectedFile: string;
  subduedFile: string;
  nameplateBg: string;
  nameplateBgActive: string;
  nameplateBorder: string;
  nameplateBorderActive: string;
  nameplateBorderBookmarked: string;
  nameplateTick: string;
  nameplateTickActive: string;
  nameplateTickBookmarked: string;
  nameplateTitle: string;
  nameplateTitleActive: string;
  nameplateMeta: string;
  nameplateMetaActive: string;
}

export interface AppTheme {
  id: ThemeId;
  name: string;
  shortName: string;
  mode: ThemeMode;
  description: string;
  themeColorMeta: string;
  swatches: [string, string, string]; // [canvas, surface, accent]
  viewport: ViewportThemePalette;
}

export const THEME_STORAGE_KEY = "stratafs_theme";

export const APP_THEMES: Record<ThemeId, AppTheme> = {
  atelier: {
    id: "atelier",
    name: "Studio Light",
    shortName: "Studio",
    mode: "light",
    description: "Crisp cool-white drafting studio with cobalt accents",
    themeColorMeta: "#F3F5F8",
    swatches: ["#F3F5F8", "#FFFFFF", "#2563EB"],
    viewport: {
      background: "#F3F5F8",
      fog: "#F3F5F8",
      fogDensity: 0.0072,
      exposure: 1.06,
      hemiSky: "#EAF2FF",
      hemiGround: "#CBD5E1",
      hemiIntensity: 0.95,
      keyColor: "#FFF8EE",
      keyIntensity: 1.75,
      rimColor: "#DBEAFE",
      rimIntensity: 0.65,
      floorBase: "#F3F5F8",
      floorMinorGrid: "#E5EAF1",
      floorMajorGrid: "#D4DCE7",
      floorCrosshair: "#B8C4D4",
      originRing: "#CBD5E1",
      deckBase: "#F9FAFC",
      deckMinorGrid: "#E6EBF2",
      deckBorder: "#DCE3EE",
      foundation: "#CBD4E1",
      plinthSlab: "#FFFFFF",
      trimDefault: "#94A3B8",
      trimActive: "#2563EB",
      trimActiveEmissive: "#1D4ED8",
      trimBookmarked: "#D97706",
      trimBookmarkedEmissive: "#B45309",
      bridgeBeam: "#D8E0EB",
      bridgeRail: "#3B82F6",
      bridgePier: "#94A3B8",
      cap: "#E2E8F0",
      fileCollar: "#94A3B8",
      fileBadgeBg: "#151E2E",
      fileBadgeText: "#F8FAFC",
      fileBadgeBorder: "#334155",
      beaconMast: "#B45309",
      beaconCollar: "#334155",
      beaconFlag: "#F59E0B",
      beaconFlagEmissive: "#D97706",
      selectHighlight: "#2563EB",
      hoverHighlight: "#64748B",
      selectedFile: "#2563EB",
      subduedFile: "#D8DFE9",
      nameplateBg: "#FFFFFF",
      nameplateBgActive: "#1E3A8A",
      nameplateBorder: "#CBD5E1",
      nameplateBorderActive: "#2563EB",
      nameplateBorderBookmarked: "#D97706",
      nameplateTick: "#2563EB",
      nameplateTickActive: "#60A5FA",
      nameplateTickBookmarked: "#F59E0B",
      nameplateTitle: "#0F172A",
      nameplateTitleActive: "#FFFFFF",
      nameplateMeta: "#64748B",
      nameplateMetaActive: "#BFDBFE",
    },
  },

  parchment: {
    id: "parchment",
    name: "Warm Paper",
    shortName: "Paper",
    mode: "light",
    description: "Architectural vellum & travertine with terracotta accents",
    themeColorMeta: "#F5F0E6",
    swatches: ["#F5F0E6", "#FDFBF7", "#B84722"],
    viewport: {
      background: "#F5F0E6",
      fog: "#F5F0E6",
      fogDensity: 0.007,
      exposure: 1.04,
      hemiSky: "#FFF9EE",
      hemiGround: "#D6CBB8",
      hemiIntensity: 0.96,
      keyColor: "#FFF3E0",
      keyIntensity: 1.72,
      rimColor: "#FDE8D0",
      rimIntensity: 0.58,
      floorBase: "#F5F0E6",
      floorMinorGrid: "#E7DFCF",
      floorMajorGrid: "#D6CAB5",
      floorCrosshair: "#B9A98E",
      originRing: "#CBBCA4",
      deckBase: "#FBF8F1",
      deckMinorGrid: "#EAE3D4",
      deckBorder: "#DDD3C0",
      foundation: "#CFC3AE",
      plinthSlab: "#FDFBF7",
      trimDefault: "#9A8D79",
      trimActive: "#B84722",
      trimActiveEmissive: "#9A391A",
      trimBookmarked: "#C97A16",
      trimBookmarkedEmissive: "#A45E0B",
      bridgeBeam: "#DED4C2",
      bridgeRail: "#C2522B",
      bridgePier: "#9A8D79",
      cap: "#E6DEC9",
      fileCollar: "#9E907B",
      fileBadgeBg: "#241E18",
      fileBadgeText: "#FDFBF7",
      fileBadgeBorder: "#4A4035",
      beaconMast: "#A45E0B",
      beaconCollar: "#3E352B",
      beaconFlag: "#E59020",
      beaconFlagEmissive: "#B86B10",
      selectHighlight: "#B84722",
      hoverHighlight: "#6E6254",
      selectedFile: "#B84722",
      subduedFile: "#DFD7C8",
      nameplateBg: "#FDFBF7",
      nameplateBgActive: "#6B2714",
      nameplateBorder: "#D4C8B4",
      nameplateBorderActive: "#B84722",
      nameplateBorderBookmarked: "#C97A16",
      nameplateTick: "#B84722",
      nameplateTickActive: "#FDBA74",
      nameplateTickBookmarked: "#E59020",
      nameplateTitle: "#1F1C18",
      nameplateTitleActive: "#FFFBF5",
      nameplateMeta: "#685E52",
      nameplateMetaActive: "#FDE3D2",
    },
  },

  botanical: {
    id: "botanical",
    name: "Sage Atelier",
    shortName: "Sage",
    mode: "light",
    description: "Mineral celadon stone studio with deep botanical emerald",
    themeColorMeta: "#EFF4F0",
    swatches: ["#EFF4F0", "#FAFDFB", "#1F6E52"],
    viewport: {
      background: "#EFF4F0",
      fog: "#EFF4F0",
      fogDensity: 0.007,
      exposure: 1.05,
      hemiSky: "#F0FDF7",
      hemiGround: "#C4D4C9",
      hemiIntensity: 0.94,
      keyColor: "#FFFDF6",
      keyIntensity: 1.72,
      rimColor: "#D1FAE5",
      rimIntensity: 0.6,
      floorBase: "#EFF4F0",
      floorMinorGrid: "#E0EAE3",
      floorMajorGrid: "#CCDCD1",
      floorCrosshair: "#A3BEAC",
      originRing: "#B5CBB9",
      deckBase: "#F6FAF7",
      deckMinorGrid: "#E3EDE6",
      deckBorder: "#D2E0D6",
      foundation: "#C2D3C7",
      plinthSlab: "#FAFDFB",
      trimDefault: "#849E8E",
      trimActive: "#1F6E52",
      trimActiveEmissive: "#16523D",
      trimBookmarked: "#C97A16",
      trimBookmarkedEmissive: "#A45E0B",
      bridgeBeam: "#D3E0D7",
      bridgeRail: "#247D5E",
      bridgePier: "#849E8E",
      cap: "#DCE8DF",
      fileCollar: "#7D9887",
      fileBadgeBg: "#12241C",
      fileBadgeText: "#F4FBF7",
      fileBadgeBorder: "#2D4F40",
      beaconMast: "#A45E0B",
      beaconCollar: "#243B31",
      beaconFlag: "#E59020",
      beaconFlagEmissive: "#B86B10",
      selectHighlight: "#1F6E52",
      hoverHighlight: "#4D6A5C",
      selectedFile: "#1F6E52",
      subduedFile: "#D4DFD7",
      nameplateBg: "#FAFDFB",
      nameplateBgActive: "#0D3829",
      nameplateBorder: "#C4D6CA",
      nameplateBorderActive: "#1F6E52",
      nameplateBorderBookmarked: "#C97A16",
      nameplateTick: "#1F6E52",
      nameplateTickActive: "#6EE7B7",
      nameplateTickBookmarked: "#E59020",
      nameplateTitle: "#10231B",
      nameplateTitleActive: "#F4FBF7",
      nameplateMeta: "#4F6B5D",
      nameplateMetaActive: "#A7F3D0",
    },
  },

  obsidian: {
    id: "obsidian",
    name: "Midnight Slate",
    shortName: "Obsidian",
    mode: "dark",
    description: "Deep obsidian carbon studio with electric blue highlights",
    themeColorMeta: "#0B1120",
    swatches: ["#0B1120", "#111827", "#3B82F6"],
    viewport: {
      background: "#0B1120",
      fog: "#0B1120",
      fogDensity: 0.0076,
      exposure: 1.12,
      hemiSky: "#93C5FD",
      hemiGround: "#1E293B",
      hemiIntensity: 0.72,
      keyColor: "#F8FAFC",
      keyIntensity: 1.9,
      rimColor: "#60A5FA",
      rimIntensity: 0.95,
      floorBase: "#0B1120",
      floorMinorGrid: "#131D31",
      floorMajorGrid: "#1E2B44",
      floorCrosshair: "#334766",
      originRing: "#334155",
      deckBase: "#162033",
      deckMinorGrid: "#1F2D46",
      deckBorder: "#2B3D5E",
      foundation: "#0F172A",
      plinthSlab: "#1E293B",
      trimDefault: "#475569",
      trimActive: "#3B82F6",
      trimActiveEmissive: "#2563EB",
      trimBookmarked: "#F59E0B",
      trimBookmarkedEmissive: "#D97706",
      bridgeBeam: "#263449",
      bridgeRail: "#60A5FA",
      bridgePier: "#334155",
      cap: "#64748B",
      fileCollar: "#475569",
      fileBadgeBg: "#0F172A",
      fileBadgeText: "#F1F5F9",
      fileBadgeBorder: "#334155",
      beaconMast: "#D97706",
      beaconCollar: "#94A3B8",
      beaconFlag: "#FBBF24",
      beaconFlagEmissive: "#D97706",
      selectHighlight: "#60A5FA",
      hoverHighlight: "#94A3B8",
      selectedFile: "#3B82F6",
      subduedFile: "#273449",
      nameplateBg: "#111827",
      nameplateBgActive: "#1D4ED8",
      nameplateBorder: "#334155",
      nameplateBorderActive: "#60A5FA",
      nameplateBorderBookmarked: "#F59E0B",
      nameplateTick: "#3B82F6",
      nameplateTickActive: "#93C5FD",
      nameplateTickBookmarked: "#FBBF24",
      nameplateTitle: "#F1F5F9",
      nameplateTitleActive: "#FFFFFF",
      nameplateMeta: "#94A3B8",
      nameplateMetaActive: "#DBEAFE",
    },
  },

  blueprint: {
    id: "blueprint",
    name: "Deep Blueprint",
    shortName: "Blueprint",
    mode: "dark",
    description: "Technical Prussian cyanotype CAD view with cyan accents",
    themeColorMeta: "#081428",
    swatches: ["#081428", "#0D1E3A", "#22D3EE"],
    viewport: {
      background: "#081428",
      fog: "#081428",
      fogDensity: 0.0074,
      exposure: 1.14,
      hemiSky: "#A5F3FC",
      hemiGround: "#0F2547",
      hemiIntensity: 0.78,
      keyColor: "#F0F9FF",
      keyIntensity: 1.85,
      rimColor: "#22D3EE",
      rimIntensity: 1.0,
      floorBase: "#081428",
      floorMinorGrid: "#0F2445",
      floorMajorGrid: "#193866",
      floorCrosshair: "#2A5A9C",
      originRing: "#25508A",
      deckBase: "#0F2342",
      deckMinorGrid: "#17335E",
      deckBorder: "#234A82",
      foundation: "#0A1931",
      plinthSlab: "#13294B",
      trimDefault: "#386194",
      trimActive: "#22D3EE",
      trimActiveEmissive: "#0891B2",
      trimBookmarked: "#F59E0B",
      trimBookmarkedEmissive: "#D97706",
      bridgeBeam: "#1B3863",
      bridgeRail: "#22D3EE",
      bridgePier: "#274B7D",
      cap: "#4F83B8",
      fileCollar: "#325C91",
      fileBadgeBg: "#0A1B36",
      fileBadgeText: "#EFF6FF",
      fileBadgeBorder: "#25508A",
      beaconMast: "#F59E0B",
      beaconCollar: "#7DD3FC",
      beaconFlag: "#FBBF24",
      beaconFlagEmissive: "#D97706",
      selectHighlight: "#22D3EE",
      hoverHighlight: "#7DD3FC",
      selectedFile: "#06B6D4",
      subduedFile: "#1A3358",
      nameplateBg: "#0D1E3A",
      nameplateBgActive: "#0E7490",
      nameplateBorder: "#234A82",
      nameplateBorderActive: "#22D3EE",
      nameplateBorderBookmarked: "#F59E0B",
      nameplateTick: "#22D3EE",
      nameplateTickActive: "#A5F3FC",
      nameplateTickBookmarked: "#FBBF24",
      nameplateTitle: "#EFF6FF",
      nameplateTitleActive: "#FFFFFF",
      nameplateMeta: "#93B4D8",
      nameplateMetaActive: "#CFFAFE",
    },
  },

  graphite: {
    id: "graphite",
    name: "Warm Graphite",
    shortName: "Graphite",
    mode: "dark",
    description: "Architectural charcoal basalt studio with brushed brass accents",
    themeColorMeta: "#121110",
    swatches: ["#121110", "#1B1917", "#E0A03B"],
    viewport: {
      background: "#121110",
      fog: "#121110",
      fogDensity: 0.0074,
      exposure: 1.12,
      hemiSky: "#FDE6C4",
      hemiGround: "#292521",
      hemiIntensity: 0.72,
      keyColor: "#FFF5E6",
      keyIntensity: 1.88,
      rimColor: "#F5C06B",
      rimIntensity: 0.85,
      floorBase: "#121110",
      floorMinorGrid: "#1C1A17",
      floorMajorGrid: "#2B2723",
      floorCrosshair: "#4A433B",
      originRing: "#443D35",
      deckBase: "#1E1B18",
      deckMinorGrid: "#2A2622",
      deckBorder: "#3A342E",
      foundation: "#161412",
      plinthSlab: "#26231F",
      trimDefault: "#5C5349",
      trimActive: "#E0A03B",
      trimActiveEmissive: "#B87C22",
      trimBookmarked: "#F59E0B",
      trimBookmarkedEmissive: "#D97706",
      bridgeBeam: "#312D28",
      bridgeRail: "#E0A03B",
      bridgePier: "#474038",
      cap: "#786E61",
      fileCollar: "#5C5349",
      fileBadgeBg: "#171513",
      fileBadgeText: "#F4EFE8",
      fileBadgeBorder: "#453E36",
      beaconMast: "#E0A03B",
      beaconCollar: "#B8ADA0",
      beaconFlag: "#FBBF24",
      beaconFlagEmissive: "#D97706",
      selectHighlight: "#E8AE4E",
      hoverHighlight: "#B8ADA0",
      selectedFile: "#E0A03B",
      subduedFile: "#332E29",
      nameplateBg: "#1B1917",
      nameplateBgActive: "#54350A",
      nameplateBorder: "#3E3831",
      nameplateBorderActive: "#E8AE4E",
      nameplateBorderBookmarked: "#F59E0B",
      nameplateTick: "#E0A03B",
      nameplateTickActive: "#FDE68A",
      nameplateTickBookmarked: "#FBBF24",
      nameplateTitle: "#F4EFE8",
      nameplateTitleActive: "#FFFDF9",
      nameplateMeta: "#A69E93",
      nameplateMetaActive: "#FEF3C7",
    },
  },
};

export const THEME_ORDER: ThemeId[] = [
  "atelier",
  "parchment",
  "botanical",
  "obsidian",
  "blueprint",
  "graphite",
];

export const LIGHT_THEMES: ThemeId[] = ["atelier", "parchment", "botanical"];
export const DARK_THEMES: ThemeId[] = ["obsidian", "blueprint", "graphite"];

export function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return (
    value === "atelier" ||
    value === "parchment" ||
    value === "botanical" ||
    value === "obsidian" ||
    value === "blueprint" ||
    value === "graphite"
  );
}

export function getInitialThemeId(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(saved)) return saved;
  } catch {
    // Ignore storage access errors
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "obsidian";
  }
  return "atelier";
}

export function applyThemeToDocument(themeId: ThemeId): void {
  const theme = APP_THEMES[themeId];
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.themeMode = theme.mode;

  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute("content", theme.mode);
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute("content", theme.themeColorMeta);
  }
}
