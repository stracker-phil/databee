import { api, type Address, type AppError, type ColumnInfo, type ConnectionSpec, type Home, type ObjectAction, type SnapshotInfo } from "../../api";
import { fail } from "../requests";
import type { Slice, Store } from "../store";

export interface Toast {
  id: number;
  kind: "error" | "info" | "success";
  message: string;
  /** How many times the same message was reported while it was showing. */
  count: number;
}

type Dialog =
  | { type: "connect"; spec?: ConnectionSpec; error?: AppError }
  | { type: "password"; spec: ConnectionSpec; account: string | null; error?: string; savePassword: boolean }
  | { type: "confirm"; title: string; message: string; confirmLabel: string; onConfirm: () => void }
  | { type: "prompt"; title: string; value: string; onSubmit: (value: string) => void }
  /** A rule action on a row, or on a table address without a filter: its params and what it writes, before it is queued. */
  | { type: "action"; address: Address; action: ObjectAction }
  | { type: "insertRow"; database: string; table: string; columns: ColumnInfo[] }
  /** How a saved query shows on the readout; `null` is not pinned. */
  | { type: "pin"; title: string; pin: Home | null; onSubmit: (pin: Home | null) => void }
  /** The shortcut overview of the scopes that were active when it opened. */
  | { type: "shortcuts"; scopes: string[] }
  /** The snapshots of a row or saved query, newest first; picking one marks what changed since. */
  | { type: "snapshots"; title: string; snapshots: SnapshotInfo[]; onPick: (id: string) => void };

/** Something opened in a session; the palette offers it again only there. */
export type RecentNav = { sessionId: string } & (
  | { kind: "entity"; entity: string; id: string; title: string }
  | { kind: "table"; database: string; table: string }
);

/**
 * What is under the pointer: a value (its provenance text and table), or a table link such as a sidebar
 * row or a section band (`linked`), which lights every element of that table (docs/ux.md); a sidebar row
 * (`sidebar`) also dims everything else in the panes.
 */
export interface ValueHover {
  src: string | null;
  table: string | null;
  linked: boolean;
  sidebar: boolean;
}

export const NO_HOVER: ValueHover = { src: null, table: null, linked: false, sidebar: false };

export interface UiSlice {
  toasts: Toast[];
  dialog: Dialog | null;
  /** Shown as reported by `settings_shown`, and the page last requested from this window. */
  settingsWindow: { shown: boolean; page?: string };
  sidebarPanel: "tables" | "history";
  paletteOpen: boolean;
  /** Text the palette opens with, e.g. `t:` for tables. */
  paletteSeed: string;
  recentNav: RecentNav[];
  /** Shown in the status bar instead of the address while set. */
  hover: ValueHover;
  toast: (kind: Toast["kind"], message: string) => void;
  dismissToast: (id: number) => void;
  openDialog: (dialog: Dialog) => void;
  /** Opens the Settings window at a page or section, else where it was. */
  openSettings: (page?: string) => void;
  closeSettings: () => void;
  setSettingsShown: (shown: boolean) => void;
  closeDialog: () => void;
  setSidebarPanel: (panel: UiSlice["sidebarPanel"]) => void;
  setPaletteOpen: (open: boolean, seed?: string) => void;
  setHover: (hover: ValueHover) => void;
}

let nextToastId = 1;

const recentKey = (r: RecentNav) => JSON.stringify(r.kind === "entity" ? [r.sessionId, r.kind, r.entity, r.id] : [r.sessionId, r.kind, r.database, r.table]);

const RECENT_PER_SESSION = 20;

/** Keeps the last opened entities and tables of each session for the palette's Recent section. */
export function remembered(s: Store, item: RecentNav): Partial<Store> {
  const rest = s.recentNav.filter((r) => recentKey(r) !== recentKey(item));
  let ofSession = 0;
  return { recentNav: [item, ...rest].filter((r) => r.sessionId !== item.sessionId || ++ofSession <= RECENT_PER_SESSION) };
}

export const uiSlice: Slice<UiSlice> = {
  create: (set, get) => ({
    toasts: [],
    dialog: null,
    settingsWindow: { shown: false },
    sidebarPanel: "tables",
    paletteOpen: false,
    paletteSeed: "",
    recentNav: [],
    hover: NO_HOVER,

    toast(kind, message) {
      if (kind === "error") void api.logError(message).catch(() => {});
      const same = get().toasts.find((t) => t.kind === kind && t.message === message);
      if (same) {
        set((s) => ({ toasts: s.toasts.map((t) => (t.id === same.id ? { ...t, count: t.count + 1 } : t)) }));
        return;
      }
      const id = nextToastId++;
      set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, message, count: 1 }] }));
    },

    dismissToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    openSettings(page) {
      set((s) => ({ settingsWindow: { ...s.settingsWindow, page: page ?? s.settingsWindow.page } }));
      void api.openSettings(page).catch((e) => fail(e, "Could not open Settings"));
    },

    closeSettings() {
      void api.hideSettings().catch((e) => fail(e, "Could not close Settings"));
    },

    setSettingsShown(shown) {
      set((s) => ({ settingsWindow: { ...s.settingsWindow, shown } }));
    },

    openDialog(dialog) {
      set({ dialog });
    },

    closeDialog() {
      set({ dialog: null });
    },

    setSidebarPanel(sidebarPanel) {
      set({ sidebarPanel });
    },

    setPaletteOpen(paletteOpen, seed = "") {
      set({ paletteOpen, paletteSeed: seed });
    },

    setHover(hover) {
      const current = get().hover;
      if (current.src !== hover.src || current.table !== hover.table || current.linked !== hover.linked || current.sidebar !== hover.sidebar) set({ hover });
    },
  }),
  sessionClosed: (sessionId, s) => ({ recentNav: s.recentNav.filter((r) => r.sessionId !== sessionId) }),
};
