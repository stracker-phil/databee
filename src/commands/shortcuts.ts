/** Shortcut editing rules for Settings → Shortcuts: groups by where a key works, one key per command. */
import type { Keybindings } from "../api";
import { bindingHolders, bindingOf, getPageScope, listPageCommands, type PageCommand, type SettingsRow } from "@burrow/ui";

/** Where each scope's keys work, in the order the groups show. Module scopes follow under their own label. */
const SCOPE_GROUPS: [scope: string, title: string][] = [
  ["global", "Everywhere"],
  ["db", "With a database open"],
  ["table", "In a table tab"],
  ["editor", "In the SQL editor"],
  ["object", "In an object tab"],
];

export const shortcutGroupTitle = (scope: string) => SCOPE_GROUPS.find(([id]) => id === scope)?.[1] ?? getPageScope(scope)?.label ?? scope;
const ROW_PREFIX = "shortcut:";
/** A command's row on the Shortcuts page: its anchor and the id Burrow's page reports it by. */
export const shortcutRowAnchor = (id: string) => `${ROW_PREFIX}${id}`;
export const commandOfAnchor = (anchor: string) => (anchor.startsWith(ROW_PREFIX) ? anchor.slice(ROW_PREFIX.length) : anchor);

/** The commands with a key of their own (a fallback takes another's), grouped by scope in `SCOPE_GROUPS` order. */
export function groupedCommands(): { scope: string; commands: PageCommand[] }[] {
  const order = (scope: string) => {
    const index = SCOPE_GROUPS.findIndex(([id]) => id === scope);
    return index === -1 ? SCOPE_GROUPS.length : index;
  };
  const groups = new Map<string, PageCommand[]>();
  for (const command of listPageCommands()) {
    if (command.fallbackFor || command.scope === undefined) continue;
    groups.set(command.scope, [...(groups.get(command.scope) ?? []), command]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([scope, commands]) => ({ scope, commands }));
}

/** The Settings search's rows for the Shortcuts page: each command, also found by its group's title (Burrow's
 *  page gives its groups no anchor, gap U19). */
export function shortcutRows(): SettingsRow[] {
  return groupedCommands().flatMap(({ scope, commands }) =>
    commands.map((c) => ({ id: shortcutRowAnchor(c.id), title: c.title, keywords: [c.id, shortcutGroupTitle(scope)] })),
  );
}

export const defaultBinding = (id: string) => bindingOf(id, {});

/** The command that loses `binding` when `id` takes it, if any (same key in an overlapping scope). */
export function holderOf(bindings: Keybindings, id: string, binding: string): PageCommand | undefined {
  return bindingHolders(id, binding, bindings)[0];
}

/** `bindings` with `id` set to `binding`; the default binding drops the override, so nothing is left to reset. */
export function withBinding(bindings: Keybindings, id: string, binding: string | null): Keybindings {
  const { [id]: _old, ...rest } = bindings;
  return binding === defaultBinding(id) ? rest : { ...rest, [id]: binding };
}
