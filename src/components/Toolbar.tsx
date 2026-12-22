import { FilePlus2, PlugZap, Search, Settings as SettingsIcon, Unplug } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { KeyCaps, useBinding, PopUpButton, AccentDot, HistoryButtons } from "@burrow/ui";
import { selectActiveSession, selectActiveTab, selectCanNav, selectDatabaseAccent, selectVisibleDatabases, useStore } from "../state/store";
import { ConnectionHealth } from "./ConnectionHealth";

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
        <PopUpButton plain mono className="menu-text popup-button--plain" aria-label="Connection" value={session.id} options={sessions.map((s) => ({ value: s.id, label: s.displayName }))} onChange={setActiveSession} />
      ) : (
        <span className="menu-text">
          <span>{session.displayName}</span>
        </span>
      )}
      <span className="o3"> / </span>
      {accent && <AccentDot hue={accent} />}
      <PopUpButton
        plain
        mono
        className="menu-text o2 popup-button--plain"
        aria-label="Database"
        search="Search databases"
        value={session.database ?? ""}
        options={databaseOptions(session.database, databases.map((d) => d.name))}
        onChange={(name) => void switchDatabase(session.id, name)}
        attributes={{ "data-stage": "toolbar:database" }}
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

/** Back and forward through the history of a table or object tab, which move in place. */
function NavButtons() {
  const shown = useStore((s) => {
    const kind = selectActiveTab(s)?.kind;
    return kind === "table" || kind === "object";
  });
  const canBack = useStore((s) => selectCanNav(s, "back"));
  const canForward = useStore((s) => selectCanNav(s, "forward"));
  if (!shown) return null;
  return (
    <span data-stage-buttons="toolbar:back toolbar:forward">
      <HistoryButtons back="nav.back" forward="nav.forward" canBack={canBack} canForward={canForward} />
    </span>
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
