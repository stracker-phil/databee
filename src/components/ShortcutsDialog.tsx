/** `?`: the bound commands of the scopes that were active, most specific scope first, from the registry. */
import { bindingOf, chordLabel, getPageScope, listPageCommands, usePageCommands } from "@burrow/ui";
import { useStore } from "../state/store";
import { KeyCap } from "./Field";
import { Modal } from "./Modal";

interface Group {
  scope: string;
  label: string;
  rows: { id: string; title: string; keys: string }[];
}

function depth(scope: string): number {
  const parent = getPageScope(scope)?.parent;
  return parent === undefined ? 0 : depth(parent) + 1;
}

function shortcutGroups(scopes: string[]): Group[] {
  const ordered = [...scopes].sort((a, b) => depth(b) - depth(a));
  return ordered
    .map((scope) => ({
      scope,
      label: getPageScope(scope)?.label ?? scope,
      rows: listPageCommands()
        .filter((c) => c.scope === scope)
        .map((c) => ({ id: c.id, title: c.title, keys: chordLabel(bindingOf(c.id)) }))
        .filter((row) => row.keys),
    }))
    .filter((group) => group.rows.length > 0);
}

export function ShortcutsDialog({ scopes }: { scopes: string[] }) {
  const close = useStore((s) => s.closeDialog);
  usePageCommands();
  return (
    <Modal onClose={close} className="shortcuts" labelledBy="shortcuts-title">
      <h2 id="shortcuts-title">Keyboard shortcuts</h2>
      {shortcutGroups(scopes).map((group) => (
        <section key={group.scope} aria-label={group.label}>
          <h3>{group.label}</h3>
          <dl>
            {group.rows.map((row) => (
              <div key={row.id} className="shortcut-row">
                <dt>{row.title}</dt>
                <dd>
                  <KeyCap keys={row.keys} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <div className="actions">
        <button data-stage="shortcuts:close" className="btn" onClick={close}>Close</button>
      </div>
    </Modal>
  );
}
