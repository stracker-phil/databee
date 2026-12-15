import { copyWithToast } from "@burrow/ui";
/**
 * Value commands (`y`, `Y`, `e`, `f`, `r`, "Kind…", "Style…", "Watch on readout") on the focused value: the selected grid cell of the active tab, or the
 * focused value of an object's document (docs/ux.md, Keys). The table and object scopes each have a set.
 */
import { api, type Provenance, type Value } from "../api";
import { fullCellText } from "../lib/cells";
import { cellText } from "../lib/format";
import { kindFormFor, referenceFormFor, styleFormFor } from "../lib/ruleForms";
import { fail, selectActiveTab, selectFocusedValue, useStore, type Tab } from "../state/store";
import { tabDatabase } from "../state/tabKinds";
import type { Handler } from "./catalog";

/** Window event: the view holding the focused value (a grid, a document) opens its inline editor there. */
export const EDIT_VALUE_EVENT = "databee:edit-value";

interface Focused {
  value: Value;
  tab: Tab;
  database: string | null;
  /** The full stored text (a grid's `longText` cell fetched first); null for NULL. */
  raw(): Promise<string | null>;
}

function focused(): Focused | null {
  const s = useStore.getState();
  const tab = selectActiveTab(s);
  const value = selectFocusedValue(s);
  if (!tab || !value) return null;
  const selected = s.selectedCell?.tabId === tab.id ? s.selectedCell : null;
  const column = tab.kind === "object" ? tab.columns[tab.active] : null;
  const raw = async () => {
    if (value.raw.t === "null") return null;
    if (selected) return fullCellText(selected.cell, selected.source, selected.row, selected.col);
    return column?.kind === "value" ? column.text : cellText(value.raw);
  };
  return { value, tab, database: tabDatabase(s, tab), raw };
}

/** A sourced value; a binary cell holds only a preview, which must not become a condition or an edit. */
function sourced(): (Focused & { source: Provenance; database: string }) | null {
  const found = focused();
  const source = found?.value.source;
  if (!found || !source || !found.database || found.value.raw.t === "bytes") return null;
  return { ...found, source, database: found.database };
}

async function attempt(context: string, action: () => Promise<void>) {
  try {
    await action();
  } catch (e) {
    fail(e, context);
  }
}

async function copyRaw() {
  const found = focused();
  if (!found) return;
  await attempt("Could not load the value", async () => {
    await copyWithToast((await found.raw()) ?? "", "Copied value");
  });
}

async function copyCondition() {
  const found = sourced();
  if (!found) return;
  await attempt("Could not build the condition", async () => {
    const sql = await api.valueCondition(found.tab.sessionId, found.database, found.source, await found.raw());
    await copyWithToast(sql, "Copied condition");
  });
}

/** A table tab narrows its own rows; elsewhere the value's table opens filtered by it. */
async function filterByValue() {
  const found = sourced();
  if (!found) return;
  const { tab, source, database } = found;
  await attempt("Could not load the value", async () => {
    const match = { column: source.column, value: await found.raw() };
    const s = useStore.getState();
    if (tab.kind === "table" && tab.table === source.table) return s.filterRows(tab.id, match);
    s.openTableTab(database, source.table, "data", undefined, { preview: true, where: [match] });
  });
}

/** Table grids edit by their primary key, documents by the provenance row's single-column key. */
function editable(): boolean {
  const found = sourced();
  if (!found) return false;
  if (found.tab.kind === "table") return true;
  return found.tab.kind === "object" && found.tab.columns[found.tab.active]?.kind === "object" && found.source.row.length === 1;
}

const editValue = () => void window.dispatchEvent(new Event(EDIT_VALUE_EVENT));

type RuleFormKind = "reference" | "kind" | "style";

/** Opens the Project page with a rule form prefilled from the focused value's provenance (and, for a style, its text). */
async function openRuleForm(kind: RuleFormKind) {
  const found = sourced();
  if (!found) return;
  const { tab, source, database } = found;
  await attempt("Could not prepare the rule", async () => {
    const draft = await api.ruleDraft(tab.sessionId, database, source);
    const form = kind === "reference" ? referenceFormFor(source, draft) : kind === "kind" ? kindFormFor(source, draft) : styleFormFor(source, draft, (await found.raw()) ?? "");
    useStore.getState().openProject({ sessionId: tab.sessionId, database, form });
  });
}

/** Watches `source` (a cell, or the node at `path` in its decoded value) on the readout of the active tab's database. */
export function watchValue(source: Provenance, path: string[] = []) {
  const s = useStore.getState();
  const tab = selectActiveTab(s);
  const database = tab && tabDatabase(s, tab);
  if (tab && database) void s.watchValue(tab.sessionId, database, source, path);
}

/** A focused value with a provenance can be watched, a binary one too: the readout reads the cell itself. */
function watchable(): (Focused & { source: Provenance }) | null {
  const found = focused();
  const source = found?.value.source;
  return found && source && found.database ? { ...found, source } : null;
}

function watchFocused() {
  const found = watchable();
  if (found) watchValue(found.source);
}

const canAddRule = () => !!sourced();

/** The same handlers for the table (`value.*`) and the object (`object.*`) commands. */
function valueCommands(idPrefix: string): Handler[] {
  return [
    { id: `${idPrefix}copyRaw`, when: () => !!focused(), run: copyRaw },
    { id: `${idPrefix}copyCondition`, when: () => !!sourced(), run: copyCondition },
    { id: `${idPrefix}edit`, when: editable, run: editValue },
    { id: `${idPrefix}filter`, when: () => !!sourced(), run: filterByValue },
    { id: `${idPrefix}addReference`, when: canAddRule, run: () => openRuleForm("reference") },
    { id: `${idPrefix}setKind`, when: canAddRule, run: () => openRuleForm("kind") },
    { id: `${idPrefix}setStyle`, when: canAddRule, run: () => openRuleForm("style") },
    { id: `${idPrefix}watch`, when: () => !!watchable(), run: watchFocused },
  ];
}

export const VALUE_COMMANDS = valueCommands("value.");
export const OBJECT_VALUE_COMMANDS = valueCommands("object.");
