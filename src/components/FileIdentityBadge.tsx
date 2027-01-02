import type { FileCategory, FileNode } from "../types/fs";
import { CATEGORY_SHAPE_SPECS, getFileVisualIdentity, type FileArchetype } from "../lib/fileVisuals";

interface ArchetypeGlyphProps {
  archetype: FileArchetype;
  color: string;
  className?: string;
}

/**
 * Miniature geometric glyph matching each file category's 3D architectural silhouette:
 * - tower (code): stepped vertical monolith
 * - pavilion (media): octagonal faceted gallery
 * - folio (docs): slanted architectural lectern/page
 * - strata (data): tiered horizontal stack
 * - silo (other): circular drum/cylinder
 */
export function ArchetypeGlyph({ archetype, color, className = "h-3 w-3" }: ArchetypeGlyphProps) {
  switch (archetype) {
    case "tower":
      return (
        <svg viewBox="0 0 12 12" className={className} aria-hidden="true">
          <path d="M4 1h4v2h1.5v8h-7V3H4V1Z" fill={color} />
          <rect x="3.5" y="5" width="5" height="1" fill="currentColor" fillOpacity="0.25" />
        </svg>
      );
    case "pavilion":
      return (
        <svg viewBox="0 0 12 12" className={className} aria-hidden="true">
          <polygon points="4,1.2 8,1.2 10.8,4 10.8,8 8,10.8 4,10.8 1.2,8 1.2,4" fill={color} />
        </svg>
      );
    case "folio":
      return (
        <svg viewBox="0 0 12 12" className={className} aria-hidden="true">
          <polygon points="2,3.6 10,1.2 10,10.8 2,10.8" fill={color} />
        </svg>
      );
    case "strata":
      return (
        <svg viewBox="0 0 12 12" className={className} aria-hidden="true">
          <rect x="1.5" y="8.2" width="9" height="2.4" rx="0.5" fill={color} />
          <rect x="2.2" y="4.9" width="7.6" height="2.3" rx="0.5" fill={color} />
          <rect x="3" y="1.6" width="6" height="2.3" rx="0.5" fill={color} />
        </svg>
      );
    case "silo":
      return (
        <svg viewBox="0 0 12 12" className={className} aria-hidden="true">
          <circle cx="6" cy="6" r="4.6" fill={color} />
          <circle cx="6" cy="6" r="1.8" fill="currentColor" fillOpacity="0.28" />
        </svg>
      );
  }
}

export function CategoryShapeGlyph({
  category,
  color,
  className = "h-3 w-3",
}: {
  category: FileCategory;
  color: string;
  className?: string;
}) {
  return (
    <ArchetypeGlyph
      archetype={CATEGORY_SHAPE_SPECS[category].archetype}
      color={color}
      className={className}
    />
  );
}

interface FileExtensionBadgeProps {
  file: FileNode;
  compact?: boolean;
}

/**
 * Crisp architectural file-type tag combining the file's 3D silhouette glyph
 * and uppercase extension code with its extension-specific color signature.
 */
export function FileExtensionBadge({ file, compact = false }: FileExtensionBadgeProps) {
  const identity = getFileVisualIdentity(file);

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded border border-[var(--ui-border-subtle)] bg-[var(--ui-surface-subtle)] font-mono font-medium uppercase tracking-tight text-[var(--ui-text)] ${
        compact ? "px-1.5 py-0.5 text-[10px] leading-none" : "px-2 py-0.5 text-[11px] leading-none"
      }`}
      title={`${identity.typeLabel} · ${identity.shapeName} form`}
    >
      <ArchetypeGlyph
        archetype={identity.archetype}
        color={identity.baseHex}
        className={compact ? "h-2.5 w-2.5 shrink-0" : "h-3 w-3 shrink-0"}
      />
      <span>{identity.badgeTag}</span>
    </span>
  );
}
