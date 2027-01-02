import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Moon, Sun } from "lucide-react";
import {
  APP_THEMES,
  DARK_THEMES,
  LIGHT_THEMES,
  type ThemeId,
} from "../lib/themes";

interface ThemeSwitcherProps {
  themeId: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
}

export function ThemeSwitcher({ themeId, onSelectTheme }: ThemeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeTheme = APP_THEMES[themeId];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const renderGroup = (label: string, ids: ThemeId[]) => (
    <div className="py-1">
      <div className="px-3 py-1 text-[10px] font-semibold tracking-wider text-[var(--ui-text-subtle)] uppercase">
        {label}
      </div>
      {ids.map((id) => {
        const theme = APP_THEMES[id];
        const isSelected = id === themeId;
        return (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={isSelected}
            onClick={() => {
              onSelectTheme(id);
              setOpen(false);
            }}
            className={`flex w-full items-center gap-3 px-3 py-2 text-left transition-colors ${
              isSelected
                ? "bg-[var(--ui-accent-soft-bg)] text-[var(--ui-text)]"
                : "text-[var(--ui-text-body)] hover:bg-[var(--ui-surface-hover)]"
            }`}
          >
            {/* 3-tone architectural swatch */}
            <span
              className="flex h-5 w-8 shrink-0 overflow-hidden rounded border border-[var(--ui-border-strong)]"
              aria-hidden="true"
            >
              <span className="h-full w-1/3" style={{ backgroundColor: theme.swatches[0] }} />
              <span className="h-full w-1/3" style={{ backgroundColor: theme.swatches[1] }} />
              <span className="h-full w-1/3" style={{ backgroundColor: theme.swatches[2] }} />
            </span>

            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-[var(--ui-text)]">
                {theme.name}
              </span>
              <span className="block truncate text-[11px] text-[var(--ui-text-muted)]">
                {theme.description}
              </span>
            </span>

            <span className="flex h-4 w-4 shrink-0 items-center justify-center">
              {isSelected && <Check className="h-3.5 w-3.5 text-[var(--ui-accent)]" />}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Theme: ${activeTheme.name}`}
        title={`Theme: ${activeTheme.name}`}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ui-text)] whitespace-nowrap transition-colors hover:bg-[var(--ui-surface-subtle)]"
      >
        {activeTheme.mode === "dark" ? (
          <Moon className="h-3.5 w-3.5 text-[var(--ui-accent)]" />
        ) : (
          <Sun className="h-3.5 w-3.5 text-[var(--ui-accent)]" />
        )}
        <span className="hidden sm:inline">{activeTheme.shortName}</span>
        <ChevronDown
          className={`h-3 w-3 text-[var(--ui-text-subtle)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Choose app theme"
          className="absolute right-0 top-full z-50 mt-2 max-h-[75vh] w-72 divide-y divide-[var(--ui-border-divider)] overflow-y-auto rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] shadow-xl"
        >
          {renderGroup("Light Themes", LIGHT_THEMES)}
          {renderGroup("Dark Themes", DARK_THEMES)}
        </div>
      )}
    </div>
  );
}
