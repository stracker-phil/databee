import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Columns3, Filter, Hash, Loader2, Plus, RefreshCw, TextSearch, X } from "lucide-react";
import { api, type AppliedFilter, type BrowsePage, type FilterMode, type TableStructure } from "../api";
import { SegmentedControl } from "@burrow/ui";
import { useBinding } from "../commands/useBinding";
import { commandItem, EVENTS } from "../commands";
import { DEFAULT_ROW_LIMIT, singleKey } from "../lib/cells";
import { pendingRowMarks } from "../lib/pendingMarks";
import { useApiResult } from "../lib/useApiResult";
import { valueAt } from "../lib/values";
import { blockedWhileLost, selectStructure, useStore, type TableTab as TableTabState } from "../state/store";
import type { MenuEntry } from "./ContextMenu";
import { ErrorPanel } from "./ErrorPanel";
import { InsetField } from "./Field";
import { ResultsGrid } from "./ResultsGrid";
import { StructureView } from "./structure/StructureView";
import { TableChangesBar, TableCheckHint, useTableCheck } from "./TableCheck";
import { ValueCountsPopover, type ValueCountsTarget } from "./ValueCounts";
import { ClearButton } from "./ClearButton";
import { Loading } from "./Loading";

const TABLE_VIEWS = ["data", "structure"] as const;

/** Paging and sort; the filters live on the tab, which back and forward change. */
interface Browse {
  offset: number;
  orderBy: string | null;
  descending: boolean;
}

/** The table's structure from the store cache: one request per table and `dataVersion`, shared by all tabs. */
function useTableStructure(sessionId: string, database: string, table: string) {
  const entry = useStore((s) => selectStructure(s, sessionId, database, table));
  const dataVersion = useStore((s) => s.dataVersion);
  // `dataVersion` is only a refetch trigger: the effect reads nothing from it.
  useEffect(() => {
    void useStore.getState().loadStructure(sessionId, database, table);
  }, [sessionId, database, table, dataVersion]);
  return { structure: entry?.structure ?? null, error: entry?.error ?? null };
}

function singleColumnPrimaryKey(structure: TableStructure | null): string | null {
  const pk = structure?.primaryKey ?? [];
  return pk.length === 1 ? pk[0] : null;
}

/** Pages through the table once `ready`; a reply for an older page, sort or filter is dropped. */
function useBrowse(tab: TableTabState, primaryKey: string | null, ready: boolean) {
  const pageSize = useStore((s) => s.settings?.rowLimit ?? DEFAULT_ROW_LIMIT);
  const dataVersion = useStore((s) => s.dataVersion);
  const [browse, setBrowse] = useState<Browse>({ offset: 0, orderBy: null, descending: false });
  // Other rows (a new filter, back, forward) start at their first page and keep the sort. Reset during
  // render, so no request goes out for the new rows at the old offset.
  const shownRows = JSON.stringify([tab.filter, tab.filterMode, tab.where]);
  const [browsedRows, setBrowsedRows] = useState(shownRows);
  if (browsedRows !== shownRows) {
    setBrowsedRows(shownRows);
    setBrowse((b) => (b.offset === 0 ? b : { ...b, offset: 0 }));
  }
  const request = {
    database: tab.database,
    table: tab.table,
    offset: browse.offset,
    limit: pageSize,
    orderBy: browse.orderBy,
    descending: browse.descending,
    filter: tab.filter || null,
    filterMode: tab.filterMode ?? "smart",
    primaryKey,
    where: tab.where,
  };
  const key = ready ? JSON.stringify([tab.sessionId, request, dataVersion]) : null;
  const result = useApiResult(key, () => api.browseTable(tab.sessionId, request), { keepData: true });
  // Paging, sorting and reloading read the server; while the connection is lost the loaded page stays.
  const unlessLost = (run: () => void) => {
    if (!blockedWhileLost(useStore.getState, tab.sessionId, "load rows")) run();
  };
  const changeBrowse: typeof setBrowse = (next) => unlessLost(() => setBrowse(next));
  const reload = () => unlessLost(result.reload);
  return { browse, setBrowse: changeBrowse, page: result.data, error: result.error, loading: key !== null && result.state === "loading", reload, pageSize };
}

