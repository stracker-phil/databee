import React from "react";
import ReactDOM from "react-dom/client";
import { applyInitialScheme } from "../../lib/theme";
import { installModules } from "../../modules";
import { SettingsApp } from "./SettingsApp";

installModules("settings");
applyInitialScheme();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <SettingsApp />
  </React.StrictMode>,
);
