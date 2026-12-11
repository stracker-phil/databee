import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { installCommands } from "../commands";
import { useStore } from "../state/store";
import { connectedStore, session, tableTab } from "../test/fixtures";
import { rulesInfoOf, showTableIcons } from "../test/iconFixtures";
import { renderWithHosts as render } from "../test/render";
import { Sidebar } from "./Sidebar";

const mocked = vi.mocked(api, true);

describe("Sidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
  });

  it("lists tables of the current database and hides system databases", () => {
    render(<Sidebar />);
    const tree = screen.getByRole("tree");
    expect(within(tree).getByText("wp_options")).toBeInTheDocument();
    expect(within(tree).queryByText("mysql")).not.toBeInTheDocument();
  });

  it("captions the current database with its table count", () => {
    render(<Sidebar />);
    expect(screen.getByText("db · 3 tables")).toBeInTheDocument();
  });

  describe("table icons", () => {
    const entry = (name: string) => screen.getByText(name).closest<HTMLElement>("[role=treeitem]")!;

    it("draws the icon of a table before its name and the default table icon for a table without one", () => {
      showTableIcons({ wp_posts: "file-text" });
      render(<Sidebar />);
      expect(entry("wp_posts").querySelector("[data-icon=file-text]")).not.toBeNull();
      expect(entry("wp_options").querySelector("[data-icon=table]")).not.toBeNull();
    });

    it("loads the database's icons when they are not known yet", async () => {
      mocked.rulesInfo.mockResolvedValue(rulesInfoOf({ wp_options: "settings" }));
      render(<Sidebar />);
      await waitFor(() => expect(entry("wp_options").querySelector("[data-icon=settings]")).not.toBeNull());
      expect(mocked.rulesInfo).toHaveBeenCalledWith("s1", "db");
    });
  });

  it("shows the filter shortcut as a key cap", () => {
    installCommands();
    render(<Sidebar />);
    expect(screen.getByLabelText("Filter tables").closest("label")).toHaveTextContent("⇧⌘F");
  });

  it("marks the row of the active table tab as selected", () => {
    useStore.setState({ tabs: [tableTab()], activeTabId: "t1" });
    render(<Sidebar />);
    expect(screen.getByText("wp_posts").closest("[role=treeitem]")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("wp_options").closest("[role=treeitem]")).not.toHaveAttribute("aria-selected", "true");
  });

  describe("with a hovered table", () => {
    const entry = (name: string) => screen.getByText(name).closest("[role=treeitem]");

    it.each([false, true])("lights the entry when a row, value or link of that table is hovered (linked: %s)", (linked) => {
      useStore.setState({ hover: { src: null, table: "wp_posts", linked, sidebar: false } });
      render(<Sidebar />);
      expect(entry("wp_posts")).toHaveAttribute("data-lit");
      expect(entry("wp_options")).not.toHaveAttribute("data-lit");
    });

    it.each([false, true])("keeps the selected row selected while another row is lit (linked: %s)", (linked) => {
      useStore.setState({ tabs: [tableTab()], activeTabId: "t1", hover: { src: null, table: "wp_options", linked, sidebar: false } });
      render(<Sidebar />);
      expect(entry("wp_posts")).toHaveAttribute("aria-selected", "true");
      expect(entry("wp_posts")).not.toHaveAttribute("data-lit");
      expect(entry("wp_options")).toHaveAttribute("data-lit");
      expect(entry("wp_options")).not.toHaveAttribute("aria-selected", "true");
    });

    it.each([false, true])("marks the selected row as selected and lit at once when it is hovered (linked: %s)", (linked) => {
      useStore.setState({ tabs: [tableTab()], activeTabId: "t1", hover: { src: null, table: "wp_posts", linked, sidebar: false } });
      render(<Sidebar />);
      expect(entry("wp_posts")).toHaveAttribute("aria-selected", "true");
      expect(entry("wp_posts")).toHaveAttribute("data-lit");
    });
  });

  it("filters tables by name", async () => {
    render(<Sidebar />);
    await userEvent.type(screen.getByLabelText("Filter tables"), "post");
    expect(screen.getByText("wp_posts")).toBeInTheDocument();
    expect(screen.getByText("wp_postmeta")).toBeInTheDocument();
    expect(screen.queryByText("wp_options")).not.toBeInTheDocument();
  });

  describe("empty states", () => {
    it("offers to clear the filter when it matches no table, and shows the tables again with the field focused", async () => {
      render(<Sidebar />);
      const field = screen.getByLabelText("Filter tables");
      await userEvent.type(field, "zzz");
      expect(screen.getByText(/No matching tables/)).toBeInTheDocument();
      expect(screen.queryByText("wp_posts")).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Clear filter" }));
      expect(field).toHaveValue("");
      expect(field).toHaveFocus();
      expect(screen.getByText("wp_posts")).toBeInTheDocument();
      expect(screen.queryByText(/No matching tables/)).not.toBeInTheDocument();
    });

    it("says there are no tables, without a clear button, when the database is empty", () => {
      connectedStore({ tables: [] });
      render(<Sidebar />);
      expect(screen.getByText("No tables")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear filter" })).not.toBeInTheDocument();
    });
  });

  it("opens a table tab on click and reuses it on the next click", async () => {
    render(<Sidebar />);
    await userEvent.click(screen.getByText("wp_options"));
    await userEvent.click(screen.getByText("wp_options"));
    const tables = useStore.getState().tabs.filter((t) => t.kind === "table");
    expect(tables).toHaveLength(1);
    expect(useStore.getState().activeTabId).toBe(tables[0].id);
  });

  it("reuses one preview tab for single clicks and keeps pinned tabs", async () => {
    render(<Sidebar />);
    await userEvent.click(screen.getByText("wp_options"));
    await userEvent.click(screen.getByText("wp_posts"));
    let tables = useStore.getState().tabs.filter((t) => t.kind === "table");
    expect(tables.map((t) => t.kind === "table" && t.table)).toEqual(["wp_posts"]);
    expect(tables[0].kind === "table" && tables[0].preview).toBe(true);

    await userEvent.dblClick(screen.getByText("wp_posts"));
    await userEvent.click(screen.getByText("wp_options"));
    tables = useStore.getState().tabs.filter((t) => t.kind === "table");
    expect(tables.map((t) => t.kind === "table" && [t.table, !!t.preview])).toEqual([
      ["wp_posts", false],
      ["wp_options", true],
    ]);

    fireEvent.click(screen.getByText("wp_postmeta"), { metaKey: true });
    tables = useStore.getState().tabs.filter((t) => t.kind === "table");
    expect(tables.map((t) => t.kind === "table" && [t.table, !!t.preview])).toEqual([
      ["wp_posts", false],
      ["wp_options", true],
      ["wp_postmeta", false],
    ]);
  });

  it("opens a query tab with the SELECT that Rust builds from the table's context menu", async () => {
    mocked.tableSelectSql.mockResolvedValue("SELECT * FROM `db`.`wp_options` LIMIT 100;");
    render(<Sidebar />);
    fireEvent.contextMenu(screen.getByText("wp_options"));
    await userEvent.click(screen.getByRole("menuitem", { name: "New query: SELECT …" }));
    await waitFor(() => expect(useStore.getState().tabs.at(-1)).toMatchObject({ kind: "query", sql: "SELECT * FROM `db`.`wp_options` LIMIT 100;" }));
    expect(mocked.tableSelectSql).toHaveBeenCalledWith(session.id, "db", "wp_options");
  });

  it("shows query history for the server and reopens an entry", async () => {
    mocked.listHistory.mockResolvedValue([
      { account: "root@127.0.0.1:32768", database: "db", sql: "SELECT 42", truncated: false, executedAt: new Date().toISOString(), elapsedMs: 3, error: null },
    ]);
    render(<Sidebar />);
    await userEvent.click(screen.getByRole("button", { name: /History/ }));
    const entry = await screen.findByText("SELECT 42");
    expect(mocked.listHistory).toHaveBeenCalledWith("root@127.0.0.1:32768");
    await userEvent.dblClick(entry);
    const opened = useStore.getState().tabs.at(-1)!;
    expect(opened.kind === "query" && opened.sql).toBe("SELECT 42");
    expect(opened.sessionId).toBe(session.id);
  });
});
