import { createContext, useContext } from "react";
import { X } from "lucide-react";
import type { Address, Document } from "../../api";
import { KeyCaps, SegmentedControl } from "@burrow/ui";
import { useBinding } from "../../commands/useBinding";
import { paneMenu } from "../../commands";
import { formatAddress } from "../../lib/address";
import { objectTitle, type ObjectView } from "../../lib/document";
import { wholeTable } from "../../state/slices/nav";
import { useStore } from "../../state/store";
import { showContextMenu, type MenuAnchor } from "../ContextMenu";
import { TableIcon } from "../TableIcon";
import type { ColumnPlace } from "../value/open";
import { useOpenValue } from "../value/useOpenValue";
import { SummaryLine } from "../value/SummaryLine";
import { actionMenu } from "./actions";
import { PaneMaximize } from "./PaneMaximize";

interface Props {
  document: Document;
  owner: Address;
  view: { current: ObjectView; onChange: (view: ObjectView) => void };
  /** The column of an object tab the header is in: its table name opens the whole table in that tab, a drilled column closes. */
  place?: ColumnPlace;
}

/**
 * True in a pane shown beside others that is not the active one: ⌘1 / ⌘2 act on the active pane, so only that
 * one offers the toggle; the others name their view as text.
 */
export const QuietPaneContext = createContext(false);

const VIEW_LABELS: Record<ObjectView, string> = { document: "Document", rows: "Rows" };
const OBJECT_VIEWS: readonly ObjectView[] = ["document", "rows"];

const withKeys = (label: string, binding: string | null) => (
  <>
    {label}
    <span aria-hidden="true">
      <KeyCaps binding={binding} />
    </span>
  </>
);

function ViewToggle({ current, onChange }: Props["view"]) {
  const documentBinding = useBinding("object.viewDocument");
  const rowsBinding = useBinding("object.viewRows");
  return (
    <SegmentedControl
      label="View"
      options={OBJECT_VIEWS}
      value={current}
      onChange={onChange}
      labels={{ document: withKeys(VIEW_LABELS.document, documentBinding), rows: withKeys(VIEW_LABELS.rows, rowsBinding) }}
      attributes={{ "data-stage": "view-toggle", "data-stage-label": "Document / Rows" }}
      optionAttributes={{ document: { "data-stage": "view-toggle:document" }, rows: { "data-stage": "view-toggle:rows" } }}
    />
  );
}

export function ObjectHeader({ document, owner, view, place }: Props) {
  const { openValue } = useOpenValue(owner);
  const target = document.address.target;
  const table = target.kind === "row" ? target.table : "";
  const key = target.kind === "row" ? target.key : "";
  const quiet = useContext(QuietPaneContext);
  const openActions = (at: MenuAnchor) => showContextMenu(at, actionMenu(owner, document.actions));
  // The mousedown of the right click made this pane active, so the pane commands act on it.
  const openMenu = (at: MenuAnchor) => {
    const pane = place ? paneMenu() : [];
    showContextMenu(at, pane.length > 0 ? [...actionMenu(owner, document.actions), "separator", ...pane] : actionMenu(owner, document.actions));
  };
  return (
    <section className="object-head" aria-label="Object header" data-stage="object-header" data-stage-label={`${table} #${key}`} onContextMenu={openMenu}>
      <div className="object-title">
        {place ? (
          <button
            className="tn"
            aria-label={`Open table ${table}`}
            data-tooltip={`Open table ${table}`}
            data-stage="object-header:table"
            data-stage-label={`Open table ${table}`}
            onClick={() => useStore.getState().navigateTab(place.tabId, wholeTable(document.address))}
          >
            <TableIcon database={document.address.database} table={table} effect="go" />
            {table}
          </button>
        ) : (
          <span className="tn">
            <TableIcon database={document.address.database} table={table} />
            {table}
          </span>
        )}
        <span className="key">#{key}</span>
        <span className="spacer" />
        {quiet ? <span className="view-label">{VIEW_LABELS[view.current]}</span> : <ViewToggle {...view} />}
        {document.actions.length > 0 && (
          <button
            className="btn"
            data-tooltip="Actions for this row"
            data-stage="object-actions"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              openActions({ x: r.left, y: r.bottom });
            }}
          >
            Actions
          </button>
        )}
        {place && <PaneMaximize />}
        {place && place.index > 0 && (
          <button className="icon-btn" aria-label="Close column" data-tooltip="Close column" data-stage={`column-close:${place.index}`} onClick={() => useStore.getState().popToColumn(place.tabId, place.index - 1)}>
            <X size="1rem" />
          </button>
        )}
      </div>
      {document.header.values.length > 0 && (
        <div className="object-summary">
          <SummaryLine summary={document.header} onOpen={openValue} />
        </div>
      )}
      {document.alternatives.length > 0 && (
        <div className="object-alternatives">
          Also matched:{" "}
          {document.alternatives.map((alt) => (
            <button key={formatAddress(alt)} className="also-table" data-stage={`alternative:${formatAddress(alt)}`} data-stage-label={objectTitle(alt)} onClick={() => useStore.getState().openObject(alt)}>
              <TableIcon database={alt.database} table={"table" in alt.target ? alt.target.table : null} effect="go" />
              {objectTitle(alt)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
