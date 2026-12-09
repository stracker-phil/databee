import { applyAppearance, applyTextSize, resolveScheme, useAppearance, type SchemePerMode } from "@burrow/ui";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { SCHEMES, type SchemeId, type Settings } from "../api";

/** Padding in px above and below a row's line, by row-padding step (1 to 4). */
export const ROW_PADDING_PX: Record<number, number> = { 1: 1, 2: 3, 3: 5, 4: 8 };

/** Padding in px for a row-padding step; out-of-range steps (hand-edited settings) get the default step. */
export function rowPaddingPx(step: number): number {
  return ROW_PADDING_PX[step] ?? ROW_PADDING_PX[2];
}

// One query for the whole app; matchMedia is missing in some test environments.
const darkQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function subscribeToSystemTheme(onChange: () => void) {
  darkQuery?.addEventListener("change", onChange);
  return () => darkQuery?.removeEventListener("change", onChange);
}

const systemIsDark = () => darkQuery?.matches ?? false;

function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeToSystemTheme, systemIsDark);
}

type SchemeSettings = Pick<Settings, "theme" | "lightScheme" | "darkScheme">;

const DEFAULT_SCHEMES: SchemeSettings = { theme: "system", lightScheme: "ayu-light", darkScheme: "ayu-mirage" };

type Scheme = (typeof SCHEMES)[number];

/** A stored scheme id, or for an unknown one (a hand-edited or removed scheme) the first scheme of its side. */
function knownScheme(id: string, dark: boolean): Scheme {
  return SCHEMES.find((s) => s.id === id) ?? SCHEMES.find((s) => s.dark === dark) ?? SCHEMES[0];
}

/** DataBee's three scheme settings as Burrow's scheme per macOS mode: a fixed theme uses its side in both modes. */
export function schemeChoice(settings: SchemeSettings | null): SchemePerMode {
  const { theme, lightScheme, darkScheme } = settings ?? DEFAULT_SCHEMES;
  const light = knownScheme(lightScheme, false).id;
  const dark = knownScheme(darkScheme, true).id;
  if (theme === "light") return { light, dark: light };
  if (theme === "dark") return { light: dark, dark };
  return { light, dark };
}

interface ResolvedScheme {
  id: SchemeId;
  dark: boolean;
}

/** The applied scheme, for code that can't read CSS tokens (CodeMirror's light/dark base). */
export function useResolvedScheme(settings: SchemeSettings | null): ResolvedScheme {
  const id = resolveScheme(schemeChoice(settings), useSystemDark());
  const scheme = knownScheme(id, false);
  return { id: scheme.id, dark: scheme.dark };
}

/** Applies the default scheme for the macOS mode before settings load, so the first paint has colors. */
export function applyInitialScheme() {
  applyAppearance(schemeChoice(null));
}

/** A family name the user typed, quoted for CSS and put in front of the bundled stack. */
function fontStack(family: string | null, bundled: string): string | null {
  if (!family) return null;
  return `"${family.replace(/["\\]/g, "\\$&")}", var(${bundled})`;
}

function setOrRemove(style: CSSStyleDeclaration, name: string, value: string | null) {
  if (value) style.setProperty(name, value);
  else style.removeProperty(name);
}

/** Applies the row padding, text sizes and fonts to <html> so CSS tokens pick them up. */
export function applyMetrics(settings: Settings) {
  const { style } = document.documentElement;
  style.setProperty("--pad", `${rowPaddingPx(settings.rowPadding)}px`);
  applyTextSize({ ui: settings.uiFontSize, data: settings.dataFontSize });
  setOrRemove(style, "--font-ui", fontStack(settings.fontUi, "--font-ui-bundled"));
  setOrRemove(style, "--font-mono", fontStack(settings.fontMono, "--font-mono-bundled"));
}

/**
 * Keeps a window's look in step with the settings and macOS: scheme and accent through Burrow, then the
 * metrics and the row height. `accent` is the one in effect (the open database's own), else the setting's.
 */
export function useSettingsLook(settings: Settings | null, accent: string | null = settings?.accent ?? null) {
  useAppearance(schemeChoice(settings), accent ?? undefined);
  useLayoutEffect(() => {
    if (!settings) return;
    applyMetrics(settings);
    syncRowHeight();
  }, [settings]);
}

// The virtualizer needs the row height in px; CSS owns it as `--row-h`.
// Measured on each appearance change; layout-less environments (tests) keep the default.
const DEFAULT_ROW_HEIGHT = 26;
let rowHeight = DEFAULT_ROW_HEIGHT;
const rowHeightListeners = new Set<() => void>();

function measureRowHeight(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position: absolute; visibility: hidden; height: var(--row-h)";
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height > 0 ? Math.round(height) : DEFAULT_ROW_HEIGHT;
}

function publishRowHeight(next: number) {
  if (next === rowHeight) return;
  rowHeight = next;
  rowHeightListeners.forEach((listener) => listener());
}

function subscribeToRowHeight(onChange: () => void) {
  rowHeightListeners.add(onChange);
  return () => {
    rowHeightListeners.delete(onChange);
  };
}

/** Re-reads `--row-h` after `applyAppearance` and notifies `useRowHeight` users when it changed. */
export function syncRowHeight() {
  publishRowHeight(measureRowHeight());
}

export function useRowHeight(): number {
  return useSyncExternalStore(subscribeToRowHeight, () => rowHeight);
}
