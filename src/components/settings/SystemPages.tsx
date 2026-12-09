/** Settings → Status (the build, the log level in effect, the open connections) and About (version, folders, license). */
import { AboutPage as BurrowAboutPage, DataFolderRow, DiagnosticsGroups, Group, LogFolderRow, Row, type DiagnosticGroup, type SettingsRow } from "@burrow/ui";
import { useId } from "react";
import { api, LOG_LEVELS, type AppStatus, type LogLevel, type StatusGroup } from "../../api";
import { useApiResult } from "../../lib/useApiResult";
import { PopUpButton } from "../PopUpButton";
import { capitalize, useSettingsForm, type SettingsForm } from "./form";

const SOURCE_URL = "https://github.com/stracker-phil/databee";

export const STATUS_ROWS: SettingsRow[] = [
  { id: "status-log", title: "Log" },
  { id: "status-log-level", title: "Log level", keywords: ["logging", "trace", "debug"] },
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

/** Rust's group and row titles, mapped to the anchors the Settings search reveals. */
const STATUS_ANCHORS: Record<string, string> = {
  Build: "status-build",
  Version: "status-version",
  Kind: "status-kind",
  "Open connections": "status-connections",
};

/** Until the status loads: Rust's groups without values, so nothing moves when they arrive. */
const LOADING_GROUPS: StatusGroup[] = [
  { title: "Build", rows: [{ label: "Version", value: "", tone: "info" }, { label: "Kind", value: "", tone: "info" }] },
  { title: "Open connections", rows: [] },
];

const diagnosticGroup = (group: StatusGroup): DiagnosticGroup => ({
  title: group.title,
  anchor: STATUS_ANCHORS[group.title],
  rows: group.rows.map((row) => ({ ...row, anchor: STATUS_ANCHORS[row.label] })),
});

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

/** A group Rust sends without rows (no open connection) says so instead of showing an empty card. */
function EmptyGroup({ group }: { group: StatusGroup }) {
  return (
    <Group title={group.title} anchor={STATUS_ANCHORS[group.title]} list>
      <Row label={`No ${group.title.toLowerCase()}.`} />
    </Group>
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
      {groups.map((group) =>
        group.rows.length === 0 ? <EmptyGroup key={group.title} group={group} /> : <DiagnosticsGroups key={group.title} groups={[diagnosticGroup(group)]} />,
      )}
      <Group>
        <Row label="Open connections" description="Reads their health again.">
          <button type="button" className="btn" onClick={reload}>Refresh</button>
        </Row>
      </Group>
    </>
  );
}

export function AboutPage() {
  const { data: status } = useStatus();
  return (
    <BurrowAboutPage name="DataBee" version={status?.version ?? ""}>
      <DataFolderRow anchor="about-data-folder" description={status?.dataFolder} onShow={() => void api.runCommand("help.showDataFolder")} />
      <LogFolderRow anchor="about-log-folder" appName="DataBee" onOpen={() => void api.runCommand("help.openLogFolder")} />
      <Row label="License" anchor="about-license">
        <span className="settings-value">MIT</span>
      </Row>
      <Row label="Source code" anchor="about-source" description={SOURCE_URL}>
        <button type="button" className="btn" onClick={() => void api.openUrl(SOURCE_URL)}>Open in Browser</button>
      </Row>
    </BurrowAboutPage>
  );
}
