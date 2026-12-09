import { installNativeMenuGuard } from "@burrow/ui";
import React from "react";
import ReactDOM from "react-dom/client";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { applyInitialScheme } from "../../lib/theme";
import { installModules } from "../../modules";
import { SettingsApp } from "./SettingsApp";

installModules("settings");
applyInitialScheme();
installNativeMenuGuard(document, ".cm-editor");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <SettingsApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
