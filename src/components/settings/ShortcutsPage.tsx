import { bindingOf, ShortcutsPage as BurrowShortcutsPage, type ShortcutGroup, type ShortcutItem } from "@burrow/ui";
import { api, type Keybindings } from "../../api";
import { commandOfAnchor, defaultBinding, groupedCommands, holderOf, shortcutGroupTitle, shortcutRowAnchor, withBinding } from "../../commands/shortcuts";
import { fail, useStore } from "../../state/store";

function shortcutGroups(bindings: Keybindings): ShortcutGroup[] {
  return groupedCommands().map(({ scope, commands }) => ({
    id: scope,
    title: shortcutGroupTitle(scope),
    rows: commands.map((command): ShortcutItem => ({
      id: shortcutRowAnchor(command.id),
      title: command.title,
      binding: bindingOf(command.id, bindings),
      defaultBinding: defaultBinding(command.id),
    })),
  }));
}

async function refusal(item: ShortcutItem, binding: string) {
  try {
    return (await api.checkShortcut(commandOfAnchor(item.id), binding)) ?? undefined;
  } catch (e) {
    fail(e, "Could not check the shortcut");
    return undefined;
  }
}

const restMenuKeys = (recording: boolean) => void api.pauseMenuKeys(recording).catch((e) => fail(e, "Could not rest the menu's shortcuts"));

/** Burrow's page over the page commands, grouped by scope; Rust refuses keys a native menu item holds. */
export function ShortcutsPage() {
  const bindings = useStore((s) => s.keybindings);
  const save = useStore((s) => s.saveKeybindings);
  const change = (item: ShortcutItem, binding: string | null, takenFrom: string[]) => {
    const freed = takenFrom.reduce((next, holder) => withBinding(next, commandOfAnchor(holder), null), bindings);
    void save(withBinding(freed, commandOfAnchor(item.id), binding));
  };
  return (
    <BurrowShortcutsPage
      groups={shortcutGroups(bindings)}
      holders={(item, binding) => {
        const holder = holderOf(bindings, commandOfAnchor(item.id), binding);
        return holder ? [{ id: shortcutRowAnchor(holder.id), title: holder.title }] : [];
      }}
      refuse={refusal}
      onChange={change}
      onRecordingChange={restMenuKeys}
    />
  );
}
