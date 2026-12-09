/** What every Settings page shares: the loaded settings and their two save paths. */
import type { Settings } from "../../api";
import { useStore } from "../../state/store";

export const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);

export interface SettingsForm {
  s: Settings;
  /** Saves a switch or a choice at once, quietly. */
  set: (patch: Partial<Settings>) => void;
  /** Saves a field; resolves to Rust's message when it refuses, which the field shows. */
  commit: (patch: Partial<Settings>) => Promise<string | undefined>;
}

function set(patch: Partial<Settings>) {
  const store = useStore.getState();
  if (store.settings) void store.saveSettings({ ...store.settings, ...patch }, { quiet: true });
}

const commit = (patch: Partial<Settings>) => useStore.getState().commitSettings(patch);

/** For pages inside the Settings window, which renders them only once the settings are loaded. */
export function useSettingsForm(): SettingsForm {
  const s = useStore((st) => st.settings);
  if (!s) throw new Error("A Settings page rendered before the settings loaded");
  return { s, set, commit };
}

