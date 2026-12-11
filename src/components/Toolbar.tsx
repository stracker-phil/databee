import { ChevronLeft, ChevronRight, FilePlus2, PlugZap, Search, Settings as SettingsIcon, Unplug } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { KeyCaps } from "@burrow/ui";
import { useBinding } from "../commands/useBinding";
import { runCommand } from "../commands";
import { selectActiveSession, selectActiveTab, selectCanNav, selectDatabaseAccent, selectVisibleDatabases, useStore } from "../state/store";
import { AccentDot } from "./Accent";
import { ConnectionHealth } from "./ConnectionHealth";
import { PopUpButton } from "./PopUpButton";

type Session = NonNullable<ReturnType<typeof selectActiveSession>>;

/** Every icon in the toolbar's button row has this size. */
const ICON_SIZE = "1.077rem";

/**
 * Connection and database as plain mono text; each name is a plain pop-up button, so a click opens its picker
 * while the toolbar shows only text. A database with its own accent gets a dot in it.
 */
function ConnectionText({ session }: { session: Session }) {
  const sessions = useStore((s) => s.sessions);
  const databases = useStore(useShallow(selectVisibleDatabases));
  const accent = useStore((s) => selectDatabaseAccent(s, session.slug, session.database));
  const { setActiveSession, switchDatabase } = useStore.getState();
  const title = `${session.identity} · ${session.serverVersion}${accent ? ` · accent ${accent} (Project page)` : ""}`;
  return (
    <div className="conn-text mono" data-stage="toolbar:connection" data-stage-label={`Connection ${session.identity}`} data-tooltip={title}>
      {sessions.length > 1 ? (
        <PopUpButton plain mono className="menu-text" aria-label="Connection" value={session.id} options={sessions.map((s) => ({ value: s.id, label: s.displayName }))} onChange={setActiveSession} />
      ) : (
        <span className="menu-text">
          <span>{session.displayName}</span>
        </span>
      )}
      <span className="o3"> / </span>
      {accent && <AccentDot accent={accent} />}
      <PopUpButton
        plain
        mono
        className="menu-text o2"
        aria-label="Database"
        search="Search databases"
        data-stage="toolbar:database"
        value={session.database ?? ""}
        options={databaseOptions(session.database, databases.map((d) => d.name))}
        onChange={(name) => void switchDatabase(session.id, name)}
      />
    </div>
  );
}

/** The visible databases, led by the current one when it is hidden or there is none. */
function databaseOptions(current: string | null | undefined, names: string[]) {
  const lead = current ? (names.includes(current) ? [] : [current]) : [""];
  return [...lead, ...names].map((name) => ({ value: name, label: name || "no database" }));
}

/** Opens the command palette on click; it is not a text input. */
function SearchField() {
  const binding = useBinding("palette.open");
  return (
    <button type="button" className="inset-field toolbar-search" aria-label="Go to" data-stage="toolbar:search" onClick={() => useStore.getState().setPaletteOpen(true)}>
      <Search size="0.923rem" className="inset-field-icon" aria-hidden="true" />
      <span className="placeholder">Order ID, email, PayPal ID, table…</span>
      <KeyCaps binding={binding} />
    </button>
  );
}

function NavButton({ direction }: { direction: "back" | "forward" }) {
  const id = direction === "back" ? "nav.back" : "nav.forward";
  const label = direction === "back" ? "Back" : "Forward";
  const enabled = useStore((s) => selectCanNav(s, direction));
  const Icon = direction === "back" ? ChevronLeft : ChevronRight;
  return (
    <button data-stage={`toolbar:${direction}`} className="icon-btn" aria-label={label} data-tooltip={label} data-command={id} disabled={!enabled} onClick={() => runCommand(id)}>
      <Icon size={ICON_SIZE} />
    </button>
  );
}

/** Back and forward through the history of a table or object tab, which move in place. */
function NavButtons() {
  const shown = useStore((s) => {
    const kind = selectActiveTab(s)?.kind;
    return kind === "table" || kind === "object";
  });
  if (!shown) return null;
  return (
    <>
      <NavButton direction="back" />
      <NavButton direction="forward" />
    </>
  );
}

export function Toolbar() {
  const session = useStore(selectActiveSession);
  const { disconnect, openQueryTab, openDialog } = useStore.getState();

  return (
    <header className="toolbar" data-tauri-drag-region data-stage="toolbar" data-stage-label="Toolbar">
      {session ? (
        <>
          <ConnectionText session={session} />
          <ConnectionHealth sessionId={session.id} />
          <button data-stage="toolbar:disconnect" className="icon-btn" aria-label="Disconnect" data-tooltip="Disconnect" onClick={() => void disconnect(session.id)}>
            <Unplug size={ICON_SIZE} />
          </button>
        </>
      ) : (
        <span className="app-title">DataBee</span>
      )}
      {session && <NavButtons />}
      <div className="spacer" data-tauri-drag-region />
      {session && <SearchField />}
      <button data-stage="toolbar:new-connection" className="icon-btn" aria-label="New connection" data-tooltip="New connection" data-command="connection.new" onClick={() => openDialog({ type: "connect" })}>
        <PlugZap size={ICON_SIZE} />
      </button>
      <button data-stage="toolbar:new-query" className="icon-btn" aria-label="New query" data-tooltip="New query" data-command="tabs.new" disabled={!session} onClick={() => openQueryTab()}>
        <FilePlus2 size={ICON_SIZE} />
      </button>
      <button data-stage="toolbar:settings" className="icon-btn" aria-label="Settings" data-tooltip="Settings" data-command="settings.open" onClick={() => useStore.getState().openSettings()}>
        <SettingsIcon size={ICON_SIZE} />
      </button>
    </header>
  );
}
