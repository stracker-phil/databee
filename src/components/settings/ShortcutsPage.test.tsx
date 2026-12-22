import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api, type Keybindings } from "../../api";
import { installCommands } from "../../commands";
import { useStore } from "../../state/store";
import { connectedStore } from "../../test/fixtures";
import { renderWithHosts } from "../../test/render";
import { ShortcutsPage } from "./ShortcutsPage";

const mocked = vi.mocked(api, true);

const rowElement = (title: string) => screen.getByText(title).closest("[data-anchor]") as HTMLElement;
const row = (title: string) => within(rowElement(title));
const recorder = (title: string) => row(title).getByRole("button", { name: /Record shortcut|Press the new shortcut/ });
const record = async (title: string, keys: string) => {
  await userEvent.click(recorder(title));
  await userEvent.keyboard(keys);
};
const freeKey = "{Control>}{Alt>}j{/Alt}{/Control}";
const stored = (keybindings: Keybindings) => act(() => useStore.setState({ keybindings }));

describe("ShortcutsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.checkShortcut.mockResolvedValue(null);
    mocked.editKeybinding.mockResolvedValue({});
    connectedStore();
    useStore.setState({ keybindings: {} });
    installCommands();
    renderWithHosts(<ShortcutsPage />);
  });

  describe("grouping", () => {
    it("lists the scopes under headings in the order of where their keys work", () => {
      const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
      expect(headings.slice(0, 5)).toEqual(["Everywhere", "With a database open", "In a table tab", "In the SQL editor", "In an object tab"]);
    });

    it.each([
      ["Zoom in", "Everywhere"],
      ["Filter tables", "With a database open"],
      ["Value filter (WHERE)", "In a table tab"],
      ["Run statement at cursor", "In the SQL editor"],
      ["Show Document", "In an object tab"],
    ])("shows %s under %s", (title, heading) => {
      expect(within(screen.getByRole("region", { name: heading })).getByText(title)).toBeInTheDocument();
    });

    it("anchors each row by its command id", () => {
      expect(rowElement("Command palette")).toHaveAttribute("data-anchor", "shortcut:palette.open");
      expect(rowElement("Zoom in")).toHaveAttribute("data-anchor", "shortcut:view.zoomIn");
    });

    it("shows each command's default shortcut", () => {
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
    });
  });

  describe("recording", () => {
    it("sets a recorded free key under the command id and shows what Rust returns", async () => {
      mocked.editKeybinding.mockResolvedValueOnce({ "palette.open": "Ctrl+Alt+J" });
      await record("Command palette", freeKey);
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "set", command: "palette.open", binding: "Ctrl+Alt+J", takenFrom: [] });
      expect(recorder("Command palette")).toHaveTextContent("⌃⌥J");
    });

    it("takes over overrides Rust returns beyond the edited command", async () => {
      mocked.editKeybinding.mockResolvedValueOnce({ "palette.open": "Ctrl+Alt+J", "view.zoomIn": null });
      await record("Command palette", freeKey);
      expect(recorder("Zoom in")).toHaveTextContent("None");
    });

    it("keeps the shortcut when Escape cancels the recording", async () => {
      await record("Command palette", "{Escape}");
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
      expect(mocked.editKeybinding).not.toHaveBeenCalled();
    });

    it("resets the command when its own default key is recorded again", async () => {
      stored({ "palette.open": "Ctrl+Alt+J" });
      await record("Command palette", "{Meta>}k{/Meta}");
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "reset", command: "palette.open", takenFrom: [] });
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
    });

    it("rests the menu's keys while recording and wakes them when it ends", async () => {
      await userEvent.click(recorder("Command palette"));
      expect(mocked.pauseMenuKeys).toHaveBeenLastCalledWith(true);
      await userEvent.keyboard("{Escape}");
      expect(mocked.pauseMenuKeys).toHaveBeenLastCalledWith(false);
    });
  });

  describe("remove and reset", () => {
    it("clears the command's shortcut when it is removed", async () => {
      mocked.editKeybinding.mockResolvedValueOnce({ "palette.open": null });
      await userEvent.click(screen.getByRole("button", { name: "Remove shortcut for Command palette" }));
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "clear", command: "palette.open" });
      expect(recorder("Command palette")).toHaveTextContent("None");
    });

    it("offers no reset while the key is the default", () => {
      expect(screen.queryByRole("button", { name: "Reset Command palette" })).not.toBeInTheDocument();
    });

    it.each([
      ["rebound", "Ctrl+Alt+J"],
      ["removed", null],
    ])("restores the default of a %s shortcut through Reset", async (_case, binding) => {
      stored({ "palette.open": binding });
      await userEvent.click(screen.getByRole("button", { name: "Reset Command palette" }));
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "reset", command: "palette.open", takenFrom: [] });
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
      expect(screen.queryByRole("button", { name: "Reset Command palette" })).not.toBeInTheDocument();
    });

    it("asks before Reset takes the default key back and names the command that loses it", async () => {
      stored({ "palette.open": null, "view.zoomIn": "Mod+K" });
      await userEvent.click(screen.getByRole("button", { name: "Reset Command palette" }));
      await screen.findByRole("alertdialog", { name: "⌘K is used by “Zoom in”" });
      expect(mocked.editKeybinding).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Reassign" }));
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "reset", command: "palette.open", takenFrom: ["view.zoomIn"] });
    });
  });

  describe("a key another command holds", () => {
    const takeZoomInKey = () => record("Zoom in", "{Meta>}k{/Meta}");

    it("asks before taking the key, naming the command that has it", async () => {
      await takeZoomInKey();
      const dialog = await screen.findByRole("alertdialog", { name: "⌘K is used by “Command palette”" });
      expect(dialog).toHaveTextContent("Reassign it to “Zoom in”? “Command palette” will have no shortcut.");
      expect(mocked.editKeybinding).not.toHaveBeenCalled();
    });

    it("saves nothing on Cancel and keeps both shortcuts", async () => {
      await takeZoomInKey();
      await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(mocked.editKeybinding).not.toHaveBeenCalled();
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
      expect(recorder("Zoom in")).toHaveTextContent("⌘=");
    });

    it("sets the new key and names the holder in the same edit on Reassign", async () => {
      mocked.editKeybinding.mockResolvedValueOnce({ "palette.open": null, "view.zoomIn": "Mod+K" });
      await takeZoomInKey();
      await userEvent.click(await screen.findByRole("button", { name: "Reassign" }));
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "set", command: "view.zoomIn", binding: "Mod+K", takenFrom: ["palette.open"] });
      expect(recorder("Zoom in")).toHaveTextContent("⌘K");
      expect(recorder("Command palette")).toHaveTextContent("None");
    });
  });

  describe("a key the menu refuses", () => {
    const reason = "⌘Q belongs to Quit DataBee in the menu.";

    it("shows the reason on the row and saves nothing", async () => {
      mocked.checkShortcut.mockResolvedValueOnce(reason);
      await record("Command palette", "{Meta>}q{/Meta}");
      expect(await row("Command palette").findByRole("alert")).toHaveTextContent(reason);
      expect(mocked.editKeybinding).not.toHaveBeenCalled();
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
    });

    it("says the shortcut could not be checked and saves nothing when the check fails", async () => {
      mocked.checkShortcut.mockRejectedValueOnce({ kind: "io", message: "no menu", code: null });
      await record("Command palette", freeKey);
      expect(await row("Command palette").findByRole("alert")).toHaveTextContent("Could not check this shortcut.");
      expect(mocked.editKeybinding).not.toHaveBeenCalled();
      expect(recorder("Command palette")).toHaveTextContent("⌘K");
    });

    it("asks with the command id and the recorded key", async () => {
      await record("Command palette", freeKey);
      expect(mocked.checkShortcut).toHaveBeenCalledWith("palette.open", "Ctrl+Alt+J");
    });

    it("clears the reason once a later key is accepted", async () => {
      mocked.checkShortcut.mockResolvedValueOnce(reason);
      await record("Command palette", "{Meta>}q{/Meta}");
      await row("Command palette").findByRole("alert");
      await record("Command palette", freeKey);
      await waitFor(() => expect(row("Command palette").queryByRole("alert")).not.toBeInTheDocument());
      expect(mocked.editKeybinding).toHaveBeenLastCalledWith({ action: "set", command: "palette.open", binding: "Ctrl+Alt+J", takenFrom: [] });
    });
  });

  describe("filter", () => {
    const filter = () => screen.getByRole("searchbox", { name: "Search shortcuts" });

    it("narrows the rows by title", async () => {
      await userEvent.type(filter(), "Zoom in");
      expect(screen.getByText("Zoom in")).toBeInTheDocument();
      expect(screen.queryByText("Command palette")).not.toBeInTheDocument();
    });

    it("narrows the rows by their group's title and keeps the group", async () => {
      await userEvent.type(filter(), "SQL editor");
      expect(within(screen.getByRole("region", { name: "In the SQL editor" })).getByText("Run statement at cursor")).toBeInTheDocument();
      expect(screen.queryByText("Command palette")).not.toBeInTheDocument();
    });

    it("keeps the groups in their order while filtering", async () => {
      await userEvent.type(filter(), "tab");
      const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
      const order = ["Everywhere", "With a database open", "In a table tab", "In the SQL editor", "In an object tab"];
      expect(headings).toEqual(order.filter((title) => headings.includes(title)));
    });

    it("says so when no command matches", async () => {
      await userEvent.type(filter(), "qqzzxx");
      expect(screen.getByRole("status")).toHaveTextContent("No matching commands.");
      expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    });
  });
});
