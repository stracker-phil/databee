import { resolveSettingsTarget, SettingsWindow as BurrowSettingsWindow, type SettingsReveal, useRecordedView } from "@burrow/ui";
import { settingsPages, useSettingsPagesVersion } from "../../registry/settingsPages";
import { useStore } from "../../state/store";

/** What Settings is asked to show: a page or row id. A new object per request, so asking again reveals again. */
export interface SettingsRequest {
  id?: string;
}

/** One reveal per request, so a re-render keeps it and a new request asks Burrow again. */
const reveals = new WeakMap<SettingsRequest, SettingsReveal>();

function revealOf(request: SettingsRequest, row: string | undefined): SettingsReveal | undefined {
  if (!row) return undefined;
  const known = reveals.get(request);
  if (known?.row === row) return known;
  const reveal = { row };
  reveals.set(request, reveal);
  return reveal;
}

/** Burrow's window over the registered pages, once the settings are loaded. `request.id` may name a row: its page
 *  opens scrolled to it, washed in the accent once. */
export function SettingsWindow({ request, onOpen }: { request: SettingsRequest; onOpen: (id: string) => void }) {
  useSettingsPagesVersion();
  const loaded = useStore((s) => s.settings !== null);
  const pages = settingsPages();
  const target = resolveSettingsTarget(pages, request.id);
  useRecordedView(loaded && target ? `settings/${target.page.split("/")[0]}` : null);
  if (!loaded || !target) return null;
  return <BurrowSettingsWindow pages={pages} page={target.page} onPageChange={onOpen} reveal={revealOf(request, target.row)} />;
}