function placeholder(mode: FilterMode, primaryKey: string | null): string {
  if (mode === "sql") return "WHERE …   e.g. post_type = 'page'";
  return primaryKey ? "Text or IDs: 3229, 3220-3229" : "Text in any column";
}

interface FilterBarProps {
  tabId: string;
  initial: string;
  mode: FilterMode;
  primaryKey: string | null;
  onApply: (filter: string) => void;
  onToggleMode: () => void;
}

function FilterBar({ tabId, initial, mode, primaryKey, onApply, onToggleMode }: FilterBarProps) {
  const [value, setValue] = useState(initial);
  // Back and forward replace the applied filter; the field follows without losing focus.
  useEffect(() => setValue(initial), [initial]);
  const inputRef = useRef<HTMLInputElement>(null);
  const isActive = useStore((s) => s.activeTabId === tabId);
  const filterBinding = useBinding("table.focusFilter");

  useEffect(() => {
    if (!isActive) return;
    const focus = () => (inputRef.current?.focus(), inputRef.current?.select());
    window.addEventListener(EVENTS.focusWhere, focus);
    return () => window.removeEventListener(EVENTS.focusWhere, focus);
  }, [isActive]);

  return (
    <form
      className="filter"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(value.trim());
      }}
    >
      <InsetField icon={<Filter size="0.846rem" />} binding={filterBinding}>
        <input
          ref={inputRef}
          className="mono"
          aria-label="WHERE filter"
          data-stage="table:filter"
          placeholder={placeholder(mode, primaryKey)}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button
          type="button"
          className="filter-mode"
          data-stage="table:filter-mode"
          aria-label={mode === "sql" ? "SQL filter, switch to smart filter" : "Smart filter, switch to SQL"}
          data-tooltip={mode === "sql" ? "SQL WHERE condition. Switch to smart filter" : "Smart filter: text in any column, numbers as IDs, '5' as text. Switch to SQL WHERE"}
          data-command="table.filterMode"
          onClick={onToggleMode}
        >
          <span>{mode === "sql" ? "SQL" : "Smart"}</span>
          <span className="filter-mode-sizer" data-label="SQL" aria-hidden />
          <span className="filter-mode-sizer" data-label="Smart" aria-hidden />
        </button>
      </InsetField>
    </form>
  );
}

/** The structured column filter as Rust ran it; read-only, it can only be cleared. */
function ColumnsFilterChip({ filter, onClear }: { filter: AppliedFilter; onClear: () => void }) {
  return (
    <span className="filter-chip" data-tooltip={filter.sql}>
      <Columns3 size="0.846rem" /> <code>{filter.label}</code>
      <button className="icon-btn" aria-label="Clear column filter" onClick={onClear}>
        <X size="0.846rem" />
      </button>
    </span>
  );
}

interface PagerProps {
  offset: number;
  rows: number;
  /** The page size Rust served after its clamp, so offsets stay aligned with real pages. */
  limit: number;
  hasMore: boolean;
  onOffset: (offset: number) => void;
}

function Pager({ offset, rows, limit, hasMore, onOffset }: PagerProps) {
  return (
    <>
      <span className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>
        {rows === 0 ? "No rows" : `${offset + 1}–${offset + rows}`}
      </span>
      <button className="icon-btn" aria-label="Previous page" data-stage="table:previous-page" disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - limit))}>
        <ChevronLeft size="1.077rem" />
      </button>
      <button className="icon-btn" aria-label="Next page" data-stage="table:next-page" disabled={!hasMore} onClick={() => onOffset(offset + limit)}>
        <ChevronRight size="1.077rem" />
      </button>
    </>
  );
}

/** Row menu entries and cell edits, which address the row by the single-column key Rust sent with the page. */
function useRowEditing(tab: TableTabState, page: BrowsePage | null, primaryKey: string | null) {
  const queueChange = useStore((s) => s.queueChange);
  const pinTab = useStore((s) => s.pinTab);
  const rowOf = (row: number) => (primaryKey && page ? singleKey(page.keys[row]) : null);

  const rowActions = (row: number): MenuEntry[] =>
    rowOf(row) ? [commandItem("row.openObject", "Open as object"), commandItem("row.duplicate"), commandItem("row.delete")] : [];

  const editCell = (row: number, col: number, value: string | null) => {
    const key = rowOf(row);
    if (!key || !page) return;
    pinTab(tab.id);
    void queueChange({ type: "setCell", database: tab.database, table: tab.table, ...key, column: page.result.columns[col].name, value });
  };

  return { rowActions, onEditCell: primaryKey ? editCell : undefined };
}

