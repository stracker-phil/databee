import { Toasts } from "@burrow/ui";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api, EMPTY_UI_STATE, type BrowsePage, type Cell, type TableProfile, type TableStructure, type ValueCount } from "../api";
import { installCommands } from "../commands";
import { useStore, type TableTab as TableTabState } from "../state/store";
import { browsePage, connectedStore, num, pendingChange, queryTab, resultSet, session, tableTab, text, value } from "../test/fixtures";
import { renderWithHosts as render } from "../test/render";
import { TableTab } from "./TableTab";

const mocked = vi.mocked(api, true);

const structure: TableStructure = {
  columns: [
    { name: "ID", columnType: "bigint unsigned", nullable: false, default: null, key: "PRI", extra: "auto_increment", comment: "", autoIncrement: true, generated: false },
    { name: "post_title", columnType: "text", nullable: false, default: null, key: "", extra: "", comment: "", autoIncrement: false, generated: false },
  ],
  indexes: [{ name: "PRIMARY", unique: true, columns: ["ID"] }],
  primaryKey: ["ID"],
  foreignKeys: [],
  ddl: "CREATE TABLE wp_posts (...)",
};

const tab: TableTabState = tableTab();

describe("TableTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
    installCommands();
    useStore.setState({ tabs: [tab], activeTabId: tab.id });
    mocked.describeTable.mockResolvedValue(structure);
    mocked.browseTable.mockResolvedValue(browsePage());
  });

  it("shows the filter shortcut as one labelled image with a cap per key", () => {
    render(<TableTab tab={tab} />);
    const field = screen.getByLabelText("WHERE filter").closest("label")!;
    const keys = within(field).getByRole("img", { name: "⌘F" });
    expect([...keys.querySelectorAll("kbd")].map((cap) => cap.textContent)).toEqual(["⌘", "F"]);
  });

  it("sends the primary key with the filter and shows the ID interpretation as a chip", async () => {
    mocked.browseTable.mockResolvedValue(browsePage({ filter: { kind: "ids", sql: "`ID` IN (3229, 3227)", label: "ID in (3229, 3227)" } }));
    const Live = () => <TableTab tab={useStore((s) => s.tabs[0]) as TableTabState} />;
    render(<Live />);
    const where = screen.getByLabelText("WHERE filter");
    await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ primaryKey: "ID" })));
    await userEvent.type(where, "3229, 3227{Enter}");
    await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ filter: "3229, 3227", primaryKey: "ID" })));
    const chip = await screen.findByRole("button", { name: /ID in \(3229, 3227\)/ });
    await userEvent.click(chip);
    expect(screen.getByText("`ID` IN (3229, 3227)")).toBeInTheDocument();
  });

  describe("filter mode", () => {
    const Live = () => <TableTab tab={useStore((s) => s.tabs[0]) as TableTabState} />;
    const smartToggle = () => screen.getByRole("button", { name: "Smart filter, switch to SQL" });
    const sqlToggle = () => screen.getByRole("button", { name: "SQL filter, switch to smart filter" });

    it("browses in smart mode by default and shows Smart in the field", async () => {
      render(<Live />);
      await screen.findByText("Hello world");
      expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ filterMode: "smart" }));
      expect(smartToggle()).toHaveTextContent("Smart");
    });

    it("browses in the mode the tab was opened with", async () => {
      useStore.setState({ tabs: [{ ...tab, filter: "post_type = 'page'", filterMode: "sql" }] });
      render(<Live />);
      await screen.findByText("Hello world");
      expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ filter: "post_type = 'page'", filterMode: "sql" }));
      expect(sqlToggle()).toHaveTextContent("SQL");
    });

    it("switches to SQL on click, browses again with the new mode and keeps the typed filter", async () => {
      render(<Live />);
      await screen.findByText("Hello world");
      await userEvent.type(screen.getByLabelText("WHERE filter"), "post_type = 'page'{Enter}");
      await userEvent.click(smartToggle());
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ filter: "post_type = 'page'", filterMode: "sql" })));
      expect(sqlToggle()).toBeInTheDocument();
      expect(screen.getByLabelText("WHERE filter")).toHaveValue("post_type = 'page'");
    });

    it("switches back to smart on a second click", async () => {
      useStore.setState({ tabs: [{ ...tab, filterMode: "sql" }] });
      render(<Live />);
      await screen.findByText("Hello world");
      await userEvent.click(sqlToggle());
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ filterMode: "smart" })));
      expect(smartToggle()).toBeInTheDocument();
    });

    it.each([
      ["smart mode with a primary key", "smart", /IDs: 3229, 3220-3229/],
      ["SQL mode", "sql", /^WHERE ….*post_type = 'page'/],
    ] as const)("shows the %s placeholder", async (_name, filterMode, expected) => {
      useStore.setState({ tabs: [{ ...tab, filterMode }] });
      render(<Live />);
      await screen.findByText("Hello world");
      expect(screen.getByLabelText("WHERE filter").getAttribute("placeholder")).toMatch(expected);
    });

    it("shows the plain text placeholder in smart mode for a table without a primary key", async () => {
      mocked.describeTable.mockResolvedValue({ ...structure, primaryKey: [], indexes: [] });
      render(<Live />);
      await screen.findByText("Hello world");
      const placeholder = screen.getByLabelText("WHERE filter").getAttribute("placeholder");
      expect(placeholder).toMatch(/^Text in any column/);
      expect(placeholder).not.toMatch(/IDs/);
    });

    it("shows a chip for a text search that reveals the SQL on click", async () => {
      mocked.browseTable.mockResolvedValue(browsePage({ filter: { kind: "text", sql: "`post_title` LIKE '%hello%'", label: "any column contains hello" } }));
      render(<Live />);
      const chip = await screen.findByRole("button", { name: /any column contains hello/ });
      await userEvent.click(chip);
      expect(screen.getByText("`post_title` LIKE '%hello%'")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: /post_title/ }));
      expect(screen.getByText("any column contains hello")).toBeInTheDocument();
    });
  });

  it("shows no chip for plain SQL filters", async () => {
    mocked.browseTable.mockResolvedValue(browsePage({ filter: { kind: "sql", sql: "post_type = 'page'", label: "post_type = 'page'" } }));
    render(<TableTab tab={tab} />);
    await screen.findByText("Hello world");
    expect(screen.queryByRole("button", { name: /ID in/ })).not.toBeInTheDocument();
  });

  it("persists column widths per connection and table after a resize", async () => {
    render(<TableTab tab={tab} />);
    await screen.findByText("Hello world");
    const handle = screen.getByRole("separator", { name: "Resize post_title" });
    fireEvent.mouseDown(handle, { clientX: 100 });
    fireEvent.mouseMove(window, { clientX: 160 });
    fireEvent.mouseUp(window);
    const saved = useStore.getState().uiState[session.identity]?.tables["db.wp_posts"]?.widths;
    expect(saved).toBeDefined();
    expect(saved.post_title).toBeGreaterThan(saved.ID);
    const header = screen.getByRole("columnheader", { name: /post_title/ });
    expect(header.style.width).toBe("var(--col-1)");
    await waitFor(() => expect(mocked.setUiState).toHaveBeenCalledWith(session.identity, expect.objectContaining({ tables: { "db.wp_posts": { widths: saved } } })), { timeout: 1500 });
  });

  it("applies saved widths and auto-fits on double-click", async () => {
    useStore.setState({ uiState: { [session.identity]: { ...EMPTY_UI_STATE, tables: { "db.wp_posts": { widths: { ID: 300, post_title: 90 } } } } } });
    render(<TableTab tab={tab} />);
    await screen.findByText("Hello world");
    const grid = screen.getByRole("grid");
    expect(grid.style.getPropertyValue("--col-0")).toBe("300px");
    fireEvent.doubleClick(screen.getByRole("separator", { name: "Resize ID" }));
    const fitted = parseFloat(grid.style.getPropertyValue("--col-0"));
    expect(fitted).toBeLessThan(300);
    expect(fitted).toBeGreaterThanOrEqual(39);
  });

  describe("opening", () => {
    it("describes the table once and browses it once", async () => {
      render(<TableTab tab={tab} />);
      await screen.findByText("Hello world");
      expect(mocked.describeTable).toHaveBeenCalledTimes(1);
      expect(mocked.browseTable).toHaveBeenCalledTimes(1);
    });

    it("sends the primary key with the very first browse of a tab opened with an ID filter", async () => {
      render(<TableTab tab={{ ...tab, filter: "3229" }} />);
      await screen.findByText("Hello world");
      expect(mocked.browseTable).toHaveBeenNthCalledWith(1, session.id, expect.objectContaining({ filter: "3229", primaryKey: "ID" }));
    });

    it("does not describe the table again when switching Data, Structure and Data", async () => {
      useStore.setState({ tabs: [tab] });
      const Live = () => <TableTab tab={useStore((s) => s.tabs[0]) as TableTabState} />;
      render(<Live />);
      await screen.findByText("Hello world");
      await userEvent.click(screen.getByRole("button", { name: "Structure" }));
      await screen.findByRole("heading", { name: "Columns" });
      await userEvent.click(screen.getByRole("button", { name: "Data" }));
      await screen.findByText("Hello world");
      expect(mocked.describeTable).toHaveBeenCalledTimes(1);
    });
  });

  describe("a column filter", () => {
    const Active = () => {
      const active = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
      return active?.kind === "table" ? <TableTab tab={active} /> : null;
    };
    const rowFilter = { kind: "columns" as const, sql: "`ID` = 7", label: "ID = 7" };

    beforeEach(() => {
      useStore.setState({ tabs: [], activeTabId: null });
      mocked.browseTable.mockResolvedValue(browsePage({ columnsFilter: rowFilter }));
    });

    it("requests the row by column equality and shows the filter Rust reports", async () => {
      useStore.getState().openTableTab("db", "wp_posts", "data", undefined, { preview: true, where: [{ column: "ID", value: "7" }] });
      render(<Active />);
      expect(await screen.findByText("ID = 7")).toBeInTheDocument();
      expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ table: "wp_posts", where: [{ column: "ID", value: "7" }] }));
    });

    it("passes a null value through as null", async () => {
      useStore.getState().openTableTab("db", "wp_posts", "data", undefined, { preview: true, where: [{ column: "post_parent", value: null }] });
      render(<Active />);
      await waitFor(() => expect(mocked.browseTable).toHaveBeenCalled());
      expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ where: [{ column: "post_parent", value: null }] }));
    });

    it("requests the table without the column filter once the chip is cleared", async () => {
      useStore.getState().openTableTab("db", "wp_posts", "data", undefined, { preview: true, where: [{ column: "ID", value: "7" }] });
      render(<Active />);
      await screen.findByText("ID = 7");
      mocked.browseTable.mockResolvedValue(browsePage());
      await userEvent.click(screen.getByRole("button", { name: "Clear column filter" }));
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ where: [] })));
      expect(screen.queryByText("ID = 7")).not.toBeInTheDocument();
    });
  });

  describe("paging", () => {
    const pageOf = (label: string, patch: Partial<BrowsePage> = {}): BrowsePage =>
      browsePage({
        result: resultSet({ rows: [[num("1"), text(`${label}-x`)], [num("2"), text(`${label}-y`)]] }),
        hasMore: true,
        limit: 2,
        ...patch,
      });
    const held = () => {
      let resolve!: (page: BrowsePage) => void;
      const promise = new Promise<BrowsePage>((r) => (resolve = r));
      return { promise, resolve };
    };

    it("shows the latest page when an earlier page's reply arrives last", async () => {
      const first = held();
      const second = held();
      mocked.browseTable.mockResolvedValueOnce(pageOf("p0")).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      render(<TableTab tab={tab} />);
      await screen.findByText("p0-x");

      await userEvent.click(screen.getByRole("button", { name: "Next page" }));
      await userEvent.click(screen.getByRole("button", { name: "Next page" }));
      await act(async () => second.resolve(pageOf("p4", { hasMore: false })));
      await act(async () => first.resolve(pageOf("p2")));

      expect(await screen.findByText("p4-x")).toBeInTheDocument();
      expect(screen.queryByText("p2-x")).not.toBeInTheDocument();
      expect(screen.getByText("5–6")).toBeInTheDocument();
    });

    it("advances by the page size Rust served, not by the rowLimit setting", async () => {
      mocked.browseTable.mockResolvedValue(pageOf("p0", { limit: 500 }));
      render(<TableTab tab={tab} />);
      await screen.findByText("p0-x");
      await userEvent.click(screen.getByRole("button", { name: "Next page" }));
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ offset: 500 })));
    });

    it("browses the first page of an unsorted table when the tab moves in place to another table", async () => {
      mocked.browseTable.mockResolvedValue(pageOf("p0"));
      const { rerender } = render(<TableTab tab={tab} />);
      await screen.findByText("p0-x");
      await userEvent.click(screen.getByRole("columnheader", { name: /post_title/ }));
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ orderBy: "post_title" })));
      await userEvent.click(screen.getByRole("button", { name: "Next page" }));
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ orderBy: "post_title", offset: 2 })));

      rerender(<TableTab tab={{ ...tab, table: "wp_users" }} />);

      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ table: "wp_users", orderBy: null, offset: 0 })));
    });

    it("sends one request with the first page when the filter changes on a later page", async () => {
      mocked.browseTable.mockResolvedValue(pageOf("p0"));
      const { rerender } = render(<TableTab tab={tab} />);
      await screen.findByText("p0-x");
      await userEvent.click(screen.getByRole("button", { name: "Next page" }));
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ offset: 2 })));
      mocked.browseTable.mockClear();

      rerender(<TableTab tab={{ ...tab, filter: "hello" }} />);

      await waitFor(() => expect(mocked.browseTable).toHaveBeenCalled());
      await screen.findByText("p0-x");
      expect(mocked.browseTable.mock.calls.map(([, request]) => [request.filter, request.offset])).toEqual([["hello", 0]]);
    });
  });

  describe("while the connection is lost", () => {
    const down = { state: "down", since: 1_700_000_000_000, error: "Connection refused", retryAt: 1_700_000_030_000 } as const;
    const notice = "Connection lost: can't load rows until it is back";

    beforeEach(async () => {
      mocked.browseTable.mockResolvedValue(browsePage({ hasMore: true }));
      render(
        <>
          <TableTab tab={tab} />
          <Toasts />
        </>,
      );
      await screen.findByText("Hello world");
      mocked.browseTable.mockClear();
      act(() => useStore.setState({ health: { s1: down } }));
    });

    it.each([
      ["Next page", () => userEvent.click(screen.getByRole("button", { name: "Next page" }))],
      ["a sort by a column header", () => userEvent.click(screen.getByRole("columnheader", { name: /post_title/ }))],
      ["Reload", () => userEvent.click(screen.getByRole("button", { name: "Reload" }))],
    ])("keeps the loaded rows and reads nothing on %s", async (_name, run) => {
      await run();

      expect(mocked.browseTable).not.toHaveBeenCalled();
      expect(screen.getByText("Hello world")).toBeInTheDocument();
      expect(await screen.findByText(notice)).toBeInTheDocument();
    });

    it("pages again once the connection is back", async () => {
      act(() => useStore.setState({ health: {} }));

      await userEvent.click(screen.getByRole("button", { name: "Next page" }));

      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ offset: 500 })));
    });
  });

  describe("editing", () => {
    it("reports an unavailable structure, opens no editor and disables Insert row", async () => {
      mocked.describeTable.mockRejectedValue({ kind: "database", message: "Table is locked", code: null });
      render(<TableTab tab={tab} />);
      expect(await screen.findByRole("alert")).toHaveTextContent(/Editing unavailable.*Table is locked/);
      await userEvent.dblClick(await screen.findByText("Hello world"));
      expect(screen.queryByLabelText("Edit cell")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Insert row" })).toBeDisabled();
    });

    it("offers Delete row when the primary key differs from the result column in case", async () => {
      mocked.describeTable.mockResolvedValue({
        ...structure,
        columns: [{ ...structure.columns[0], name: "id" }, structure.columns[1]],
        indexes: [{ name: "PRIMARY", unique: true, columns: ["id"] }],
        primaryKey: ["id"],
      });
      mocked.browseTable.mockResolvedValue(browsePage({ keys: [[{ column: "id", value: "1" }], [{ column: "id", value: "2" }]] }));
      render(<TableTab tab={tab} />);
      fireEvent.contextMenu(await screen.findByText("Hello world"));
      expect(screen.getByRole("menuitem", { name: /^Delete row/ })).toBeInTheDocument();
    });

    it("opens the row as an object from the row menu", async () => {
      mocked.browseTable.mockResolvedValue(browsePage({ keys: [[{ column: "ID", value: "1" }], [{ column: "ID", value: "2" }]] }));
      render(<TableTab tab={tab} />);
      fireEvent.contextMenu(await screen.findByText("Hello world"));
      await userEvent.click(screen.getByRole("menuitem", { name: /^Open as object/ }));
      expect(useStore.getState().tabs.at(-1)).toMatchObject({ kind: "object", address: { connection: "shop", target: { kind: "row", table: "wp_posts", key: "1" } } });
    });
  });

  describe("pending row marks", () => {
    const rowAt = (index: number) => screen.getAllByRole("gridcell")[index * 2].closest<HTMLElement>('[role="row"]')!;

    beforeEach(() => {
      mocked.browseTable.mockResolvedValue(browsePage({ keys: [[{ column: "ID", value: "1" }], [{ column: "ID", value: "2" }]] }));
    });

    it("marks only the deleted row until the plan is discarded", async () => {
      render(<TableTab tab={tab} />);
      fireEvent.contextMenu(await screen.findByText("Hello world"));
      await userEvent.click(screen.getByRole("menuitem", { name: /^Delete row/ }));
      await waitFor(() => expect(rowAt(0)).toHaveAttribute("data-pending-delete"));
      expect(rowAt(1)).not.toHaveAttribute("data-pending-delete");

      await act(() => useStore.getState().discardChange(useStore.getState().pending[0].id));
      expect(rowAt(0)).not.toHaveAttribute("data-pending-delete");
    });

    it("marks a duplicated row", async () => {
      render(<TableTab tab={tab} />);
      fireEvent.contextMenu(await screen.findByText("Hello world"));
      await userEvent.click(screen.getByRole("menuitem", { name: /^Duplicate row/ }));
      await waitFor(() => expect(rowAt(0)).toHaveAttribute("data-pending-duplicate"));
      expect(rowAt(1)).not.toHaveAttribute("data-pending-duplicate");
    });

    it("marks only the edited cell", async () => {
      render(<TableTab tab={tab} />);
      await userEvent.dblClick(await screen.findByText("Hello world"));
      const input = screen.getByLabelText("Edit cell");
      await userEvent.clear(input);
      await userEvent.type(input, "Hi{Enter}");
      await waitFor(() => expect(screen.getAllByRole("gridcell")[1]).toHaveAttribute("data-pending-edit"));
      expect(screen.getAllByRole("gridcell").filter((cell) => cell.hasAttribute("data-pending-edit"))).toHaveLength(1);
    });
  });

  describe("without matching rows", () => {
    const Live = () => <TableTab tab={useStore((s) => s.tabs[0]) as TableTabState} />;
    const showEmpty = (patch: Partial<TableTabState>) => {
      useStore.setState({ tabs: [{ ...tab, ...patch }] });
      mocked.browseTable.mockResolvedValue(browsePage({ result: resultSet({ rows: [], totalRows: 0 }) }));
      render(<Live />);
    };

    it("offers to clear the WHERE filter and applies an empty one", async () => {
      showEmpty({ filter: "post_type = 'nope'", filterMode: "sql" });
      expect(await screen.findByText(/No matching rows/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear column filter" })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Clear filter" }));
      expect((useStore.getState().tabs[0] as TableTabState).filter).toBeFalsy();
      await waitFor(() => expect(mocked.browseTable.mock.lastCall?.[1].filter).toBeFalsy());
    });

    it("offers to clear the column filter and browses without it", async () => {
      showEmpty({ where: [{ column: "post_type", value: "page" }] });
      expect(await screen.findByText(/No matching rows/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear filter" })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Clear column filter" }));
      expect(useStore.getState().tabs[0]).toMatchObject({ where: [] });
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ where: [] })));
    });

    it("does not claim a filter hides the rows when none is set", async () => {
      showEmpty({});
      await waitFor(() => expect(mocked.browseTable).toHaveBeenCalled());
      await screen.findByRole("grid");
      expect(screen.queryByText(/No matching rows/)).not.toBeInTheDocument();
    });
  });

  describe("value counts", () => {
    const pages = [{ column: "post_type", value: "page" }];
    const orders = tableTab({ table: "wp_wc_orders", where: pages });
    const statusPage = browsePage({
      table: "wp_wc_orders",
      result: resultSet({ columns: [{ name: "status", typeName: "VARCHAR", origin: null }], rows: [[text("wc-failed")]], totalRows: 1 }),
    });
    const counted = (raw: Cell, count: number): ValueCount => ({ value: value({ raw }), count });
    const Live = () => <TableTab tab={useStore((s) => s.tabs[0]) as TableTabState} />;

    async function showCounts() {
      useStore.setState({ tabs: [orders], activeTabId: orders.id });
      mocked.browseTable.mockResolvedValue(statusPage);
      render(<Live />);
      fireEvent.contextMenu(await screen.findByRole("columnheader", { name: /status/ }));
      await userEvent.click(await screen.findByRole("menuitem", { name: /^Value counts/ }));
    }
    const openCounts = async () => {
      await showCounts();
      return screen.findByRole("listbox", { name: "Values" });
    };

    it("counts the column inside the tab's filter and lists each value with its count", async () => {
      mocked.valueCounts.mockResolvedValue([counted(text("wc-completed"), 1200), counted(text("wc-failed"), 3)]);
      const list = await openCounts();

      expect(mocked.valueCounts).toHaveBeenCalledWith("s1", "db", "wp_wc_orders", "status", pages, 50);
      expect(within(list).getByRole("option", { name: /wc-completed/ })).toHaveTextContent("1,200");
      expect(within(list).getByRole("option", { name: /wc-failed/ })).toHaveTextContent("3");
    });

    it("adds a filter on the clicked value to the rows already filtered", async () => {
      mocked.valueCounts.mockResolvedValue([counted(text("wc-failed"), 3)]);
      const list = await openCounts();
      await userEvent.click(within(list).getByRole("option", { name: /wc-failed/ }));

      const filter = [...pages, { column: "status", value: "wc-failed" }];
      expect(useStore.getState().tabs[0]).toMatchObject({ where: filter });
      await waitFor(() => expect(mocked.browseTable).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ table: "wp_wc_orders", where: filter })));
      expect(screen.queryByRole("dialog", { name: /Value counts/ })).not.toBeInTheDocument();
    });

    it("filters on NULL when the NULL row is clicked", async () => {
      mocked.valueCounts.mockResolvedValue([counted({ t: "null" }, 5)]);
      const list = await openCounts();
      await userEvent.click(within(list).getByRole("option", { name: /NULL/ }));
      expect(useStore.getState().tabs[0]).toMatchObject({ where: [...pages, { column: "status", value: null }] });
    });

    it("disables binary and long values, which cannot filter", async () => {
      mocked.valueCounts.mockResolvedValue([
        counted({ t: "bytes", v: { len: 16, hexPreview: "deadbeef" } }, 2),
        counted({ t: "longText", v: { len: 9000, preview: "lorem ipsum" } }, 1),
      ]);
      const list = await openCounts();
      const options = within(list).getAllByRole("option");
      expect(options).toHaveLength(2);
      for (const option of options) {
        expect(option).toHaveAttribute("aria-disabled", "true");
        expect(option).toHaveAttribute("data-tooltip", "Binary and long values cannot filter");
        await userEvent.click(option);
      }
      expect(useStore.getState().tabs[0]).toMatchObject({ where: pages });
    });

    it("says so when the filtered table has no rows", async () => {
      mocked.valueCounts.mockResolvedValue([]);
      await showCounts();
      expect(await screen.findByText("No rows.")).toBeInTheDocument();
    });

    it("shows the error when counting fails", async () => {
      mocked.valueCounts.mockRejectedValue({ kind: "database", message: "Unknown column 'status'", code: "1054" });
      await showCounts();
      expect(await screen.findByText("Unknown column 'status'")).toBeInTheDocument();
    });
  });

  describe("live check", () => {
    const keys = [[{ column: "ID", value: "1" }], [{ column: "ID", value: "2" }]];
    const keyedPage = (id = 1) => browsePage({ keys, result: resultSet({ id }) });
    const request = { database: "db", table: "wp_posts", columns: ["ID", "post_title"], keys };
    const stored = { row: 1, hash: "h1", cells: [num("2"), text("Stored title")], changed: [1] };
    const tick = (ms = 4000) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const marked = () => screen.getAllByRole("gridcell").filter((c) => c.hasAttribute("data-db-change"));
    let focus: ReturnType<typeof vi.spyOn>;

    const open = async () => {
      render(<TableTab tab={tab} />);
      await screen.findByText("Hello world");
      await waitFor(() => expect(mocked.tableCheck).toHaveBeenCalledTimes(1));
    };
    const hashesPerCheck = (...checks: (string | null)[][]) => {
      for (const hashes of checks) mocked.tableCheck.mockResolvedValueOnce({ hashes });
    };
    const changedInDatabase = async () => {
      hashesPerCheck(["h0", "h0"], ["h0", "h1"]);
      mocked.tableCheckRows.mockResolvedValueOnce([stored]);
      await open();
      await tick();
      await screen.findByText("1 row changed in the database");
    };
    const stillOnce = async () => {
      await tick(12000);
      expect(mocked.tableCheck).toHaveBeenCalledTimes(1);
    };

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
      mocked.tableCheck.mockReset().mockImplementation(async (_s, req) => ({ hashes: req.keys.map(() => "h0") }));
      mocked.tableCheckRows.mockReset().mockResolvedValue([]);
      mocked.browseTable.mockResolvedValue(keyedPage());
    });

    afterEach(() => {
      focus.mockRestore();
      vi.useRealTimers();
    });

    describe("checking", () => {
      it("reads the shown rows by primary key right after the page loads and marks nothing", async () => {
        await open();
        expect(mocked.tableCheck).toHaveBeenCalledWith(session.id, request);
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(marked()).toHaveLength(0);
      });

      it("checks again every 4 seconds", async () => {
        await open();
        await tick(3900);
        expect(mocked.tableCheck).toHaveBeenCalledTimes(1);
        await tick(200);
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
        await tick(4000);
        expect(mocked.tableCheck).toHaveBeenCalledTimes(3);
      });

      it("does not check at all when the setting is off", async () => {
        connectedStore({ tabs: [tab], settings: { tableLiveCheck: false } });
        render(<TableTab tab={tab} />);
        await screen.findByText("Hello world");
        await tick(12000);
        expect(mocked.tableCheck).not.toHaveBeenCalled();
        expect(screen.queryByText(/live check/)).not.toBeInTheDocument();
      });
    });

    describe("pausing", () => {
      it("waits while another tab is active", async () => {
        useStore.setState({ tabs: [tab, queryTab()], activeTabId: "q1" });
        await open();
        await stillOnce();
      });

      it("resumes when the tab becomes active again", async () => {
        useStore.setState({ tabs: [tab, queryTab()], activeTabId: "q1" });
        await open();
        await stillOnce();
        act(() => useStore.setState({ activeTabId: tab.id }));
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
      });

      it("waits while the window is in the background and resumes on focus", async () => {
        await open();
        focus.mockReturnValue(false);
        act(() => void fireEvent.blur(window));
        await stillOnce();
        focus.mockReturnValue(true);
        act(() => void fireEvent.focus(window));
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
      });

      it("waits while a cell is being edited and resumes when the editor closes", async () => {
        await open();
        await userEvent.dblClick(screen.getByText("Hello world"));
        await screen.findByLabelText("Edit cell");
        await stillOnce();
        await userEvent.keyboard("{Escape}");
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
      });

      it("waits while a change to this table is pending, says so, and resumes after it is discarded", async () => {
        await open();
        act(() => useStore.setState({ pending: [pendingChange({ target: { database: "db", table: "wp_posts" } })] }));
        expect(screen.getByText("live check paused · pending changes")).toBeInTheDocument();
        await stillOnce();
        act(() => useStore.setState({ pending: [] }));
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(/live check paused/)).not.toBeInTheDocument();
      });

      it("waits while the connection is lost, says so, and resumes when it is back", async () => {
        await open();
        act(() => useStore.setState({ health: { s1: { state: "down", since: 1_700_000_000_000, error: "Connection refused", retryAt: 1_700_000_030_000 } } }));
        expect(screen.getByText("live check paused · connection lost")).toBeInTheDocument();
        await stillOnce();
        act(() => useStore.setState({ health: {} }));
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
        expect(screen.queryByText(/live check paused/)).not.toBeInTheDocument();
      });

      it("waits while an action plan without a table is pending", async () => {
        await open();
        act(() => useStore.setState({ pending: [pendingChange()] }));
        await stillOnce();
      });

      it("keeps checking while a change to another table is pending", async () => {
        await open();
        act(() => useStore.setState({ pending: [pendingChange({ target: { database: "db", table: "wp_options" } })] }));
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(2);
      });
    });

    describe("rows changed in the database", () => {
      it("counts a changed row in the bar and reads its stored values once", async () => {
        await changedInDatabase();
        expect(mocked.tableCheckRows).toHaveBeenCalledTimes(1);
        expect(mocked.tableCheckRows).toHaveBeenCalledWith(session.id, { database: "db", table: "wp_posts", columns: ["ID", "post_title"], resultId: 1, rows: [{ row: 1, key: keys[1], cells: [num("2"), { t: "null" }] }] });
        hashesPerCheck(["h0", "h1"]);
        await tick();
        expect(mocked.tableCheck).toHaveBeenCalledTimes(3);
        expect(mocked.tableCheckRows).toHaveBeenCalledTimes(1);
      });

      it("marks the changed cell and shows old → new while Alt is held over it", async () => {
        await changedInDatabase();
        expect(marked()).toHaveLength(1);
        fireEvent.mouseOver(marked()[0]);
        fireEvent.mouseEnter(marked()[0]);
        fireEvent.keyDown(window, { key: "Alt", altKey: true });
        expect(screen.getByRole("tooltip")).toHaveTextContent("post_title changed in the database");
        expect(screen.getByRole("tooltip")).toHaveTextContent("NULL → Stored title");
      });

      it("explains the Alt hover when a value is marked", async () => {
        await changedInDatabase();
        expect(screen.getByText("⌥ on a marked value shows old → new")).toBeInTheDocument();
      });

      it("counts a removed row without reading values", async () => {
        hashesPerCheck(["h0", "h0"], ["h0", null]);
        await open();
        await tick();
        expect(await screen.findByText("1 row removed from the database")).toBeInTheDocument();
        expect(screen.queryByText(/⌥ on a marked value/)).not.toBeInTheDocument();
        expect(mocked.tableCheckRows).not.toHaveBeenCalled();
      });

      it("drops the mark once the row is back as shown", async () => {
        await changedInDatabase();
        await tick();
        await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
        expect(marked()).toHaveLength(0);
      });

      it("reloads the page on Refresh and starts without marks", async () => {
        await changedInDatabase();
        mocked.browseTable.mockResolvedValue(keyedPage(2));
        await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
        await waitFor(() => expect(mocked.browseTable).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
        expect(marked()).toHaveLength(0);
        await waitFor(() => expect(mocked.tableCheck).toHaveBeenCalledTimes(3));
      });
    });

    describe("hints", () => {
      it("says there is no live check for a table without a primary key", async () => {
        mocked.describeTable.mockResolvedValue({ ...structure, primaryKey: [], indexes: [] });
        mocked.browseTable.mockResolvedValue(browsePage());
        render(<TableTab tab={tab} />);
        expect(await screen.findByText("no live check · no primary key")).toBeInTheDocument();
        await tick(12000);
        expect(mocked.tableCheck).not.toHaveBeenCalled();
      });

      it("says so when the primary key cannot be read as text", async () => {
        mocked.browseTable.mockResolvedValue(browsePage());
        render(<TableTab tab={tab} />);
        expect(await screen.findByText("no live check · the primary key is not readable as text")).toBeInTheDocument();
        expect(mocked.tableCheck).not.toHaveBeenCalled();
      });

      it("stops and names the failure when the check fails, until the page is reloaded", async () => {
        mocked.tableCheck.mockRejectedValueOnce({ kind: "database", message: "Lost connection", code: null });
        render(<TableTab tab={tab} />);
        const hint = await screen.findByText("live check stopped · Refresh to retry");
        expect(hint).toHaveAttribute("data-tooltip", "Lost connection");
        await stillOnce();
        mocked.browseTable.mockResolvedValue(keyedPage(2));
        await userEvent.click(screen.getByRole("button", { name: "Reload" }));
        await waitFor(() => expect(screen.queryByText(/live check stopped/)).not.toBeInTheDocument());
        await waitFor(() => expect(mocked.tableCheck).toHaveBeenCalledTimes(2));
      });
    });
  });

  describe("structure view", () => {
    const structureTab: TableTabState = { ...tab, view: "structure" };

    const profile: TableProfile = { table: "wp_posts", ruleName: "posts", columns: [], meta: [], referencedBy: [], entities: [], actions: [], icon: null, ddl: null };

    it("shows the DDL with a copy button when the table has a DDL", async () => {
      mocked.tableRules.mockResolvedValue({ ...profile, ddl: "CREATE TABLE wp_posts (...)" });
      render(<TableTab tab={structureTab} />);
      expect(await screen.findByRole("heading", { name: /DDL/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Copy DDL" })).toBeInTheDocument();
      expect(screen.getByText("CREATE TABLE wp_posts (...)")).toBeInTheDocument();
    });

    it("hides the DDL heading and copy button when the DDL is null", async () => {
      mocked.tableRules.mockResolvedValue(profile);
      render(<TableTab tab={structureTab} />);
      expect(await screen.findByRole("heading", { name: "Columns" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /DDL/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Copy DDL" })).not.toBeInTheDocument();
    });

    it("starts with a fresh structure view when the tab switches to another table", async () => {
      const columns = [{ column: { ...structure.columns[1], name: "post_author" }, primaryKey: false, indexes: [], kinds: [], references: [], styles: [] }];
      mocked.tableRules.mockResolvedValue({ ...profile, columns });
      const { rerender } = render(<TableTab tab={structureTab} />);
      const iconButton = await screen.findByRole("button", { name: "icon…" });
      await waitFor(() => expect(iconButton).toBeEnabled());
      await userEvent.click(await screen.findByRole("button", { name: "Column menu post_author" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Add value style…" }));
      expect(await screen.findByRole("dialog", { name: "new value style" })).toBeInTheDocument();

      rerender(<TableTab tab={{ ...structureTab, table: "wp_users", title: "wp_users" }} />);
      expect(await screen.findByRole("button", { name: "Column menu post_author" })).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "new value style" })).not.toBeInTheDocument();
    });
  });
});
