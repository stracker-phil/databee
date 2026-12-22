import { SettingsWindow as BurrowSettingsWindow, useSettingsRoute } from "@burrow/ui";
import { api } from "../../api";
import { settingsPages, useSettingsPagesVersion } from "../../registry/settingsPages";
import { useStore } from "../../state/store";

/** Burrow's window over the registered pages, once the settings are loaded. It opens at the page or row id in
 *  `?page=` and follows Rust's `open_settings`. */
export function SettingsWindow() {
  useSettingsPagesVersion();
  const loaded = useStore((s) => s.settings !== null);
  const pages = settingsPages();
  const { page, onPageChange, reveal } = useSettingsRoute(pages, { listen: api.onOpenSettings, record: loaded });
  if (!loaded || !page) return null;
  return <BurrowSettingsWindow pages={pages} page={page} onPageChange={onPageChange} reveal={reveal} />;
}