/** Column widths saved per connection identity and table; without an identity nothing is saved. */
function useColumnWidths(identity: string | null, tab: TableTabState) {
  const table = `${tab.database}.${tab.table}`;
  const savedWidths = useStore((s) => (identity ? s.uiState[identity]?.tables[table]?.widths : undefined));
  const setTableWidths = useStore((s) => s.setTableWidths);
  const saveWidths = (widths: Record<string, number>) => {
    if (identity) setTableWidths(identity, table, widths);
  };
  return [savedWidths, saveWidths] as const;
}

/** The rows, and the value column opened from them, which reads its value again by its row key. */
function reloadWithValue(tabId: string, reload: () => void) {
  reload();
  void useStore.getState().reloadValueColumn(tabId, null);
}

function DataView({ tab }: { tab: TableTabState }) {
  const { structure, error: structureError } = useTableStructure(tab.sessionId, tab.database, tab.table);
  const primaryKey = singleColumnPrimaryKey(structure);
  // Browsing waits for the structure so an ID filter is resolved against the primary key from the first request.
  const { browse, setBrowse, page, error, loading, reload, pageSize } = useBrowse(tab, primaryKey, structure !== null || structureError !== null);
  const setTableFilter = useStore((s) => s.setTableFilter);
  const toggleFilterMode = useStore((s) => s.toggleFilterMode);
  const showRows = useStore((s) => s.showRows);
  const { rowActions, onEditCell } = useRowEditing(tab, page, primaryKey);
  const [showFilterSql, setShowFilterSql] = useState(false);
  const identity = useStore((s) => s.sessions.find((x) => x.id === tab.sessionId)?.identity ?? null);
  const [savedWidths, saveWidths] = useColumnWidths(identity, tab);
  const [counts, setCounts] = useState<ValueCountsTarget | null>(null);
  const filterRows = useStore((s) => s.filterRows);
  const [editing, setEditing] = useState(false);
  const live = useTableCheck(tab, page, { hasPrimaryKey: (structure?.primaryKey.length ?? 0) > 0, editing, loading });
  const pending = useStore((s) => s.pending);
  const pendingMarks = useMemo(
    () => page && pendingRowMarks(pending, { sessionId: tab.sessionId, database: tab.database, table: tab.table, keys: page.keys, columns: page.result.columns }),
    [pending, page, tab.sessionId, tab.database, tab.table],
  );

  const columnMenu = (col: number, at: { x: number; y: number }): MenuEntry[] => {
    const column = page?.result.columns[col]?.name;
    if (!column) return [];
    const target = { sessionId: tab.sessionId, database: tab.database, table: tab.table, column, equals: tab.where, ...at };
    return [{ label: "Value counts", action: () => setCounts(target) }];
  };

  const sortBy = (column: string) =>
    setBrowse((b) => ({
      ...b,
      offset: 0,
      orderBy: b.orderBy === column && b.descending ? null : column,
      descending: b.orderBy === column && !b.descending,
    }));

  return (
    <>
      <div className="table-head">
        <FilterBar
          tabId={tab.id}
          initial={tab.filter ?? ""}
          mode={tab.filterMode ?? "smart"}
          primaryKey={primaryKey}
          onApply={(filter) => setTableFilter(tab.id, filter)}
          onToggleMode={() => toggleFilterMode(tab.id)}
        />
        {page?.columnsFilter && tab.where.length > 0 && (
          <ColumnsFilterChip filter={page.columnsFilter} onClear={() => showRows(tab.id, { database: tab.database, table: tab.table, where: [] })} />
        )}
        {(page?.filter?.kind === "ids" || page?.filter?.kind === "text") && (
          <button
            className="filter-chip"
            data-tooltip={`${page.filter.kind === "ids" ? "Interpreted as a primary-key lookup" : "Searched in every column"}; click to see the SQL`}
            onClick={() => setShowFilterSql((v) => !v)}
          >
            {page.filter.kind === "ids" ? <Hash size="0.846rem" /> : <TextSearch size="0.846rem" />}{" "}
            {showFilterSql ? <code>{page.filter.sql}</code> : page.filter.label}
          </button>
        )}
        <button
          className="icon-btn"
          aria-label="Insert row"
          data-stage="table:insert"
          data-tooltip={primaryKey ? "Insert row" : "Editing needs a single-column primary key"}
          disabled={!structure}
          onClick={() => structure && useStore.getState().openDialog({ type: "insertRow", database: tab.database, table: tab.table, columns: structure.columns })}
        >
          <Plus size="1rem" />
        </button>
        <button data-stage="table:reload" className="icon-btn" aria-label="Reload" data-tooltip="Reload" onClick={() => reloadWithValue(tab.id, reload)}>
          {loading ? <Loader2 size="1rem" className="spin" /> : <RefreshCw size="1rem" />}
        </button>
        <TableCheckHint status={live.status} />
        {structureError && (
          <span className="hint" role="alert" data-tooltip={structureError.message}>
            <AlertTriangle size="0.846rem" style={{ verticalAlign: -1 }} /> Editing unavailable: the table structure did not load ({structureError.message})
          </span>
        )}
        <div className="spacer" />
        <Pager
          offset={browse.offset}
          rows={page?.result.rows.length ?? 0}
          limit={page?.limit ?? pageSize}
          hasMore={!!page?.hasMore}
          onOffset={(offset) => setBrowse((b) => ({ ...b, offset }))}
        />
      </div>
      {!error && <TableChangesBar rows={live.rows} onRefresh={() => reloadWithValue(tab.id, reload)} />}
      {error ? (
        <ErrorPanel message={error.message} code={error.code} />
      ) : page ? (
        <ResultsGrid
          columns={page.result.columns}
          rows={page.result.rows}
          source={{ sessionId: tab.sessionId, resultId: page.result.id }}
          valueAt={(row, col) => valueAt(page, row, col)}
          sort={{ column: browse.orderBy, descending: browse.descending }}
          onSort={sortBy}
          columnWidths={savedWidths}
          onColumnWidthsChange={saveWidths}
          rowActions={rowActions}
          onEditCell={onEditCell}
          columnMenu={columnMenu}
          changes={live.rows}
          pending={pendingMarks ?? undefined}
          onEditingChange={setEditing}
          empty={<NoMatchingRows tab={tab} />}
        />
      ) : (
        <Loading lines={6} />
      )}
      <ValueCountsPopover target={counts} onPick={(target, value) => filterRows(tab.id, { column: target.column, value })} onClose={() => setCounts(null)} />
    </>
  );
}

