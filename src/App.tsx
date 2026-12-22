import { useEffect, useRef } from "react";
import { handlePageKeydown, runVia, useListen, useRecordedView } from "@burrow/ui";
import { api } from "./api";
import { ConnectScreen } from "./components/ConnectScreen";
import { Dialogs } from "./components/Dialogs";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TableFocus } from "./components/TableFocus";
import { TabBar, TabPanels } from "./components/Tabs";
import { Toolbar } from "./components/Toolbar";
import { CommandPalette } from "./components/CommandPalette";
import { WindowRoot } from "./components/WindowRoot";
import { installCommands, runNamedCommand } from "./commands";
import { answerRemote } from "./commands/remote";
import { PendingTray } from "./components/PendingTray";
import { PeekOverlay } from "./components/value/Peek";
import { useValueHover } from "./components/value/useValueHover";
import { useSettingsLook } from "./lib/theme";
import { fail, selectActiveTab, selectEffectiveAccent, selectSidebarHidden, useStore } from "./state/store";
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

const drainLaunches = () =>
  api.takeLaunchEvents().then(useStore.getState().handleLaunchEvents, (e) => fail(e, "Launch request failed"));

function useBackendEvents() {
  const { setSettingsShown, setHealth } = useStore.getState();
  useListen<void>(api.onSettingsChanged, () => void useStore.getState().loadSettings());
  useListen(api.onSettingsShown, setSettingsShown);
  useListen<void>(api.onLaunch, () => void drainLaunches());
  useListen(api.onPageCommand, (id) => void runVia(null, () => runNamedCommand(id)));
  useListen(api.onRemote, (event) => void answerRemote(event));
  useListen(api.onSessionHealth, setHealth);

  useEffect(() => {
    const { loadSettings, loadAccents, toast, retryLostSessions } = useStore.getState();
    // Re-installing applies the user's keybinding overrides, which arrive with the settings.
    void loadSettings().then(() => (installCommands(), drainLaunches()));
    void loadAccents();
    void api.takeLostFiles().then((lost) => {
      for (const { file, backup, instead, partly } of lost) {
        const what = partly ? `Parts of ${file} could not be read; the original was copied to ${backup}` : `${file} could not be read and was moved to ${backup}`;
        toast("error", `${what}; ${instead}`);
      }
    });
    // Coming back to the window, often right after starting the container again, retries once.
    const onFocus = () => retryLostSessions();
    window.addEventListener("keydown", handlePageKeydown, true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", handlePageKeydown, true);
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
    <div className="workspace" data-sidebar-hidden={sidebarHidden || undefined}>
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
  const tabKind = useStore((s) => selectActiveTab(s)?.kind);
  useRecordedView(hasSessions ? (tabKind ? `tab/${tabKind}` : "workspace") : "connect");
  if (!hasSessions) return <ConnectScreen />;
  return (
    <AppShell>
      <Workspace />
    </AppShell>
  );
}

function MainWindow() {
  const settings = useStore((s) => s.settings);
  const accent = useStore(selectEffectiveAccent);
  useBackendEvents();
  useSettingsLook(settings, accent);

  return (
    <>
      <Main />
      <Dialogs />
      <CommandPalette />
    </>
  );
}

export default function App() {
  return (
    <WindowRoot>
      <MainWindow />
    </WindowRoot>
  );
}
