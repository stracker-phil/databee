import { useEffect, useRef } from "react";
import { api, toAppError } from "./api";
import { ConnectScreen } from "./components/ConnectScreen";
import { Dialogs } from "./components/Dialogs";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TableFocus } from "./components/TableFocus";
import { TabBar, TabPanels } from "./components/Tabs";
import { Toasts } from "./components/Toasts";
import { Toolbar } from "./components/Toolbar";
import { TooltipHost } from "./components/TooltipHost";
import { CommandPalette } from "./components/CommandPalette";
import { handleKeydown, installCommands, runMenuCommand, setOverrides } from "./commands";
import { answerRemote } from "./commands/remote";
import { PendingTray } from "./components/PendingTray";
import { PeekOverlay } from "./components/value/Peek";
import { useValueHover } from "./components/value/useValueHover";
import { applyAppearance, syncRowHeight, useSystemDark } from "./lib/theme";
import { flushUiState, selectEffectiveAccent, selectSidebarHidden, useStore } from "./state/store";
import "./styles/layers.css";
import "./styles/fonts.css";
import "./styles/schemes/ayu-mirage.css";
import "./styles/schemes/monokai.css";
import "./styles/schemes/nord.css";
import "./styles/schemes/solarized-dark.css";
import "./styles/schemes/ayu-light.css";
import "./styles/schemes/catppuccin-latte.css";
import "./styles/schemes/github-light.css";
import "./styles/schemes/solarized-light.css";
import "@burrow/ui/styles.css";
import "./styles/theme.css";
import "./styles/app.css";

function useBackendEvents() {
  useEffect(() => {
    const { loadSettings, loadAccents, handleLaunchEvents, toast, setHealth, retryLostSessions } = useStore.getState();
    const drainLaunches = () =>
      api.takeLaunchEvents().then(handleLaunchEvents, (e) => toast("error", `Launch request failed: ${toAppError(e).message}`));

    // Re-installing applies the user's keybinding overrides, which arrive with the settings.
    void loadSettings().then(() => (installCommands(), drainLaunches()));
    void loadAccents();
    void api.takeLostRecents().then((backup) => {
      if (backup) toast("error", `connections.json could not be read and was moved to ${backup}; the saved connections start empty`);
    });
    const reloadSettings = () => void loadSettings().then(() => setOverrides(useStore.getState().keybindings));
    const unlisten = [
      api.onSettingsChanged(reloadSettings),
      api.onSettingsShown(useStore.getState().setSettingsShown),
      api.onLaunch(() => void drainLaunches()), api.onPageCommand(runMenuCommand), api.onRemote((e) => void answerRemote(e)), api.onSessionHealth(setHealth)];

    // Coming back to the window, often right after starting the container again, retries once.
    const onFocus = () => retryLostSessions();
    const onKey = handleKeydown;
    const onError = (e: ErrorEvent) => toast("error", `Unexpected error: ${e.message}`);
    const onRejection = (e: PromiseRejectionEvent) => toast("error", `Unexpected error: ${toAppError(e.reason).message}`);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("beforeunload", flushUiState);
    window.addEventListener("focus", onFocus);
    return () => {
      unlisten.forEach((p) => void p.then((fn) => fn()).catch(() => {}));
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("beforeunload", flushUiState);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}

/**
 * Sidebar and tabs. Hiding the sidebar removes it entirely (no rail); its child slot stays (as `false`), so
 * `main` keeps its tree position and the editors and table pages survive.
 */
function Workspace() {
  const sidebarHidden = useStore(selectSidebarHidden);
  return (
    <div className={sidebarHidden ? "workspace no-sidebar" : "workspace"}>
      {!sidebarHidden && <Sidebar />}
      <main className="main">
        <TabBar />
        <TabPanels />
        <TableFocus />
      </main>
    </div>
  );
}

function AppShell({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useValueHover(ref);
  return (
    <div className="app" ref={ref}>
      <Toolbar />
      {children}
      <PendingTray />
      <StatusBar />
      <PeekOverlay />
    </div>
  );
}

function Main() {
  const hasSessions = useStore((s) => s.sessions.length > 0);
  if (!hasSessions) return <ConnectScreen />;
  return (
    <AppShell>
      <Workspace />
    </AppShell>
  );
}

export default function App() {
  const settings = useStore((s) => s.settings);
  const accent = useStore(selectEffectiveAccent);
  const systemDark = useSystemDark();
  useBackendEvents();

  useEffect(() => {
    if (settings) {
      applyAppearance(settings, systemDark, accent ?? settings.accent);
      syncRowHeight();
    }
  }, [settings, systemDark, accent]);

  return (
    <>
      <Main />
      <Dialogs />
      <CommandPalette />
      <Toasts />
      <TooltipHost />
    </>
  );
}
