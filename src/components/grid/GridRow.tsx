import { memo, type MouseEvent } from "react";
import type { Cell, Value as StoredValue } from "../../api";
import { FLASH_MS } from "../../lib/diff";
import type { RowMark } from "../../lib/pendingMarks";
import type { RowChange } from "../../lib/tableCheck";
import type { CellPos } from "../gridHooks";
import { Value, type OpenValue } from "../value/Value";

/** The changed cell last hovered; its overlay shows while ⌥ peeks it. */
export type Peek = CellPos & { cell: Element };

/** The stored value of a cell the database changed, once the check read it. */
export function storedCell(change: RowChange | undefined, col: number): Cell | undefined {
  return change?.kind === "changed" && change.columns.includes(col) ? change.cells?.[col] : undefined;
}

/** The table every sourced value of a row is stored in, when they share one, for the linked table highlight. */
function rowTable(values: StoredValue[]): string | undefined {
  const tables = new Set(values.flatMap((value) => (value.source ? [value.source.table] : [])));
  return tables.size === 1 ? [...tables][0] : undefined;
}

interface CellEditor {
  text: string;
  setText: (text: string) => void;
  cancel: () => void;
  commit: () => void;
}

export interface CellHandlers {
  select: (row: number, col: number) => void;
  openOrEdit: (at: CellPos, preview: boolean) => void;
  openMenu: (e: MouseEvent, row: number, col: number) => void;
  setPeek: (peek: Peek | null) => void;
}

interface RowProps {
  index: number;
  cells: Cell[];
  values: StoredValue[];
  change: RowChange | undefined;
  pending: RowMark | undefined;
  top: number;
  height: number;
  width: number;
  /** The selected column when the selection is in this row. */
  selectedCol: number | null;
  /** The inline editor when it is open in this row. */
  editor: (CellEditor & { col: number }) | null;
  handlers: CellHandlers;
  openValue: OpenValue;
}

export const GridRow = memo(function GridRow({ index, cells, values, change, pending, top, height, width, selectedCol, editor, handlers, openValue }: RowProps) {
  return (
    <div
      className="grid-row"
      role="row"
      data-row-change={change?.kind}
      data-pending-delete={pending?.deleted || undefined}
      data-pending-duplicate={pending?.duplicated || undefined}
      data-tooltip={pending?.title}
      data-row-table={rowTable(values)}
      style={{ top, height, width }}
    >
      {cells.map((cell, ci) => (
        <GridCell
          key={ci}
          row={index}
          col={ci}
          cell={cell}
          value={values[ci]}
          change={change}
          pendingEdit={!!pending?.columns.has(ci)}
          selected={selectedCol === ci}
          editor={editor?.col === ci ? editor : null}
          handlers={handlers}
          openValue={openValue}
        />
      ))}
    </div>
  );
});

interface CellProps {
  row: number;
  col: number;
  cell: Cell;
  value: StoredValue;
  change: RowChange | undefined;
  pendingEdit: boolean;
  selected: boolean;
  editor: CellEditor | null;
  handlers: CellHandlers;
  openValue: OpenValue;
}

function GridCell({ row, col, cell, value, change, pendingEdit, selected, editor, handlers, openValue }: CellProps) {
  const stored = storedCell(change, col);
  const flashing = stored !== undefined && change !== undefined && Date.now() - change.at < FLASH_MS;
  return (
    <div
      role="gridcell"
      // Numbers align right; everything else about a kind is drawn by `Value` (docs/ux.md, Value grammar).
      className={cell.t === "number" ? "grid-cell grid-cell--num" : "grid-cell"}
      aria-selected={selected}
      data-editing={editor !== null || undefined}
      data-pending-edit={pendingEdit || undefined}
      data-db-change={stored ? "" : undefined}
      data-db-flash={flashing || undefined}
      style={{ width: `var(--col-${col})` }}
      onMouseEnter={stored ? (e) => handlers.setPeek({ row, col, cell: e.currentTarget }) : undefined}
      onMouseDown={() => handlers.select(row, col)}
      onDoubleClick={() => handlers.openOrEdit({ row, col }, false)}
      onContextMenu={(e) => handlers.openMenu(e, row, col)}
    >
      {editor ? (
        <input
          className="cell-input"
          autoFocus
          aria-label="Edit cell"
          value={editor.text}
          onChange={(e) => editor.setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") editor.cancel();
            if (e.key === "Enter") editor.commit();
          }}
          onBlur={editor.cancel}
        />
      ) : (
        <Value value={value} onOpen={openValue} density="grid" />
      )}
    </div>
  );
}
