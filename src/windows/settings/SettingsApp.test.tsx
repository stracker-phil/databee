import { prompt } from "@burrow/ui";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api } from "../../api";
import { installCommands } from "../../commands";
import { resetStore } from "../../state/store";
import { apiEvents } from "../../test/apiMock";
import { settings } from "../../test/settings";
import { SettingsApp } from "./SettingsApp";

const mocked = vi.mocked(api, true);

async function renderApp(query = "") {
  window.history.replaceState({}, "", `/${query}`);
  render(<SettingsApp />);
  await screen.findByRole("navigation", { name: "Settings pages" });
}

describe("SettingsApp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
    mocked.getSettings.mockResolvedValue(settings());
  });

  afterEach(() => window.history.replaceState({}, "", "/"));

  describe("pages", () => {
    it("opens on the first page without a ?page=", async () => {
      await renderApp();
      expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    });

    it("opens on the page named by ?page=", async () => {
      await renderApp("?page=status");
      expect(screen.getByRole("heading", { name: "Status" })).toBeInTheDocument();
    });

    it("opens the page of the row named by ?page= and highlights the row", async () => {
      await renderApp("?page=queries-row-limit");
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
      expect(screen.getByLabelText("Row limit").closest("[data-anchor]")).toHaveAttribute("data-found");
    });

    it("opens the row Rust names in open_settings", async () => {
      await renderApp();
      apiEvents.emit("open_settings", "display-null-label");
      expect(screen.getByRole("heading", { name: "Display" })).toBeInTheDocument();
      expect(screen.getByLabelText("NULL label").closest("[data-anchor]")).toHaveAttribute("data-found");
    });

    it("switches page when Rust sends open_settings", async () => {
      await renderApp();
      apiEvents.emit("open_settings", "queries");
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
    });

    it("switches page when the user picks one in the nav", async () => {
      await renderApp();
      await userEvent.click(screen.getByRole("button", { name: "Display" }));
      expect(screen.getByRole("heading", { name: "Display" })).toBeInTheDocument();
    });
  });

  it("shows uncaught errors and prompts in this window", async () => {
    await renderApp();

    act(() => void window.dispatchEvent(new ErrorEvent("error", { message: "seed list unreadable" })));
    expect(await screen.findByRole("alert")).toHaveTextContent("seed list unreadable");

    act(() => void prompt({ title: "Rename the connection", action: "Rename" }));
    expect(await screen.findByRole("heading", { name: "Rename the connection" })).toBeInTheDocument();
  });

  describe("settings_changed", () => {
    it("reloads the settings and shows what another window saved", async () => {
      await renderApp("?page=display");
      expect(screen.getByLabelText("NULL label")).not.toHaveValue("∅");
      mocked.getSettings.mockResolvedValue(settings({ nullLabel: "∅" }));
      apiEvents.emit("settings_changed", undefined);
      await waitFor(() => expect(screen.getByLabelText("NULL label")).toHaveValue("∅"));
    });
  });

  describe("appearance", () => {
    it.each([
      ["dark", "ayu-mirage"],
      ["light", "ayu-light"],
    ] as const)("applies the %s theme of the saved settings to the page", async (theme, scheme) => {
      mocked.getSettings.mockResolvedValue(settings({ theme }));
      await renderApp();
      await waitFor(() => expect(document.documentElement.dataset.scheme).toBe(scheme));
    });

    it("applies an accent saved in the window", async () => {
      await renderApp();
      await userEvent.click(screen.getByRole("radio", { name: "Gold" }));
      await waitFor(() => expect(document.documentElement.dataset.accent).toBe("gold"));
    });
  });

  describe("keyboard", () => {
    it("hides the window on Escape outside a field", async () => {
      await renderApp();
      await userEvent.keyboard("{Escape}");
      expect(mocked.hideSettings).toHaveBeenCalled();
    });

    it("keeps the window on Escape inside the search field", async () => {
      await renderApp();
      await userEvent.click(screen.getByLabelText("Search Settings"));
      await userEvent.keyboard("{Escape}");
      expect(mocked.hideSettings).not.toHaveBeenCalled();
    });

    it("clears the search on Escape without hiding the window", async () => {
      await renderApp();
      await userEvent.type(screen.getByLabelText("Search Settings"), "dark{Escape}");
      expect(screen.getByLabelText("Search Settings")).toHaveValue("");
      expect(mocked.hideSettings).not.toHaveBeenCalled();
    });

    it("hides the window on ⌘W, also inside the search field", async () => {
      await renderApp();
      await userEvent.click(screen.getByLabelText("Search Settings"));
      await userEvent.keyboard("{Meta>}w{/Meta}");
      expect(mocked.hideSettings).toHaveBeenCalled();
    });

    it("keeps the window when Escape cancels a shortcut recording", async () => {
      installCommands();
      await renderApp("?page=shortcuts");
      const paletteRow = () => within(screen.getByText("Command palette").closest("[data-anchor]") as HTMLElement);
      await userEvent.click(paletteRow().getByRole("button", { name: "Record shortcut for Command palette" }));
      await userEvent.keyboard("{Escape}");
      expect(paletteRow().getByRole("button", { name: "Record shortcut for Command palette" })).toHaveTextContent("⌘K");
      expect(mocked.hideSettings).not.toHaveBeenCalled();
    });

    it("focuses the search field on ⌘F", async () => {
      await renderApp();
      expect(screen.getByLabelText("Search Settings")).not.toHaveFocus();
      await userEvent.keyboard("{Meta>}f{/Meta}");
      expect(screen.getByLabelText("Search Settings")).toHaveFocus();
    });
  });
});
