/** Settings → Status (the build, the log level in effect, the open connections) and About (version, folders, license). */
import { useId, type ReactNode } from "react";
import { api, LOG_LEVELS, type AppStatus, type LogLevel, type StatusGroup } from "../../api";
import { useApiResult } from "../../lib/useApiResult";
import { PopUpButton } from "../PopUpButton";
import type { SettingsPageProps, SettingsRow } from "../../registry/settingsPages";
import { capitalize, Group, Row } from "./controls";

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
  { id: "about-data-folder", title: "Data folder", keywords: ["settings", "config", "connections", "projects", "history"] },
  { id: "about-log-folder", title: "Log folder", keywords: ["logs", "logging"] },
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

function StatusGroupBlock({ group, children }: { group: StatusGroup; children?: ReactNode }) {
  return (
    <Group title={group.title} anchor={STATUS_ANCHORS[group.title]} list>
      {group.rows.length === 0 && <div className="settings-row settings-empty">No {group.title.toLowerCase()}.</div>}
      {group.rows.map((row, index) => (
        <Row key={`${index}:${row.label}`} label={row.label} anchor={STATUS_ANCHORS[row.label]} description={row.description}>
          <span className={`settings-value${row.tone === "error" || row.tone === "warning" ? " danger" : ""}`}>{row.value}</span>
        </Row>
      ))}
      {children}
    </Group>
  );
}

function LogLevelRow({ s, set, status }: SettingsPageProps & { status: AppStatus | null }) {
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

export function StatusPage({ s, set }: SettingsPageProps) {
  const { data: status, reload } = useStatus();
  return (
    <>
      <Group title="Log" anchor="status-log">
        <LogLevelRow s={s} set={set} status={status} />
      </Group>
      {(status?.groups ?? LOADING_GROUPS).map((group) => (
        <StatusGroupBlock key={group.title} group={group}>
          {group.title === "Open connections" && (
            <Row label="Refresh">
              <button type="button" className="btn" onClick={reload}>Refresh</button>
            </Row>
          )}
        </StatusGroupBlock>
      ))}
    </>
  );
}

export function AboutPage() {
  const { data: status } = useStatus();
  return (
    <Group>
      <Row label="Version" anchor="about-version">
        <span className="settings-value mono">{status?.version ?? ""}</span>
      </Row>
      <Row label="Data folder" anchor="about-data-folder" description={status?.dataFolder}>
        <button type="button" className="btn" onClick={() => void api.runCommand("help.showDataFolder")}>Show Data Folder</button>
      </Row>
      <Row label="Log folder" anchor="about-log-folder" description={status?.logFolder}>
        <button type="button" className="btn" onClick={() => void api.runCommand("help.openLogFolder")}>Open Log Folder</button>
      </Row>
      <Row label="License" anchor="about-license">
        <span className="settings-value">MIT</span>
      </Row>
      <Row label="Source code" anchor="about-source" description={SOURCE_URL}>
        <button type="button" className="btn" onClick={() => void api.openUrl(SOURCE_URL)}>Open in Browser</button>
      </Row>
    </Group>
  );
}
