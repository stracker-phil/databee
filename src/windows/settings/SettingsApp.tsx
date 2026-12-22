import { useListen } from "@burrow/ui";
import { useEffect } from "react";
import { api } from "../../api";
import { SettingsWindow } from "../../components/settings/SettingsWindow";
import { WindowRoot } from "../../components/WindowRoot";
import { useSettingsLook } from "../../lib/theme";
import { useStore } from "../../state/store";
import "../../styles/layers.css";
import "../../styles/fonts.css";
import "../../styles/schemes/ayu-mirage.css";
import "../../styles/schemes/monokai.css";
import "../../styles/schemes/nord.css";
import "../../styles/schemes/solarized-dark.css";
import "../../styles/schemes/ayu-light.css";
import "../../styles/schemes/catppuccin-latte.css";
import "../../styles/schemes/github-light.css";
import "../../styles/schemes/solarized-light.css";
import "@burrow/ui/styles.css";
import "../../styles/theme.css";
import "../../styles/app.css";

const loadSettings = () => void useStore.getState().loadSettings();

/** Loads the settings, and again whenever any window changed them. */
function useSettings() {
  useListen<void>(api.onSettingsChanged, loadSettings);
  useEffect(loadSettings, []);
}

/** ⌘W hides the window, and so does Esc unless a field or a recording shortcut takes it; Burrow's window owns ⌘F. */
function useWindowKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        void api.hideSettings();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inField = !!target?.closest("input, textarea, select, [contenteditable], [data-recording]");
      if (e.key === "Escape" && !inField && !e.defaultPrevented) void api.hideSettings();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function SettingsApp() {
  useSettings();
  useWindowKeys();
  useSettingsLook(useStore((s) => s.settings));

  return (
    <WindowRoot>
      <SettingsWindow />
    </WindowRoot>
  );
}
