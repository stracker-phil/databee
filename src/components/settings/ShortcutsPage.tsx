import { bindingOf, ShortcutsPage as BurrowShortcutsPage, type ShortcutEdit, type ShortcutGroup, type ShortcutItem } from "@burrow/ui";
import { api, type Keybindings } from "../../api";
import { commandOfAnchor, defaultBinding, groupedCommands, holderOf, shortcutGroupTitle, shortcutRowAnchor } from "../../commands/shortcuts";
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

/** A failed check rejects: Burrow's page then says so on the row and saves nothing. */
const refusal = async (item: ShortcutItem, binding: string) => (await api.checkShortcut(commandOfAnchor(item.id), binding)) ?? undefined;

/** The page names its rows by anchor; Rust stores keys by command id. */
function editOfCommand(edit: ShortcutEdit): ShortcutEdit {
  const command = commandOfAnchor(edit.command);
  if (edit.action === "clear") return { ...edit, command };
  return { ...edit, command, takenFrom: edit.takenFrom.map(commandOfAnchor) };
}

const restMenuKeys = (recording: boolean) => void api.pauseMenuKeys(recording).catch((e) => fail(e, "Could not rest the menu's shortcuts"));

/** Burrow's page over the page commands, grouped by scope; Rust refuses keys a native menu item holds. */
export function ShortcutsPage() {
  const bindings = useStore((s) => s.keybindings);
  const editKeybinding = useStore((s) => s.editKeybinding);
  return (
    <BurrowShortcutsPage
      groups={shortcutGroups(bindings)}
      holders={(item, binding) => {
        const holder = holderOf(bindings, commandOfAnchor(item.id), binding);
        return holder ? [{ id: shortcutRowAnchor(holder.id), title: holder.title }] : [];
      }}
      refuse={refusal}
      onChange={(edit) => void editKeybinding(editOfCommand(edit))}
      onRecordingChange={restMenuKeys}
    />
  );
}
