import { settingsIndexProblems } from "@burrow/ui";
import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));
vi.mock("../../stage/api", async () => ({ stageApi: (await import("../../stage/apiMock")).createStageApiMock() }));

import catalog from "../../commands/catalog.gen.json";
import { installCommands } from "../../commands";
import { settingsPages } from "../../registry/settingsPages";
import { installStage } from "../../stage/install";
import { resetStore } from "../../state/store";
import { settings } from "../../test/settings";
import { registerCoreSettingsPages } from "./pages";
import { SettingsWindow } from "./SettingsWindow";

const PAGE_IDS = ["appearance", "shortcuts", "queries", "display", "connections", "status", "about", "presentations"];

const rowsOf = (id: string) => settingsPages().find((page) => page.id === id)?.rows ?? [];

beforeEach(() => {
  vi.clearAllMocks();
  registerCoreSettingsPages();
  installStage("settings");
  installCommands();
  resetStore({ settings: settings() });
});

afterEach(() => window.history.replaceState({}, "", "/"));

describe("the Settings search index", () => {
  it("covers every registered page", () => {
    expect(settingsPages().map((page) => page.id).sort()).toEqual([...PAGE_IDS].sort());
  });

  describe.each(PAGE_IDS)("page %s", (id) => {
    it("lists exactly the rows and groups it shows, under the titles shown", async () => {
      window.history.replaceState({}, "", `/?page=${id}`);
      const { container } = render(<SettingsWindow />);
      await waitFor(() => expect(container.querySelector(".settings-row"), `page "${id}" shows no rows`).not.toBeNull());

      expect(settingsIndexProblems(container, rowsOf(id))).toEqual([]);
    });
  });
});

describe("the deep-open commands", () => {
  it("name a registered Settings page each, so Rust and the pages cannot drift apart", () => {
    const pageIds = settingsPages().map((page) => page.id);
    const targets = catalog.map((command) => command.id).filter((id) => id.startsWith("settings.") && id !== "settings.open");

    expect(targets.length).toBeGreaterThan(0);
    for (const id of targets) {
      expect(pageIds, `command "${id}" opens a page that is not registered`).toContain(id.slice("settings.".length));
    }
  });
});
