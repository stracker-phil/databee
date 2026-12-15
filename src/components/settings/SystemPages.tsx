/** Settings → Status (the build, the log level in effect, the open connections) and About (version, folders, license). */
import { AboutPage as BurrowAboutPage, DataFolderRow, DiagnosticsGroups, Group, LogFolderRow, Row, type DiagnosticGroup, type SettingsRow, type StatusGroup, PopUpButton, Switch } from "@burrow/ui";
import { useId } from "react";
import { api, LOG_LEVELS, type AppStatus, type LogLevel } from "../../api";
import { useApiResult } from "../../lib/useApiResult";
import { capitalize, useSettingsForm, type SettingsForm } from "./form";

const SOURCE_URL = "https://github.com/stracker-phil/databee";

export const STATUS_ROWS: SettingsRow[] = [
  { id: "status-log", title: "Log" },
  { id: "status-log-level", title: "Log level", keywords: ["logging", "trace", "debug"] },
  { id: "status-usage", title: "Usage" },
  { id: "status-record-usage", title: "Record usage", keywords: ["usage log", "statistics"] },
  { id: "status-usage-log", title: "Usage log", keywords: ["statistics"] },
  { id: "status-build", title: "Build" },
  { id: "status-version", title: "Version" },
  { id: "status-kind", title: "Kind", keywords: ["debug", "release"] },
  { id: "status-connections", title: "Open connections", keywords: ["sessions", "health", "server"] },
];

export const ABOUT_ROWS: SettingsRow[] = [
  { id: "about-version", title: "Version" },
  { id: "about-data-folder", title: "Data", keywords: ["settings", "config", "connections", "projects", "history", "folder"] },
  { id: "about-log-folder", title: "Logs", keywords: ["logging", "folder"] },
  { id: "about-license", title: "License" },
  { id: "about-source", title: "Source code", keywords: ["github"] },
];

function useStatus() {
  return useApiResult("app-status", api.appStatus);
}

/** Rust's group titles, mapped to the anchors the Settings search reveals; Rust anchors the rows itself. */
const GROUP_ANCHORS: Record<string, string> = {
  Build: "status-build",
  "Open connections": "status-connections",
};

/** Until the status loads: Rust's groups without values, so nothing moves when they arrive. */
const LOADING_GROUPS: StatusGroup[] = [
  {
    title: "Build",
    rows: [
      { label: "Version", value: "", tone: "info", anchor: "status-version" },
      { label: "Kind", value: "", tone: "info", anchor: "status-kind" },
    ],
  },
  { title: "Open connections", rows: [] },
];

/** The connections group says so when none is open, and refreshes their health. */
const diagnosticGroup = (group: StatusGroup, reload: () => void): DiagnosticGroup =>
  group.title === "Open connections"
    ? {
        ...group,
        anchor: GROUP_ANCHORS[group.title],
        empty: "No open connections.",
        action: (
          <Row label="Health" description="Reads their health again.">
            <button type="button" className="btn" onClick={reload}>Refresh</button>
          </Row>
        ),
      }
    : { ...group, anchor: GROUP_ANCHORS[group.title] };

function LogLevelRow({ s, set, status }: Pick<SettingsForm, "s" | "set"> & { status: AppStatus | null }) {
  const id = useId();
  const fromCli = status?.logLevelFromCli ? ` This run uses ${status.logLevel} from --log-level.` : "";
  const detail = s.logLevel === "trace" ? "Trace logs include the SQL text of every query." : "Higher levels write more detail.";
  return (
    <Row label="Log level" htmlFor={id} anchor="status-log-level" description={detail + fromCli}>
      <PopUpButton<LogLevel>
        id={id}
        className="input"
        value={s.logLevel}
        options={LOG_LEVELS.map((level) => ({ value: level, label: capitalize(level) }))}
        onChange={(logLevel) => set({ logLevel })}
      />
    </Row>
  );
}

export function StatusPage() {
  const { s, set } = useSettingsForm();
  const { data: status, reload } = useStatus();
  const groups = status?.groups ?? LOADING_GROUPS;
  return (
    <>
      <Group title="Log" anchor="status-log">
        <LogLevelRow s={s} set={set} status={status} />
      </Group>
      <Group title="Usage" anchor="status-usage">
        <Switch
          anchor="status-record-usage"
          label="Record usage"
          description="Which commands, views and windows you use, without SQL, values or names. Kept on this Mac for 12 months, one file a month."
          checked={s.recordUsage}
          onChange={(recordUsage) => set({ recordUsage })}
        />
        <Row label="Usage log" anchor="status-usage-log" description="One JSON line per event, in the log folder.">
          <button type="button" className="btn" onClick={() => void api.runCommand("help.showUsageLog")}>
            Show Usage Log
          </button>
        </Row>
      </Group>
      <DiagnosticsGroups groups={groups.map((group) => diagnosticGroup(group, reload))} />
    </>
  );
}

export function AboutPage() {
  const { data: status } = useStatus();
  return (
    <BurrowAboutPage name="DataBee" version={status?.version ?? ""}>
      <DataFolderRow anchor="about-data-folder" description={status?.dataFolder} onShow={() => void api.runCommand("help.showDataFolder")} />
      <LogFolderRow anchor="about-log-folder" appName="DataBee" description={status?.logFolder} onOpen={() => void api.runCommand("help.openLogFolder")} />
      <Row label="License" anchor="about-license">
        <span className="settings-value">MIT</span>
      </Row>
      <Row label="Source code" anchor="about-source" description={SOURCE_URL}>
        <button type="button" className="btn" onClick={() => void api.openUrl(SOURCE_URL)}>Open in Browser</button>
      </Row>
    </BurrowAboutPage>
  );
}
