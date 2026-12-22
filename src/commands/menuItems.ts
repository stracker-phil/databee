import { getPageCommand, itemCommands, recordCommand } from "@burrow/ui";
import type { MenuItem } from "../components/ContextMenu";

interface CommandItemOptions {
  /** Replaces the command's title. */
  label?: string;
  /** Does the command's job on what the menu was opened on; the command itself runs on the selection. */
  action?: () => unknown;
  disabled?: boolean;
  /** False when the command's key would act on something else than this item. */
  showKey?: boolean;
}

/** A context menu item for a command. Burrow's `itemCommands` runs it, so a failure reaches the page command error handler. */
export function commandItem(id: string, { label, action, disabled, showKey = true }: CommandItemOptions = {}): MenuItem {
  const command = getPageCommand(id);
  if (!command) throw new Error(`Unknown command "${id}"`);
  const run = action
    ? () => {
        recordCommand(id);
        return action();
      }
    : command.run;
  const row = itemCommands<null, string>({ [id]: { title: command.title, when: () => !!action || command.when?.() !== false, run } }).menuItem(id, null);
  return { label: label ?? row.text, command: showKey ? id : undefined, disabled: disabled ?? row.disabled, action: () => row.run?.() };
}
