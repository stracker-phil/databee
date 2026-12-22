import { plural, revealIn, useListKeys } from "@burrow/ui";
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { api, type HistoryEntry } from "../api";
import { relativeTime } from "../lib/format";
import { askConfirm } from "../lib/questions";
import { useApiResult } from "../lib/useApiResult";
import { fail, selectActiveSession, useStore } from "../state/store";

const NO_HISTORY: HistoryEntry[] = [];

export function HistoryPanel() {
  const session = useStore(selectActiveSession);
  const historyVersion = useStore((s) => s.historyVersion);
  const account = session?.account ?? null;
  const key = account ? JSON.stringify([account, historyVersion]) : null;
  const history = useApiResult(key, () => api.listHistory(account ?? ""), { keepData: true });
  const entries = history.state === "failed" ? NO_HISTORY : (history.data ?? NO_HISTORY);

  if (!account) return null;

  const clear = async () => {
    const confirmed = await askConfirm({ title: "Clear the query history?", text: `This removes ${plural(entries.length, "query", "queries")} you ran on this server and can't be undone.`, action: "Clear history" });
    if (!confirmed) return;
    try {
      await api.clearHistory(account);
      history.reload();
    } catch (e) {
      fail(e, "Could not clear history");
    }
  };

  return (
    <>
      <div className="sidebar-head">
        <span className="sidebar-caption">{plural(entries.length, "query", "queries")}</span>
        <button className="icon-btn" aria-label="Clear history" data-tooltip="Clear history" disabled={entries.length === 0} onClick={() => void clear()}>
          <Trash2 size="1rem" />
        </button>
      </div>
      {history.error ? (
        <div className="sidebar-empty" role="alert">
          Could not load the history: {history.error.message}
        </div>
      ) : entries.length === 0 ? (
        <div className="sidebar-empty">Queries you run on this server appear here.</div>
      ) : (
        <HistoryList entries={entries} />
      )}
    </>
  );
}

function HistoryList({ entries }: { entries: HistoryEntry[] }) {
  const list = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<HistoryEntry | null>(null);
  const open = (entry: HistoryEntry) => useStore.getState().openQueryTab(entry.sql);
  // Entries carry no id, and executedAt + sql can repeat; a reload brings new objects, which clears the choice.
  const chosenAt = chosen ? entries.indexOf(chosen) : -1;
  useListKeys({
    list,
    rows: entries.map((entry, index) => ({ entry, id: String(index) })),
    selected: String(chosenAt),
    idOf: (row) => row.id,
    textOf: (row) => row.entry.sql,
    select: (row) => setChosen(row.entry),
    onEnter: () => {
      if (chosen && chosenAt >= 0) open(chosen);
    },
    primary: false,
  });
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list.current && row) revealIn(list.current, row);
  }, [chosenAt]);

  return (
    <div ref={list} className="sidebar-body scroller" role="listbox" aria-label="Query history" tabIndex={0} data-stage="sidebar:history-list" data-stage-label="Query history">
      {entries.map((e, i) => (
        <div
          key={i}
          role="option"
          aria-selected={i === chosenAt}
          className="si history-item"
          data-failed={!!e.error || undefined}
          data-tooltip="Double-click or press Return to open in a new tab"
          onClick={() => setChosen(e)}
          onDoubleClick={() => open(e)}
        >
          <div className="sql">{e.sql}</div>
          <div className="when">
            <span>{relativeTime(e.executedAt)}</span>
            {e.database && <span>{e.database}</span>}
            <span>{e.error ? "failed" : `${e.elapsedMs} ms`}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
