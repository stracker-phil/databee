import {
  activePageScopes, canRunPageCommand, getPageCommand, listPageCommands, registerPageCommands, registerPageScope,
  recordCommand, runPageCommand, setBindingOverrides, type PageCommand,
} from "@burrow/ui";
import { api } from "../api";
import { selectActivePending, selectActiveSession, selectActiveTab, selectCanNav, selectCanUndo, useStore, type Tab } from "../state/store";
import { catalogCommands, menuItemOf, type Handler } from "./catalog";
import { COLUMN_COMMANDS } from "./columns";
import { LIVE_COMMANDS } from "./live";
import { OBJECT_VALUE_COMMANDS, VALUE_COMMANDS } from "./values";
import { ROW_COMMANDS } from "./rows";
import { isPreset } from "../state/slices/saved";

export { EDIT_VALUE_EVENT, watchValue } from "./values";
export { commandItem } from "./menuItems";
export { paneMenu } from "./columns";

/** Window events for commands whose target lives inside a component. */
export const EVENTS = {
  focusWhere: "databee:focus-where",
  focusTableFilter: "databee:focus-table-filter",
  runQuery: "databee:run-query",
} as const;

function activeTabIs(kind: Tab["kind"]): boolean {
  return selectActiveTab(useStore.getState())?.kind === kind;
}

/** Registers the core scopes; safe to call again (tests and re-installs do). */
export function registerCoreScopes() {
  registerPageScope({ id: "global", label: "Everywhere", isActive: () => true });
  registerPageScope({ id: "db", parent: "global", label: "Database", isActive: () => true });
  registerPageScope({ id: "table", parent: "db", label: "Table", isActive: () => activeTabIs("table") });
  registerPageScope({ id: "editor", parent: "db", label: "Editor", isActive: () => activeTabIs("query") });
  registerPageScope({ id: "object", parent: "global", label: "Object", isActive: () => activeTabIs("object") });
}

/** `?` opens the overview of the scopes active now; pressed again it closes it. */
function toggleShortcuts() {
  const s = useStore.getState();
  if (s.dialog?.type === "shortcuts") return s.closeDialog();
  if (!s.dialog) s.openDialog({ type: "shortcuts", scopes: activePageScopes() });
}

function withQueryTab(run: (tab: Extract<Tab, { kind: "query" }>) => unknown) {
  const tab = selectActiveTab(useStore.getState());
  if (tab?.kind === "query") return run(tab);
}

function showObjectView(view: "document" | "rows") {
  const s = useStore.getState();
  const tab = selectActiveTab(s);
  if (tab?.kind !== "object") return;
  const column = tab.columns[tab.active];
  if (column?.kind === "object" && column.view !== view) s.toggleObjectView(tab.id);
}

const inResults = () => !!document.activeElement?.closest(".results [role='grid']");
const hasDatabase = () => !!selectActiveSession(useStore.getState())?.database;

