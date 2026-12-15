/** "Value counts" of a grid column: each stored value of the column with how often it occurs; a click filters by it.
 *  Burrow's `Popover` at the header's point, placed again when the counts arrive. */
import { Popover, usePresentValue } from "@burrow/ui";
import { api, type Cell, type ColumnEquals } from "../api";
import { formatCount } from "../lib/format";
import { useApiResult } from "../lib/useApiResult";
import { Value } from "./value/Value";

/** What Rust counts (`value_counts`), capped there too. */
const VALUE_COUNTS_LIMIT = 50;

export interface ValueCountsTarget {
  sessionId: string;
  database: string;
  table: string;
  column: string;
  /** The structured filter the counts stay inside (a table tab's `where`). */
  equals: ColumnEquals[];
  x: number;
  y: number;
}

interface Props {
  target: ValueCountsTarget;
  /** `null` filters on IS NULL. */
  onPick: (value: string | null) => void;
  /** Why a click cannot filter, shown on every row; picking is off while set. */
  pickRefusal?: string | null;
  onClose: () => void;
  /** Fading out after closing: inert, and no longer the top overlay. */
  leaving?: boolean;
}

/** The stored text a filter compares with; previews (binary, long text) cannot filter. */
function filterText(cell: Cell): { value: string | null } | null {
  if (cell.t === "null") return { value: null };
  if (cell.t === "bytes" || cell.t === "longText") return null;
  return { value: cell.v };
}

function useCounts({ sessionId, database, table, column, equals }: ValueCountsTarget) {
  const key = JSON.stringify([sessionId, database, table, column, equals]);
  const { data: counts, error } = useApiResult(key, () => api.valueCounts(sessionId, database, table, column, equals, VALUE_COUNTS_LIMIT));
  return { counts, error };
}

export function ValueCounts({ target, onPick, pickRefusal, onClose, leaving = false }: Props) {
  const { counts, error } = useCounts(target);
  const label = `Value counts of ${target.table}.${target.column}`;
  return (
    <Popover
      label={label}
      at={{ left: target.x, top: target.y }}
      onClose={onClose}
      leaving={leaving}
      className="value-counts"
      attributes={{ "data-stage": "grid:value-counts", "data-stage-label": label }}
    >
      <div className="value-counts-head mono">
        <span className="tn">{target.table}</span>.{target.column}
        {counts && counts.length >= VALUE_COUNTS_LIMIT && <span className="o3"> · top {VALUE_COUNTS_LIMIT}</span>}
      </div>
      {error && <div className="form-error">{error.message}</div>}
      {!counts && !error && <div className="muted text-small">Counting…</div>}
      {counts?.length === 0 && <div className="muted text-small">No rows.</div>}
      {counts && counts.length > 0 && (
        <ul className="value-counts-list scroller" role="listbox" aria-label="Values">
          {counts.map((c, i) => {
            const text = filterText(c.value.raw);
            const reason = pickRefusal ?? (text ? null : "Binary and long values cannot filter");
            const pick = () => {
              if (!text || reason) return;
              onClose();
              onPick(text.value);
            };
            return (
              <li
                key={i}
                role="option"
                aria-selected={false}
                aria-disabled={!!reason}
                tabIndex={reason ? -1 : 0}
                data-tooltip={reason ?? "Filter by this value"}
                data-stage={`grid:value-count:${i}`}
                data-stage-list="grid:value-counts"
                onClick={(e) => {
                  // A secret's reveal or a tree's toggle inside the value is not a pick.
                  if (!(e.target as Element).closest("button")) pick();
                }}
                onKeyDown={(e) => e.key === "Enter" && pick()}
              >
                <span className="grow-text mono">
                  <Value value={c.value} density="grid" />
                </span>
                <span className="count">{formatCount(c.count)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}

interface PopoverProps extends Omit<Props, "target" | "onPick" | "leaving"> {
  /** `null` closes it; it fades out. */
  target: ValueCountsTarget | null;
  onPick: (target: ValueCountsTarget, value: string | null) => void;
}

/** The value counts of `target`, fading out once it turns null. */
export function ValueCountsPopover({ target, onPick, ...props }: PopoverProps) {
  const { value: shown, leaving } = usePresentValue(target);
  if (!shown) return null;
  return <ValueCounts {...props} target={shown} leaving={leaving} onPick={(value) => onPick(shown, value)} />;
}
