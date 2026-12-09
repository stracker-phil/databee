import { bindingOf, usePageCommands } from "@burrow/ui";

/** A command's binding in stored form (`Mod+Shift+K`) for `KeyCaps`; follows the user's keys. */
export function useBinding(id: string): string | null {
  usePageCommands();
  return bindingOf(id);
}