/** A filtered table tab without rows: one button per narrowing that hides them. */
function NoMatchingRows({ tab }: { tab: TableTabState }) {
  const setTableFilter = useStore((s) => s.setTableFilter);
  const showRows = useStore((s) => s.showRows);
  if (!tab.filter && tab.where.length === 0) return null;
  return (
    <>
      No matching rows
      {tab.filter && <ClearButton label="Clear filter" onClear={() => setTableFilter(tab.id, "")} />}
      {tab.where.length > 0 && <ClearButton label="Clear column filter" onClear={() => showRows(tab.id, { database: tab.database, table: tab.table, where: [] })} />}
    </>
  );
}

export function TableTab({ tab }: { tab: TableTabState }) {
  const updateTableTab = useStore((s) => s.updateTableTab);
  return (
    <>
      <div className="table-head" style={{ borderBottom: "none", paddingBottom: 0 }}>
        <strong>{tab.table}</strong>
        <span className="muted">{tab.database}</span>
        <div className="spacer" />
        <SegmentedControl
          label="View"
          options={TABLE_VIEWS}
          value={tab.view}
          onChange={(view) => updateTableTab(tab.id, { view })}
          attributes={{ "data-stage": "table:view", "data-stage-label": "Data / Structure" }}
          optionAttributes={{ data: { "data-stage": "table:data" }, structure: { "data-stage": "table:structure" } }}
        />
      </div>
      {tab.view === "data" ? <DataView key={`${tab.database}.${tab.table}`} tab={tab} /> : <StructureView key={`${tab.database}.${tab.table}`} tab={tab} />}
    </>
  );
}