const APP_HANDLERS: Handler[] = [
  { id: "palette.open", run: () => useStore.getState().setPaletteOpen(true) },
  { id: "palette.openTable", run: () => useStore.getState().setPaletteOpen(true, "t:") },
  // Without history the keys stay with the editor (⌘[ outdents there).
  { id: "nav.back", when: () => selectCanNav(useStore.getState(), "back"), run: () => useStore.getState().navBack() },
  { id: "nav.forward", when: () => selectCanNav(useStore.getState(), "forward"), run: () => useStore.getState().navForward() },
  {
    id: "view.sidebar",
    when: () => !!selectActiveSession(useStore.getState()),
    run: () => useStore.getState().toggleSidebar(),
  },
  { id: "view.refresh", run: () => void useStore.getState().refreshView() },
  { id: "help.shortcuts", run: toggleShortcuts },
  { id: "table.focusFilter", run: () => void window.dispatchEvent(new Event(EVENTS.focusWhere)) },
  {
    id: "table.filterMode",
    run: () => {
      const tab = selectActiveTab(useStore.getState());
      if (tab?.kind === "table") useStore.getState().toggleFilterMode(tab.id);
    },
  },
  { id: "sidebar.focusFilter", run: () => void window.dispatchEvent(new Event(EVENTS.focusTableFilter)) },
  {
    id: "tabs.new",
    when: () => useStore.getState().sessions.length > 0,
    run: () => useStore.getState().openQueryTab(),
  },
  {
    id: "tabs.close",
    run: () => {
      const s = useStore.getState();
      const tab = selectActiveTab(s);
      if (tab) s.closeTab(tab.id);
      else void api.runCommand("window.hide");
    },
  },
  { id: "tabs.next", run: () => useStore.getState().cycleTab(1) },
  { id: "tabs.previous", run: () => useStore.getState().cycleTab(-1) },
  { id: "editor.run", run: () => void window.dispatchEvent(new CustomEvent(EVENTS.runQuery, { detail: "statement" })) },
  { id: "editor.runAll", run: () => void window.dispatchEvent(new CustomEvent(EVENTS.runQuery, { detail: "all" })) },
  { id: "object.viewDocument", run: () => showObjectView("document") },
  { id: "object.viewRows", run: () => showObjectView("rows") },
  { id: "readout.open", when: hasDatabase, run: () => useStore.getState().openReadout() },
  { id: "project.open", when: hasDatabase, run: () => useStore.getState().openProject() },
  { id: "connection.new", run: () => useStore.getState().openDialog({ type: "connect" }) },
  { id: "connection.switch", run: () => useStore.getState().setPaletteOpen(true, "c:") },
  {
    id: "connection.retry",
    when: () => {
      const s = useStore.getState();
      return !!s.activeSessionId && s.health[s.activeSessionId]?.state === "down";
    },
    run: () => {
      const id = useStore.getState().activeSessionId;
      if (id) void useStore.getState().retryConnection(id);
    },
  },
  {
    id: "query.save",
    when: () => selectActivePending(useStore.getState()).length === 0,
    run: () => void withQueryTab((tab) => useStore.getState().saveQueryTab(tab.id)),
  },
  {
    id: "query.delete",
    when: () => {
      const tab = selectActiveTab(useStore.getState());
      return tab?.kind === "query" && !!tab.saved && !isPreset(tab.saved.origin);
    },
    run: () => void withQueryTab((tab) => useStore.getState().deleteSavedQuery(tab.id)),
  },
  {
    id: "query.pin",
    when: inResults,
    run: () => void withQueryTab((tab) => useStore.getState().pinQueryTab(tab.id)),
  },
  { id: "changes.apply", when: () => selectActivePending(useStore.getState()).length > 0, run: () => void useStore.getState().applyChanges() },
  { id: "changes.undo", when: () => selectCanUndo(useStore.getState()), run: () => void useStore.getState().undoLast() },
  ...VALUE_COMMANDS,
  ...ROW_COMMANDS,
  ...OBJECT_VALUE_COMMANDS,
  ...COLUMN_COMMANDS,
  ...LIVE_COMMANDS,
];

/** While a sheet, popover or the palette is open, only these run; other keys belong to the overlay. */
const ABOVE_OVERLAYS = new Set(["settings.open", "help.shortcuts", "view.zoomIn", "view.zoomOut", "view.zoomReset"]);

/** Commands that keep firing while their key is held. */
const REPEATABLE = new Set(["view.zoomIn", "view.zoomOut", "nav.back", "nav.forward", "tabs.next", "tabs.previous", "object.down", "object.downArrow", "object.up", "object.upArrow"]);

/** Running the command records it in the usage log, with where it came from (`runVia`; a key by default). */
const recorded = (command: PageCommand): PageCommand => ({
  ...command,
  run: () => {
    recordCommand(command.id);
    return command.run();
  },
});

let followsStore = false;

/**
 * Registers the core scopes and the app's commands (again after `resetPageCommands`) and hands the store's
 * keybindings to the registry, now and whenever they change. Module scopes must be registered first, or their
 * commands throw.
 */
export function installCommands() {
  if (!followsStore) {
    followsStore = true;
    useStore.subscribe((s, prev) => s.keybindings !== prev.keybindings && setBindingOverrides(s.keybindings));
  }
  registerCoreScopes();
  if (listPageCommands().length === 0) {
    registerPageCommands(catalogCommands(APP_HANDLERS).map((c) => ({ ...recorded(c), aboveOverlays: ABOVE_OVERLAYS.has(c.id), repeatable: REPEATABLE.has(c.id) })));
  }
  setBindingOverrides(useStore.getState().keybindings);
}

/** Runs a command by id when its `when` allows, whatever scope is active or overlay is open. */
export function runCommand(id: string): boolean {
  const c = getPageCommand(id);
  if (!c || c.when?.() === false) return false;
  void c.run();
  return true;
}

/**
 * Runs a menu item or `databee command` id: the command, or the one sharing its menu item, in an active scope.
 * A menu click waits behind an open sheet as a key does; `databee command` asks for `aboveOverlays`.
 */
export function runNamedCommand(id: string, { aboveOverlays = false } = {}): boolean {
  const options = { fromMenuBar: aboveOverlays };
  const target = listPageCommands().find((c) => (c.id === id || menuItemOf(c.id) === id) && canRunPageCommand(c.id, options));
  return !!target && runPageCommand(target.id, options);
}
