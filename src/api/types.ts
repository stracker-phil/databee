// Re-exports the IPC types generated from Rust (`bun run types`); everything defined below is frontend-only.
import type { StatusTone } from "@burrow/ui";
import type { LogLevel, UiState } from "./types.gen";

export type * from "./types.gen";

/** Text size bounds and defaults in px; Rust's `Settings::sanitized` clamps to the same range. */
export const TEXT_SIZES = {
  ui: { min: 10, max: 24, default: 13 },
  data: { min: 9, max: 28, default: 12 },
} as const;

/** Bounds of the numeric settings. Rust's `Settings::sanitized` is the source of truth; keep these equal. */
export const SETTINGS_LIMITS = {
  rowLimit: { min: 10, max: 100_000 },
  queryTimeoutSecs: { min: 1, max: 3600 },
  liveIntervalSecs: { min: 1, max: 60 },
  maxPanes: { min: 1, max: 3 },
  maxCellChars: { min: 20, max: 100_000 },
  connectTimeoutSecs: { min: 1, max: 120 },
  // `default_port` is a u16; `sanitized` only replaces 0.
  defaultPort: { min: 1, max: 65_535 },
} as const;

/** Least to most detail, as the Logging page lists them. */
const LOG_LEVEL_RANK: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3, trace: 4 };
/** The `Record` makes the compiler check every Rust level is listed. */
export const LOG_LEVELS = (Object.keys(LOG_LEVEL_RANK) as LogLevel[]).sort((a, b) => LOG_LEVEL_RANK[a] - LOG_LEVEL_RANK[b]);

/** Accent hues, defined by every scheme. Rust's `ACCENTS` is the source of truth; keep these equal. */
export const ACCENTS = ["orange", "gold", "red", "magenta", "purple", "indigo", "blue", "teal", "graphite"] as const;

/** Built-in color schemes (`src/styles/schemes/<id>.css`). Ids match Rust's `SCHEMES`. */
export const SCHEMES = [
  { id: "ayu-mirage", label: "Ayu Mirage", dark: true },
  { id: "monokai", label: "Monokai", dark: true },
  { id: "nord", label: "Nord", dark: true },
  { id: "solarized-dark", label: "Solarized Dark", dark: true },
  { id: "ayu-light", label: "Ayu Light", dark: false },
  { id: "catppuccin-latte", label: "Catppuccin Latte", dark: false },
  { id: "github-light", label: "GitHub Light", dark: false },
  { id: "solarized-light", label: "Solarized Light", dark: false },
] as const;
export type SchemeId = (typeof SCHEMES)[number]["id"];

/** Families bundled in `src/assets/fonts/`; the font settings fall back to them when empty. */
export const BUNDLED_FONTS = { ui: "Geist", mono: "JetBrains Mono" } as const;

/** Shortcut overrides by command id; `null` unbinds. Rust: the `Keybindings` alias (a map, so ts-rs can't export it). */
export type Keybindings = Record<string, string | null>;

/** A Settings → Status row as Rust sends it (`burrow_core::status::StatusRow`, which ts-rs can't export). */
export interface StatusRow {
  label: string;
  description?: string;
  value: string;
  tone: StatusTone;
  command?: string;
  commandLabel?: string;
  copyText?: string;
}

export interface StatusGroup {
  title: string;
  rows: StatusRow[];
}

/** What `app_status` reports (Rust: `diagnostics::AppStatus`). */
export interface AppStatus {
  /** Settings → Status: the build and the open connections. */
  groups: StatusGroup[];
  version: string;
  /** With the home folder as `~`. */
  dataFolder: string;
  logFolder: string;
  logLevel: LogLevel;
  /** The level comes from `--log-level` for this run, not from Settings. */
  logLevelFromCli: boolean;
}

export type PaneSize = "valueColumnWidth" | "sqlEditorHeight";

export const EMPTY_UI_STATE: UiState = { tables: {}, valueColumnWidth: null, sqlEditorHeight: null, sidebarHidden: false, collapsedGroups: {} };
