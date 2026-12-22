import { createEventHub, mockApi } from "@burrow/ui/testing";
import type { api as realApi } from "../api";
// Must not import the store or "../api": they would load the real api module while it is being mocked.
import { EMPTY_UI_STATE, type ActionPreview, type BrowsePage, type ChangeRequest, type Comparison, type Coverage, type Document, type HealthEvent, type Peek, type PlannedChange, type PlannedRow, type Project, type ProjectRules, type Readout, type RemoteEvent, type Resolved, type RuleDraft, type RulesInfo, type SnapshotDiff, type SnapshotInfo, type TableProfile, type TableReferences, type TableStructure, type WatchPoll } from "../api/types";
import { parseAddress } from "../lib/address";
import { session } from "./session";
import { settings } from "./settings";

/** Rust's events by their Tauri names, with the payload each carries. */
interface ApiEvents {
  launch: void;
  settings_changed: void;
  open_settings: string;
  settings_shown: boolean;
  page_command: string;
  remote: RemoteEvent;
  session_health: HealthEvent;
}

/** Emit what Rust would send, e.g. `apiEvents.emit("session_health", event)`; handlers drop out when their component unmounts. */
export const apiEvents = createEventHub<ApiEvents>();

function emptyProject(database: string): Project {
  return { connection: "local", database, prefix: null, network_prefix: null, presets: null, references: [], disabled: [], enabled: [], kinds: [], styles: [], icons: [], saved: [] };
}

/** A readout with nothing in it, as for a database without presets, pins or recent objects. */
function emptyReadout(database: string): Readout {
  const none = { items: [], error: null };
  return {
    address: { connection: session.slug, database, target: { kind: "home" }, view: null, compare: null },
    status: { host: session.spec.host, slug: session.slug, database, prefix: "", presets: [], serverVersion: session.serverVersion, values: none },
    anomalies: none,
    recentlyCreated: { items: [], entities: [], error: null },
    watched: none,
    pinned: none,
    recent: none,
  };
}

