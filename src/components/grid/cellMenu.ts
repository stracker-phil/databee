import type { Cell, Value as StoredValue } from "../../api";
import { commandItem } from "../../commands";
import { rowsToJson, rowsToTsv } from "../../lib/format";
import type { MenuEntry } from "../ContextMenu";

export interface CellMenuContext {
  row: number;
  col: number;
  rows: Cell[][];
  names: string[];
  value: StoredValue | undefined;
  copy: (text: string, what: string) => void;
  /** Copies the value; without it the command copies the focused one. */
  copyValue?: () => void;
  /** Present when the grid edits cells. */
  edit?: { start: () => void; setNull: () => void };
  rowActions?: MenuEntry[];
  /** Whose value commands the items run and show the keys of: a grid's (`value.*`) or the Document view's (`object.*`). */
  commands?: "value" | "object";
}

/**
 * The context menu of a value in a grid or the Document view. Bytes cells hold only a preview, so they can't be
 * edited or ruled; a sourced one can still be watched.
 */
export function cellMenu({ row, col, rows, names, value, copy, copyValue, edit, rowActions, commands = "value" }: CellMenuContext): MenuEntry[] {
  const bytes = rows[row][col].t === "bytes";
  const id = (name: string) => `${commands}.${name}`;
  const rules: MenuEntry[] = bytes
    ? []
    : [commandItem(id("addReference"), { label: "Add reference…" }), commandItem(id("setKind"), { label: "Kind…" }), commandItem(id("setStyle"), { label: "Style…" })];
  const all = `Copy all ${rows.length} rows as`;
  return [
    commandItem(id("copyRaw"), { action: copyValue }),
    ...(edit ? [commandItem(id("edit"), { action: edit.start, disabled: bytes }), setNullItem(edit.setNull, commands)] : []),
    ...(value?.source ? (["separator", commandItem(id("watch"), { label: "Watch on readout" }), ...rules, "separator"] as MenuEntry[]) : []),
    commandItem("row.copyTsv", { action: () => copy(rowsToTsv(names, [rows[row]]), "row") }),
    commandItem("row.copyJson", { action: () => copy(rowsToJson(names, [rows[row]]), "row as JSON") }),
    "separator",
    commandItem("grid.copyAllTsv", { label: `${all} TSV`, action: () => copy(rowsToTsv(names, rows), `${rows.length} rows`) }),
    commandItem("grid.copyAllJson", { label: `${all} JSON`, action: () => copy(rowsToJson(names, rows), `${rows.length} rows as JSON`) }),
    ...(rowActions?.length ? (["separator", ...rowActions] as MenuEntry[]) : []),
  ];
}

/** The Document view has no command for it. */
function setNullItem(setNull: () => void, commands: "value" | "object"): MenuEntry {
  const label = "Set to NULL";
  return commands === "value" ? commandItem("value.setNull", { label, action: setNull }) : { label, action: setNull };
}
