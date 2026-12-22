import { choosePopUp } from "@burrow/ui/testing";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Blocks } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api, TEXT_SIZES } from "../../api";
import { installCommands } from "../../commands";
import { registerSettingsPage, type RegisteredSettingsPage } from "../../registry/settingsPages";
import { resetStore, useStore } from "../../state/store";
import { apiEvents } from "../../test/apiMock";
import { connectedStore, settings } from "../../test/fixtures";
import { renderWithHosts as render } from "../../test/render";
import { SettingsWindow } from "./SettingsWindow";

const mocked = vi.mocked(api, true);
const scrollIntoView = vi.fn();

/** The window as Rust opens it: at the page or row id in `?page=`. */
function renderWindow(initial?: string) {
  window.history.replaceState({}, "", initial ? `/?page=${initial}` : "/");
  render(<SettingsWindow />);
}

const nav = () => screen.getByRole("navigation", { name: "Settings pages" });
const search = () => screen.getByLabelText("Search Settings");
const goTo = (page: string) => userEvent.click(within(nav()).getByRole("button", { name: page }));
const rowOf = (label: string) => screen.getByLabelText(label).closest("[data-anchor]")!;
const refusal = (message: string) => ({ kind: "invalid", message, code: null, account: null });

describe("SettingsWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = scrollIntoView;
    resetStore({ settings: settings() });
  });

  afterEach(() => window.history.replaceState({}, "", "/"));

  describe("pages", () => {
    it("opens on the first page by default", () => {
      renderWindow();
      expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
      expect(within(nav()).getByRole("button", { name: "Appearance" })).toHaveAttribute("aria-current", "page");
    });

    it("opens on the page it is given", () => {
      renderWindow("status");
      expect(screen.getByRole("heading", { name: "Status" })).toBeInTheDocument();
      expect(within(nav()).getByRole("button", { name: "Status" })).toHaveAttribute("aria-current", "page");
      expect(within(nav()).getByRole("button", { name: "Appearance" })).not.toHaveAttribute("aria-current");
    });

    it("opens on the first page when the page is unknown", () => {
      renderWindow("no-such-page");
      expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    });

    it("renders nothing until the settings are loaded", () => {
      resetStore();
      renderWindow();
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    });

    it("lists the pages under their group headings", () => {
      renderWindow();
      expect(within(within(nav()).getByRole("group", { name: "Database" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Queries", "Display", "Connections"]);
    });

    it("follows open_settings while it is open", () => {
      renderWindow();
      act(() => apiEvents.emit("open_settings", "queries"));
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
    });

    it("shows the page a nav click picks", async () => {
      renderWindow();
      await goTo("Queries");
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("switch", { name: "Confirm destructive statements" }));
      expect(mocked.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ confirmDestructive: !settings().confirmDestructive }));
    });
  });

  describe("search", () => {
    it("replaces the page list with a Results group of the matching pages and rows", async () => {
      renderWindow();
      await userEvent.type(search(), "queries");
      const results = within(nav()).getByRole("group", { name: "Results" });
      expect(within(results).getByRole("button", { name: "Queries" })).toBeInTheDocument();
      expect(within(nav()).queryByRole("group", { name: "Interface" })).not.toBeInTheDocument();
      expect(within(nav()).queryByRole("button", { name: "Display" })).not.toBeInTheDocument();
    });

    it("says No Results when nothing matches", async () => {
      renderWindow();
      await userEvent.type(search(), "zzzz");
      expect(screen.getByText("No Results")).toBeInTheDocument();
      expect(within(nav()).queryByRole("button")).not.toBeInTheDocument();
    });

    it("opens the first hit on Enter", async () => {
      renderWindow();
      await userEvent.type(search(), "queries{Enter}");
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
    });

    it("opens the page of the first hit's row on Enter and washes the row", async () => {
      renderWindow();
      await userEvent.type(search(), "row limit{Enter}");
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
      expect(rowOf("Row limit")).toHaveAttribute("data-found");
    });

    it("opens no hit on an Enter that confirms an input method's composition", async () => {
      renderWindow();
      await userEvent.type(search(), "queries");
      fireEvent.keyDown(search(), { key: "Enter", isComposing: true });
      expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    });

    it("opens the page of a clicked row hit and washes the row", async () => {
      renderWindow("queries");
      await userEvent.type(search(), "dark scheme");
      await userEvent.click(within(nav()).getByRole("button", { name: "Dark scheme, Appearance" }));
      expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
      const row = rowOf("Dark scheme");
      expect(row).toHaveAttribute("data-found");
      expect(scrollIntoView.mock.contexts).toContain(row);
    });

    it("washes the row again when the same hit is picked twice", async () => {
      renderWindow();
      await userEvent.type(search(), "dark scheme");
      const hit = () => within(nav()).getByRole("button", { name: "Dark scheme, Appearance" });
      await userEvent.click(hit());
      const row = rowOf("Dark scheme");
      expect(row).toHaveAttribute("data-found");
      row.removeAttribute("data-found");
      await userEvent.click(hit());
      expect(row).toHaveAttribute("data-found");
    });

    it("clears the search on a first Escape and brings the page list back", async () => {
      renderWindow();
      await userEvent.type(search(), "dark");
      await userEvent.keyboard("{Escape}");
      expect(search()).toHaveValue("");
      expect(within(nav()).getByRole("group", { name: "Interface" })).toBeInTheDocument();
    });
  });

  describe("opening at an id", () => {
    it("opens the page that holds a row id and scrolls the row into view", () => {
      renderWindow("queries-row-limit");
      expect(screen.getByRole("heading", { name: "Queries" })).toBeInTheDocument();
      expect(within(nav()).getByRole("button", { name: "Queries" })).toHaveAttribute("aria-current", "page");
      expect(scrollIntoView.mock.contexts).toContain(rowOf("Row limit"));
      expect(rowOf("Row limit")).toHaveAttribute("data-found");
    });

    it("washes a group when its id is given", () => {
      renderWindow("appearance-layout");
      expect(screen.getByRole("region", { name: "Layout" })).toHaveAttribute("data-found");
    });

    it("does not scroll when a page id is given", () => {
      renderWindow("queries");
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  describe("settings", () => {
    it("applies changes immediately, committing text fields on blur", async () => {
      renderWindow();
      await userEvent.click(within(screen.getByRole("radiogroup", { name: "Theme" })).getByRole("radio", { name: "Dark" }));
      expect(mocked.updateSettings).toHaveBeenLastCalledWith({ theme: "dark" });
      await goTo("Display");
      const nullLabel = screen.getByLabelText("NULL label");
      await userEvent.clear(nullLabel);
      await userEvent.type(nullLabel, "∅");
      expect(nullLabel).toHaveValue("∅");
      expect(mocked.updateSettings).not.toHaveBeenCalledWith(expect.objectContaining({ nullLabel: "∅" }));
      await userEvent.tab();
      expect(mocked.updateSettings).toHaveBeenLastCalledWith({ nullLabel: "∅" });
      expect(nullLabel).toHaveValue("∅");
      await goTo("Appearance");
      expect(within(screen.getByRole("radiogroup", { name: "Theme" })).getByRole("radio", { name: "Dark" })).toBeChecked();
    });

    it("sends only the changed field, so a stale copy of the page cannot revert another one", async () => {
      resetStore({ settings: settings({ nullLabel: "nothing", maxPanes: 2 }) });
      renderWindow();
      await userEvent.click(within(screen.getByRole("radiogroup", { name: "Panes side by side" })).getByRole("radio", { name: "3" }));
      expect(mocked.updateSettings).toHaveBeenLastCalledWith({ maxPanes: 3 });
    });

    it("saves quietly, without a Settings saved toast", async () => {
      renderWindow();
      await userEvent.click(within(screen.getByRole("radiogroup", { name: "Theme" })).getByRole("radio", { name: "Dark" }));
      expect(mocked.updateSettings).toHaveBeenCalled();
      expect(screen.queryByText("Settings saved")).not.toBeInTheDocument();
    });

    it("turns the table live check off and on from the Queries page", async () => {
      renderWindow("queries");
      const toggle = screen.getByRole("switch", { name: "Live check in table tabs" });
      expect(toggle).toBeChecked();
      await userEvent.click(toggle);
      expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ tableLiveCheck: false }));
      expect(toggle).not.toBeChecked();
      await userEvent.click(toggle);
      expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ tableLiveCheck: true }));
    });

    describe("text fields", () => {
      it("keep a value Rust refuses, with Rust's message below, and send nothing else", async () => {
        mocked.updateSettings.mockRejectedValueOnce(refusal("The label is too long."));
        renderWindow("display");
        const nullLabel = screen.getByLabelText("NULL label");
        await userEvent.clear(nullLabel);
        await userEvent.type(nullLabel, "far too long{Enter}");
        expect(await screen.findByRole("alert")).toHaveTextContent("The label is too long.");
        expect(nullLabel).toHaveValue("far too long");
        expect(useStore.getState().settings?.nullLabel).toBe(settings().nullLabel);
      });

      it("bring the saved value back on Escape and drop the message", async () => {
        mocked.updateSettings.mockRejectedValueOnce(refusal("The label is too long."));
        renderWindow("display");
        const nullLabel = screen.getByLabelText("NULL label");
        await userEvent.clear(nullLabel);
        await userEvent.type(nullLabel, "far too long{Enter}");
        await screen.findByRole("alert");
        await userEvent.keyboard("{Escape}");
        expect(nullLabel).toHaveValue(settings().nullLabel);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });

      it("save a typed mono font on Enter", async () => {
        renderWindow();
        await userEvent.type(screen.getByLabelText("Mono font"), "Fira Code{Enter}");
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ fontMono: "Fira Code" }));
      });

      it("save null when the mono font is emptied", async () => {
        resetStore({ settings: settings({ fontMono: "Fira Code" }) });
        renderWindow();
        await userEvent.clear(screen.getByLabelText("Mono font"));
        await userEvent.keyboard("{Enter}");
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ fontMono: null }));
      });
    });

    describe("number fields", () => {
      it("commit a typed size on blur, not per keystroke", async () => {
        renderWindow();
        const uiSize = screen.getByLabelText("UI size");
        await userEvent.clear(uiSize);
        await userEvent.type(uiSize, "16");
        expect(mocked.updateSettings).not.toHaveBeenCalled();
        await userEvent.tab();
        expect(mocked.updateSettings).not.toHaveBeenCalledWith(expect.objectContaining({ uiFontSize: 1 }));
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ uiFontSize: 16 }));
        expect(uiSize).toHaveValue(16);
      });

      it.each([
        ["on blur", "{Tab}"],
        ["on Enter", "{Enter}"],
      ])("commit a typed six-digit value without partials %s", async (_when, key) => {
        renderWindow("queries");
        const rowLimit = screen.getByLabelText("Row limit");
        await userEvent.clear(rowLimit);
        await userEvent.type(rowLimit, `100000${key}`);
        for (const partial of [1, 10, 100, 1000, 10000]) {
          expect(mocked.updateSettings).not.toHaveBeenCalledWith(expect.objectContaining({ rowLimit: partial }));
        }
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ rowLimit: 100000 }));
      });

      it.each([
        ["the default key", {}, "How often a live object reads its row again (W)."],
        ["the rebound key", { "object.live": "Mod+Shift+L" }, "How often a live object reads its row again (⇧⌘L)."],
        ["no key when unbound", { "object.live": null }, "How often a live object reads its row again."],
      ])("name %s of the live command beside the live interval", (_case, keybindings, description) => {
        installCommands();
        renderWindow("queries");
        act(() => useStore.setState({ keybindings }));
        expect(screen.getByText(description)).toBeInTheDocument();
      });

      it.each([
        ["the rebound keys", { "view.zoomIn": "Mod+Shift+I", "view.zoomOut": "Mod+Shift+O" }, "Table cells, document values and the SQL editor. ⇧⌘I / ⇧⌘O zoom both."],
        ["no keys when both are unbound", { "view.zoomIn": null, "view.zoomOut": null }, "Table cells, document values and the SQL editor."],
      ])("name %s of the zoom commands beside the data size", (_case, keybindings, description) => {
        installCommands();
        renderWindow();
        act(() => useStore.setState({ keybindings }));
        expect(screen.getByText(description)).toBeInTheDocument();
      });

      it("save the live interval from the Queries page", async () => {
        renderWindow("queries");
        const interval = screen.getByLabelText("Live interval");
        expect(interval).toHaveValue(2);
        await userEvent.clear(interval);
        await userEvent.type(interval, "5{Tab}");
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ liveIntervalSecs: 5 }));
      });

      it("show the range and never send an out-of-range value to Rust", async () => {
        renderWindow();
        const uiSize = screen.getByLabelText("UI size");
        await userEvent.clear(uiSize);
        await userEvent.type(uiSize, "99{Enter}");
        expect(await screen.findByRole("alert")).toHaveTextContent(`Enter a whole number from ${TEXT_SIZES.ui.min} to ${TEXT_SIZES.ui.max}.`);
        expect(mocked.updateSettings).not.toHaveBeenCalled();
        await userEvent.keyboard("{Escape}");
        expect(uiSize).toHaveValue(settings().uiFontSize);
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });

      it("keep a number Rust refuses, with Rust's message below", async () => {
        mocked.updateSettings.mockRejectedValueOnce(refusal("Port 80 needs more rights."));
        renderWindow("connections");
        const port = screen.getByLabelText("Default port");
        await userEvent.clear(port);
        await userEvent.type(port, "80{Enter}");
        expect(await screen.findByRole("alert")).toHaveTextContent("Port 80 needs more rights.");
        expect(port).toHaveValue(80);
      });

      it("commit a spinner step after a short pause", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          renderWindow();
          fireEvent.change(screen.getByLabelText("UI size"), { target: { value: "14" } });
          expect(mocked.updateSettings).not.toHaveBeenCalled();
          await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
          });
          expect(mocked.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ uiFontSize: 14 }));
        } finally {
          vi.useRealTimers();
        }
      });
    });
  });

  describe("Appearance page", () => {
    describe("theme", () => {
      it.each([
        ["Automatic", "system", "dark"],
        ["Light", "light", "dark"],
        ["Dark", "dark", "light"],
      ])("saves %s as the theme %s", async (name, theme, current) => {
        resetStore({ settings: settings({ theme: current as "light" | "dark" }) });
        renderWindow();
        await userEvent.click(within(screen.getByRole("radiogroup", { name: "Theme" })).getByRole("radio", { name }));
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ theme }));
      });
    });

    describe("accent", () => {
      it("saves the picked hue", async () => {
        renderWindow();
        await userEvent.click(within(screen.getByRole("radiogroup", { name: "Accent" })).getByRole("radio", { name: "Gold" }));
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ accent: "gold" }));
      });

      it("offers no System swatch", () => {
        renderWindow();
        expect(within(screen.getByRole("radiogroup", { name: "Accent" })).queryByRole("radio", { name: "System" })).not.toBeInTheDocument();
      });

      describe("override note", () => {
        beforeEach(() => connectedStore());

        it("says the open database uses its own accent", () => {
          useStore.setState({ accents: { "shop/db": "purple" } });
          renderWindow();
          expect(screen.getByText(/db uses its own: purple\./)).toBeInTheDocument();
        });

        it("only mentions the Project page when the open database has none", () => {
          renderWindow();
          expect(screen.getByText(/can override it on its Project page/)).toBeInTheDocument();
          expect(screen.queryByText(/uses its own/)).not.toBeInTheDocument();
        });
      });
    });

    describe("scheme pop-ups", () => {
      const openMenu = async (label: string) => {
        await userEvent.click(screen.getByLabelText(label));
        return screen.getByRole("menu", { name: label });
      };
      const captions = (menu: HTMLElement) => within(menu).getAllByRole("group").map((g) => g.getAttribute("aria-label"));
      const choices = (menu: HTMLElement, caption: string) =>
        within(within(menu).getByRole("group", { name: caption })).getAllByRole("menuitemradio").map((o) => o.textContent);

      it.each([
        ["Light scheme", ["Light", "Dark"]],
        ["Dark scheme", ["Dark", "Light"]],
      ])("lists the %s groups with the slot's own kind first", async (label, order) => {
        renderWindow();
        expect(captions(await openMenu(label))).toEqual(order);
      });

      it("lists the dark and light schemes in their groups", async () => {
        renderWindow();
        const menu = await openMenu("Dark scheme");
        expect(choices(menu, "Dark")).toEqual(["Ayu Mirage", "Monokai", "Nord", "Solarized Dark"]);
        expect(choices(menu, "Light")).toEqual(["Ayu Light", "Catppuccin Latte", "GitHub Light", "Solarized Light"]);
      });

      it("marks the saved scheme as the checked choice", async () => {
        renderWindow();
        const menu = await openMenu("Dark scheme");
        expect(within(menu).getByRole("menuitemradio", { name: "Ayu Mirage" })).toHaveAttribute("aria-checked", "true");
        expect(within(menu).getByRole("menuitemradio", { name: "Nord" })).toHaveAttribute("aria-checked", "false");
      });

      it.each([
        ["Light scheme", "Ayu Mirage", "lightScheme", "ayu-mirage"],
        ["Dark scheme", "Ayu Light", "darkScheme", "ayu-light"],
        ["Dark scheme", "Nord", "darkScheme", "nord"],
      ])("saves the %s selection %s", async (label, option, key, id) => {
        renderWindow();
        await choosePopUp(label, option);
        expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ [key]: id }));
      });
    });

    it("saves the row padding", async () => {
      renderWindow();
      await userEvent.click(within(screen.getByRole("radiogroup", { name: "Row padding" })).getByRole("radio", { name: "1" }));
      expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ rowPadding: 1 }));
    });

    it.each([1, 2, 3])("saves %i panes side by side", async (panes) => {
      resetStore({ settings: settings({ maxPanes: panes === 1 ? 2 : 1 }) });
      renderWindow();
      await userEvent.click(within(screen.getByRole("radiogroup", { name: "Panes side by side" })).getByRole("radio", { name: String(panes) }));
      expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ maxPanes: panes }));
    });

    it("marks the saved number of panes as pressed", () => {
      resetStore({ settings: settings({ maxPanes: 3 }) });
      renderWindow();
      const group = screen.getByRole("radiogroup", { name: "Panes side by side" });
      expect(within(group).getByRole("radio", { name: "3" })).toBeChecked();
      expect(within(group).getByRole("radio", { name: "2" })).not.toBeChecked();
    });
  });

  describe("registered pages", () => {
    const extra = (patch: Partial<RegisteredSettingsPage> & Pick<RegisteredSettingsPage, "id" | "title">): RegisteredSettingsPage => ({
      group: "Test Group",
      icon: <Blocks size="1rem" />,
      component: () => null,
      ...patch,
    });
    const body = (text: string) => () => <p>{text}</p>;

    it("lists a registered page in the nav under its group and renders its intro and body", async () => {
      registerSettingsPage(extra({ id: "test-extra", title: "Extra", intro: "Extra intro", component: body("Extra body") }));
      renderWindow();
      expect(within(nav()).getByRole("group", { name: "Test Group" })).toBeInTheDocument();
      await goTo("Extra");
      expect(screen.getByRole("heading", { name: "Extra" })).toBeInTheDocument();
      expect(screen.getByText("Extra intro")).toBeInTheDocument();
      expect(screen.getByText("Extra body")).toBeInTheDocument();
    });

    it("keeps one nav entry with the later definition when an id is registered twice", () => {
      registerSettingsPage(extra({ id: "test-twice", title: "Twice old", component: body("Old body") }));
      registerSettingsPage(extra({ id: "test-twice", title: "Twice new", component: body("New body") }));
      renderWindow("test-twice");
      expect(within(nav()).getAllByRole("button", { name: /^Twice/ })).toHaveLength(1);
      expect(within(nav()).getByRole("button", { name: "Twice new" })).toBeInTheDocument();
      expect(screen.getByText("New body")).toBeInTheDocument();
      expect(screen.queryByText("Old body")).not.toBeInTheDocument();
    });

    it("adds a page registered while the window is open", () => {
      renderWindow();
      expect(screen.queryByRole("button", { name: "Late" })).not.toBeInTheDocument();
      act(() => registerSettingsPage(extra({ id: "test-late", title: "Late", component: body("Late body") })));
      expect(screen.getByRole("button", { name: "Late" })).toBeInTheDocument();
    });

    it("finds a registered page's rows in the search", async () => {
      registerSettingsPage(extra({ id: "test-rows", title: "Rows page", rows: [{ id: "test-rows-zebra", title: "Zebra stripes" }], component: body("Rows body") }));
      renderWindow();
      await userEvent.type(search(), "zebra");
      await userEvent.click(within(nav()).getByRole("button", { name: "Zebra stripes, Rows page" }));
      expect(screen.getByRole("heading", { name: "Rows page" })).toBeInTheDocument();
    });
  });
});