/** An `api` where every call resolves to a minimal valid value of its return type; override per test with mockResolvedValue. */
export function createApiMock() {
  let nextChangeId = 1;
  const planned = (type: string, rows: PlannedRow[] = []): PlannedChange => ({ id: nextChangeId++, description: `planned ${type}`, statements: [`-- ${type}`], canUndo: true, rows });
  const plannedRows = (change: ChangeRequest): PlannedRow[] => {
    switch (change.type) {
      case "setCell":
        return [{ database: change.database, table: change.table, keyColumn: change.keyColumn, key: change.key, effect: { kind: "set", column: change.column } }];
      case "deleteRow":
        return [{ database: change.database, table: change.table, keyColumn: change.keyColumn, key: change.key, effect: { kind: "delete" } }];
      case "duplicateRow":
        return [{ database: change.database, table: change.table, keyColumn: change.keyColumn, key: change.key, effect: { kind: "duplicate" } }];
      default:
        return [];
    }
  };
  const mock = mockApi<typeof realApi>({
    getSettings: async () => settings(),
    updateSettings: async () => settings(),
    openLogFolder: async () => undefined,
    usageRecord: async () => undefined,
    appStatus: async () => ({
      groups: [
        { title: "Build", rows: [{ label: "Version", value: "1.2.0", tone: "info", anchor: "status-version" }, { label: "Kind", value: "Debug", tone: "info", anchor: "status-kind" }] },
        { title: "Open connections", rows: [] },
      ],
      version: "1.2.0",
      dataFolder: "~/Library/Application Support/com.example.databee",
      logFolder: "~/Library/Logs/com.example.databee",
      logLevel: "info",
      logLevelFromCli: false,
    }),
    openUrl: async () => undefined,
    openSettings: async () => undefined,
    hideSettings: async () => undefined,
    chooseSavePath: async () => null,
    logError: async () => undefined,
    takeLaunchEvents: async () => [],
    listRecents: async () => [],
    removeRecent: async () => undefined,
    connectionFootprint: async () => ({ projects: 0, snapshots: 0, recentObjects: 0 }),
    takeLostFiles: async () => [],
    renameConnectionSlug: async () => undefined,
    resolveAddress: async (_s, text): Promise<Resolved> => ({ address: parseAddress(text), exists: true }),
    connect: async () => session,
    disconnect: async () => undefined,
    reconnectSession: async () => ({ state: "ok" }),
    listDatabases: async () => [],
    listTables: async () => [],
    describeTable: async () => ({ columns: [], indexes: [], primaryKey: [], foreignKeys: [], ddl: null }) satisfies TableStructure,
    tableRules: async () => ({ table: "wp_posts", ruleName: "posts", icon: null, columns: [], meta: [], referencedBy: [], entities: [], actions: [], ddl: null }) satisfies TableProfile,
    tableReferences: async () => ({ outgoing: [], incoming: [] }) satisfies TableReferences,
    presetsList: async () => [],
    projectUpdate: async (_sessionId, database) => emptyProject(database),
    projectAccents: async () => ({}),
    projectSetAccent: async (_s, _d, accent) => accent,
    projectExport: async () => "",
    projectExportTo: async () => undefined,
    projectRules: async (_sessionId, database): Promise<ProjectRules> => ({ project: emptyProject(database), prefix: "wp_", suggestedPrefix: null, presets: [], foreignKeys: 0, changes: [], groups: [], tables: [] }),
    ruleDraft: async (_s, _d, provenance): Promise<RuleDraft> => ({ source: `${provenance.table}.${provenance.column}`, meta: null }),
    coveragePreview: async () => ({ total: 0, resolved: 0, zeroOrNull: 0, sampleUnresolved: [], timedOut: false }) satisfies Coverage,
    referenceCoverage: async () => ({ total: 0, resolved: 0, zeroOrNull: 0, sampleUnresolved: [], timedOut: false }) satisfies Coverage,
    document: async (_s, text): Promise<Document> => ({ address: parseAddress(text), entity: null, header: { values: [] }, groups: [], alternatives: [], actions: [] }),
    peek: async (_s, text): Promise<Peek> => ({ address: parseAddress(text), keyColumn: null, summary: { values: [] }, matches: null }),
    watchStart: async () => "w1",
    watchPoll: async () => ({ delta: { changed: [], added: [], removed: [] }, document: null }) satisfies WatchPoll,
    watchStop: async () => undefined,
    compare: async (_s, text): Promise<Comparison> => {
      const address = parseAddress(text);
      const right = address.target.kind === "row" && address.compare ? { ...address, target: { ...address.target, key: address.compare }, compare: null } : address;
      const empty = (a: typeof address): Document => ({ address: { ...a, compare: null }, entity: null, header: { values: [] }, groups: [], alternatives: [], actions: [] });
      return { left: empty(address), right: empty(right), delta: { changed: [], added: [], removed: [] } };
    },
    snapshotTake: async (_s, address, label): Promise<SnapshotInfo> => ({ id: "snap-1", label, connection: session.slug, database: parseAddress(address).database, address, created: 0, values: 0 }),
    snapshotList: async () => [],
    snapshotDiff: async (): Promise<SnapshotDiff> => ({ snapshot: { id: "snap-1", label: "before", connection: session.slug, database: "db", address: "", created: 0, values: 0 }, delta: { changed: [], added: [], removed: [] }, document: null }),
    snapshotDelete: async () => undefined,
    tableActions: async () => [],
    previewAction: async (_s, _address, action): Promise<ActionPreview> => ({ id: 1, description: `${action}: Update 1 row`, canUndo: true, rows: [], sql: [] }),
    queueActionPreview: async () => planned("action"),
    rulesInfo: async () => ({ prefix: "wp_", networkPrefix: "wp_", suggestedPrefix: null, appliedPresets: [], availablePresets: [], entities: [], tableEntities: {}, tableIcons: {} }) satisfies RulesInfo,
    refreshSchema: async () => undefined,
    completionSchema: async () => ({}),
    useDatabase: async () => undefined,
    execute: async () => ({ results: [], elapsedMs: 0, database: "db", failure: null }),
    cancelQuery: async () => undefined,
    fetchCell: async () => "",
    valueCondition: async () => "",
    savedQueries: async () => [],
    saveQuery: async (_s, _d, title, sql, pin) => ({ id: "saved-1", title, sql, pin }),
    updateSavedQuery: async (_s, _d, query) => query,
    removeSavedQuery: async () => undefined,
    copyPresetQueryToProject: async (_s, _d, _preset, id) => ({ id: `copy-${id}`, title: id, sql: "SELECT 1", pin: null }),
    valueCounts: async () => [],
    narrowRefusal: async () => null,
    narrowQuery: async (_s, sql, column, value) => `${sql} WHERE ${column} ${value === null ? "IS NULL" : `= '${value}'`}`,
    browseTable: async (_s, req): Promise<BrowsePage> => ({
      table: req.table,
      result: { id: 1, columns: [], rows: [], totalRows: 0, truncated: false, affectedRows: 0, lastInsertId: null, returnsRows: true, kinds: [], serialized: [], cellKinds: [], styles: [] },
      keys: [],
      hasMore: false,
      limit: req.limit,
      filter: null,
      columnsFilter: null,
    }),
    tableCheck: async (_s, req) => ({ hashes: req.keys.map(() => "h0") }),
    tableCheckRows: async () => [],
    tableSelectSql: async () => "SELECT * FROM `db`.`table` LIMIT 100;",
    listHistory: async () => [],
    clearHistory: async () => undefined,
    readout: async (_s, database) => emptyReadout(database),
    readoutWatch: async (_s, _d, source, path) => ({ id: "watch-1", table: source.table, column: source.column, row: source.row, path }),
    readoutUnwatch: async () => undefined,
    readoutWatchLabel: async (_s, _d, id, label) => ({ id, label: label ?? undefined, table: "wp_options", column: "option_value", row: [], path: [] }),
    rememberObject: async () => undefined,
    decodeValue: async () => null,
    paletteSearch: async () => [],
    planChange: async (_s, change) => planned(change.type, plannedRows(change)),
    discardChange: async () => undefined,
    applyChanges: async () => ({ batchId: 1, affected: 1, canUndo: true }),
    undoBatch: async () => 1,
    editSerialized: async () => "edited",
    onLaunch: apiEvents.on("launch"),
    runCommand: async () => undefined,
    onPageCommand: apiEvents.on("page_command"),
    onRemote: apiEvents.on("remote"),
    onSessionHealth: apiEvents.on("session_health"),
    onSettingsChanged: apiEvents.on("settings_changed"),
    onOpenSettings: apiEvents.on("open_settings"),
    onSettingsShown: apiEvents.on("settings_shown"),
    remoteReply: async () => undefined,
    getKeybindings: async () => ({}),
    getUiState: async () => EMPTY_UI_STATE,
    setUiState: async (_i, ui) => ui,
    editKeybinding: async () => ({}),
    pauseMenuKeys: async () => undefined,
    checkShortcut: async () => null,
  });
  // As Rust answers: all settings, here every patch sent since the last clear over the defaults.
  mock.updateSettings.mockImplementation(async () => mock.updateSettings.mock.calls.reduce((all, [patch]) => ({ ...all, ...patch }), settings()));
  return mock;
}
