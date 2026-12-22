import type { ShortcutEdit } from "@burrow/ui";
import { api, toAppError, type Keybindings, type Settings } from "../../api";
import { fail } from "../requests";
import type { Slice } from "../store";

export interface SettingsSlice {
  settings: Settings | null;
  keybindings: Keybindings;
  loadSettings: () => Promise<void>;
  /** `quiet` skips the toast, for settings that apply as they change. */
  saveSettings: (settings: Settings, opts?: { quiet?: boolean }) => Promise<void>;
  /** Saves a field's change; Rust's message when it refuses, for the field to show (no toast). */
  commitSettings: (patch: Partial<Settings>) => Promise<string | undefined>;
  editKeybinding: (edit: ShortcutEdit) => Promise<void>;
}

export const settingsSlice: Slice<SettingsSlice> = {
  create: (set, get) => ({
    settings: null,
    keybindings: {},

    async loadSettings() {
      try {
        const [settings, keybindings] = await Promise.all([api.getSettings(), api.getKeybindings().catch(() => ({}))]);
        set({ settings, keybindings });
      } catch (e) {
        fail(e, "Could not load settings");
      }
    },

    async saveSettings(settings, opts) {
      try {
        set({ settings: await api.updateSettings(settings) });
        if (!opts?.quiet) get().toast("success", "Settings saved");
      } catch (e) {
        fail(e, "Could not save settings");
      }
    },

    async commitSettings(patch) {
      const current = get().settings;
      if (!current) return undefined;
      try {
        set({ settings: await api.updateSettings({ ...current, ...patch }) });
        return undefined;
      } catch (e) {
        return toAppError(e).message;
      }
    },

    async editKeybinding(edit) {
      try {
        set({ keybindings: await api.editKeybinding(edit) });
      } catch (e) {
        fail(e, "Could not save shortcuts");
      }
    },
  }),
};
