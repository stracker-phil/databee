/** Settings pages by id, built into Burrow's `SettingsPage[]` in nav order. Core and modules register their own; the
 *  Settings window and the Stage hook read them here. */
import type { SettingsPage } from "@burrow/ui";
import { useSyncExternalStore } from "react";

/** A page as registered: Burrow's shape, with its place inside its group. A page whose rows follow other state
 *  (registered commands) defines `rows` as a getter. */
export interface RegisteredSettingsPage extends SettingsPage {
  group: string;
  /** Position inside its group; pages without one follow, by title. */
  order?: number;
}

export const SETTINGS_ICON_SIZE = "1.077rem";

/** Nav order of the known groups; any other group follows them, by name. */
const GROUP_ORDER = ["Interface", "Database", "System"];

const pages = new Map<string, RegisteredSettingsPage>();
const listeners = new Set<() => void>();
let version = 0;

/** Adds a page, or replaces the one with the same id. */
export function registerSettingsPage(page: RegisteredSettingsPage): void {
  pages.set(page.id, page);
  version += 1;
  listeners.forEach((notify) => notify());
}

function groupRank(group: string): number {
  const index = GROUP_ORDER.indexOf(group);
  return index === -1 ? GROUP_ORDER.length : index;
}

function compare(a: RegisteredSettingsPage, b: RegisteredSettingsPage): number {
  const byGroup = groupRank(a.group) - groupRank(b.group) || a.group.localeCompare(b.group);
  if (byGroup !== 0) return byGroup;
  const rank = (p: RegisteredSettingsPage) => p.order ?? Number.MAX_SAFE_INTEGER;
  return rank(a) - rank(b) || a.title.localeCompare(b.title);
}

/** Every page in nav order: by group, then `order`, then title. */
export function settingsPages(): RegisteredSettingsPage[] {
  return [...pages.values()].sort(compare);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Re-renders the caller when a page is registered, so a module may register after the window opened. */
export function useSettingsPagesVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}
