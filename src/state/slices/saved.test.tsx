import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toasts } from "@burrow/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api, type SavedEntry } from "../../api";
import { connectedStore, queryTab, session } from "../../test/fixtures";
import { renderWithHosts } from "../../test/render";
import { selectActiveTab, useStore, type QueryTab } from "../store";

const mocked = vi.mocked(api, true);
const store = () => useStore.getState();
const queryTabs = () => store().tabs.filter((t): t is QueryTab => t.kind === "query");

const failed: SavedEntry = { id: "failed-orders", title: "Failed orders", sql: "SELECT * FROM wp_wc_orders", pin: null, origin: { kind: "project" }, readOnly: false };
const carts: SavedEntry = { id: "abandoned-carts", title: "Abandoned carts", sql: "SELECT * FROM wp_woocommerce_sessions", pin: null, origin: { kind: "preset", preset: "woocommerce" }, readOnly: true };
const savedRef = (entry: SavedEntry) => ({ id: entry.id, origin: entry.origin, database: "db", pin: entry.pin });

describe("saved queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab({ sql: "SELECT 1" })] });
  });

  describe("openSavedQuery", () => {
    it("activates the tab of an editable query that is already open without opening or running another", async () => {
      await act(async () => store().openSavedQuery("s1", "db", failed));
      await vi.waitFor(() => expect(mocked.execute).toHaveBeenCalledTimes(1));
      store().activateTab("q1");
      vi.clearAllMocks();

      await act(async () => store().openSavedQuery("s1", "db", failed));

      expect(queryTabs()).toHaveLength(2);
      expect(selectActiveTab(store())).toMatchObject({ title: "Failed orders", saved: { id: "failed-orders" } });
      expect(mocked.execute).not.toHaveBeenCalled();
    });

    it("opens a preset query as a new unsaved copy every time", async () => {
      await act(async () => store().openSavedQuery("s1", "db", carts));
      await act(async () => store().openSavedQuery("s1", "db", carts));
      expect(queryTabs().filter((t) => t.title === "copy of Abandoned carts")).toHaveLength(2);
    });
  });

  describe("saveQueryTab", () => {
    it("asks to write a query first when the SQL is blank", () => {
      connectedStore({ tabs: [queryTab({ sql: "  \n" })] });
      render(<Toasts />);
      act(() => store().saveQueryTab("q1"));
      expect(screen.getByText("Write a query first, then save it")).toBeInTheDocument();
      expect(store().dialog).toBeNull();
    });

    it("asks to choose a database first when the session has none", () => {
      connectedStore({ tabs: [queryTab({ sql: "SELECT 1" })] });
      useStore.setState({ sessions: [{ ...session, database: null }] });
      render(<Toasts />);
      act(() => store().saveQueryTab("q1"));
      expect(screen.getByText("Choose a database first: saved queries belong to one")).toBeInTheDocument();
      expect(store().dialog).toBeNull();
    });

    it("asks for a title, starting with the tab title, when the query was never saved", async () => {
      renderWithHosts(<></>);
      act(() => store().saveQueryTab("q1"));
      expect(await screen.findByRole("textbox", { name: "Save query as" })).toHaveValue("Query 1");
    });
  });

  describe("pinQueryTab", () => {
    it.each([
      ["was never saved", undefined],
      ["comes from a preset", savedRef(carts)],
    ])("asks to save first when the query %s", (_name, saved) => {
      connectedStore({ tabs: [queryTab({ sql: "SELECT 1", saved })] });
      render(<Toasts />);
      act(() => store().pinQueryTab("q1"));
      expect(screen.getByText("Save the query first, then pin it")).toBeInTheDocument();
      expect(store().dialog).toBeNull();
    });

    it("opens the pin dialog for a saved query", () => {
      connectedStore({ tabs: [queryTab({ sql: "SELECT 1", saved: savedRef(failed) })] });
      act(() => store().pinQueryTab("q1"));
      expect(store().dialog).toMatchObject({ type: "pin" });
    });
  });

  describe("copyPresetQuery", () => {
    it("reports the failure and keeps the preset origin", async () => {
      mocked.copyPresetQueryToProject.mockRejectedValue({ kind: "invalid_input", message: "No such query", code: null });
      connectedStore({ tabs: [queryTab({ sql: carts.sql, saved: savedRef(carts) })] });
      render(<Toasts />);
      await act(() => store().copyPresetQuery("q1"));
      expect(await screen.findByText("Could not copy the query to the project: No such query")).toBeInTheDocument();
      expect(queryTabs()[0].saved?.origin).toEqual({ kind: "preset", preset: "woocommerce" });
    });
  });

  describe("deleteSavedQuery", () => {
    const global: SavedEntry = { ...failed, id: "every-site", title: "Every site", origin: { kind: "global" } };
    const openTab = (entry: SavedEntry, title = entry.title) => {
      connectedStore({ tabs: [queryTab({ sql: entry.sql, title, saved: savedRef(entry) })] });
      renderWithHosts(<Toasts />);
    };
    const ask = async () => {
      let done!: Promise<void>;
      act(() => void (done = store().deleteSavedQuery("q1")));
      return { dialog: await screen.findByRole("alertdialog"), done };
    };

    it("removes the query after confirming, keeps the tab open with its SQL and title, and toasts", async () => {
      openTab(failed);
      const { dialog, done } = await ask();
      expect(dialog).toHaveTextContent("Delete “Failed orders”?");
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      await act(() => done);

      expect(mocked.removeSavedQuery).toHaveBeenCalledWith("s1", "db", "failed-orders");
      expect(queryTabs()[0]).toMatchObject({ title: "Failed orders", sql: failed.sql });
      expect(queryTabs()[0].saved).toBeUndefined();
      expect(await screen.findByText("Deleted Failed orders")).toBeInTheDocument();
    });

    it("reloads the saved queries of the database", async () => {
      mocked.savedQueries.mockResolvedValue([]);
      openTab(failed);
      const { dialog, done } = await ask();
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      await act(() => done);
      await vi.waitFor(() => expect(mocked.savedQueries).toHaveBeenCalledWith("s1", "db"));
    });

    it("reloads the readout of the database when it is loaded", async () => {
      openTab(failed);
      useStore.setState({ readouts: { "s1/db": { version: 0, readout: null, error: null } } });
      const { dialog, done } = await ask();
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      await act(() => done);
      await vi.waitFor(() => expect(mocked.readout).toHaveBeenCalledWith("s1", "db"));
    });

    it("leaves the readout alone when it was never loaded", async () => {
      openTab(failed);
      const { dialog, done } = await ask();
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      await act(() => done);
      expect(mocked.readout).not.toHaveBeenCalled();
    });

    it.each([
      ["a global query", global, "every project"],
      ["a project query", failed, "the project of db"],
    ])("names where %s is stored in the question", async (_name, entry, where) => {
      openTab(entry);
      const { dialog } = await ask();
      expect(dialog).toHaveTextContent(where);
    });

    it("changes nothing when the question is cancelled", async () => {
      openTab(failed);
      const { dialog, done } = await ask();
      await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await act(() => done);

      expect(mocked.removeSavedQuery).not.toHaveBeenCalled();
      expect(queryTabs()[0].saved).toMatchObject({ id: "failed-orders" });
    });

    it("reports the failure and keeps the saved origin", async () => {
      mocked.removeSavedQuery.mockRejectedValue({ kind: "invalid_input", message: "Project file is locked", code: null });
      openTab(failed);
      const { dialog, done } = await ask();
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      await act(() => done);

      expect(await screen.findByText("Could not delete the query: Project file is locked")).toBeInTheDocument();
      expect(queryTabs()[0].saved).toMatchObject({ id: "failed-orders" });
    });

    it.each([
      ["a preset query", savedRef(carts)],
      ["an unsaved query", undefined],
    ])("does nothing for %s", async (_name, saved) => {
      connectedStore({ tabs: [queryTab({ sql: "SELECT 1", saved })] });
      renderWithHosts(<Toasts />);
      await act(() => store().deleteSavedQuery("q1"));
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(mocked.removeSavedQuery).not.toHaveBeenCalled();
    });
  });

  describe("loadSavedQueries", () => {
    it("reports the failure and resolves to an empty list", async () => {
      mocked.savedQueries.mockRejectedValue({ kind: "invalid_input", message: "No project", code: null });
      render(<Toasts />);
      let entries: SavedEntry[] | undefined;
      await act(async () => {
        entries = await store().loadSavedQueries("s1", "db");
      });
      expect(entries).toEqual([]);
      expect(screen.getByText("Could not load saved queries: No project")).toBeInTheDocument();
    });
  });
});
