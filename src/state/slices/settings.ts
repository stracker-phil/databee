import type { ShortcutEdit } from "@burrow/ui";
import { api, toAppError, type Keybindings, type Settings } from "../../api";
import { fail } from "../requests";
import type { Slice } from "../store";

export interface SettingsSlice {
  settings: Settings | null;
  keybindings: Keybindings;
  loadSettings: () => Promise<void>;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  /** Saves a field's change; Rust's message when it refuses, for the field to show (no toast). */
  commitSettings: (patch: Partial<Settings>) => Promise<string | undefined>;
  editKeybinding: (edit: ShortcutEdit) => Promise<void>;
}

export const settingsSlice: Slice<SettingsSlice> = {
  create: (set) => ({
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

    async saveSettings(patch) {
      try {
        set({ settings: await api.updateSettings(patch) });
      } catch (e) {
        fail(e, "Could not save settings");
      }
    },

    async commitSettings(patch) {
      try {
        set({ settings: await api.updateSettings(patch) });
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
