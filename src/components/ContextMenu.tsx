import { activePageScopes, bindingOf, getPageCommand, openMenu, runVia, type MenuEntry as BurrowEntry } from "@burrow/ui";

export interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  /** The tooltip, e.g. why the item is disabled. */
  title?: string;
  /** A secondary line under the label. */
  detail?: string;
  /** The command the item runs; its key shows on the right while the command's scope is active. */
  command?: string;
}

export type MenuEntry = MenuItem | "separator";

/** Where a menu opens: a point, or the pointer event that asked for it (its default menu is suppressed). */
export type MenuAnchor = { x: number; y: number } | { clientX: number; clientY: number; preventDefault: () => void };

/** Opens the app's context menu in Burrow's `MenuHost`, replacing an open one. */
export function showContextMenu(at: MenuAnchor, items: MenuEntry[]) {
  if ("clientX" in at) at.preventDefault();
  const point = "clientX" in at ? { x: at.clientX, y: at.clientY } : at;
  openMenu(items.map(toBurrow), point);
}

function toBurrow(item: MenuEntry): BurrowEntry {
  if (item === "separator") return item;
  return {
    text: item.label,
    run: () => runVia("context", item.action),
    enabled: !item.disabled,
    title: item.title,
    detail: item.detail,
    keys: item.command && !item.detail ? commandKey(item.command) : undefined,
  };
}

/** The binding of a command in an active scope, none otherwise; follows the user's rebinding. */
function commandKey(id: string): string | undefined {
  const scope = getPageCommand(id)?.scope;
  return scope && activePageScopes().includes(scope) ? bindingOf(id) || undefined : undefined;
}
