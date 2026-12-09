import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api, EMPTY_UI_STATE, type Address } from "../api";
import { formatAddress } from "../lib/address";
import { objectColumn } from "../lib/columns";
import { documentText } from "../lib/document";
import { useStore, type ObjectTab, type ProjectTab, type Tab, type TableTab } from "../state/store";
import { browsePage, connectedStore, queryTab, readoutTab, session, tableTab, text, value } from "../test/fixtures";
import { showTableIcons } from "../test/iconFixtures";
import { collectAnchors, findAnchor } from "../stage/anchors";
import { tabView } from "./tabViews";

const mocked = vi.mocked(api, true);

const rowAddress: Address = {
  connection: session.slug,
  database: "db",
  target: { kind: "row", table: "wp_posts", key: "7" },
  view: null,
  compare: null,
};

const objectTab = (patch: Partial<ObjectTab> = {}): ObjectTab => ({
  id: "o1",
  kind: "object",
  sessionId: session.id,
  title: "wp_posts #7",
  columns: [objectColumn(rowAddress)],
  active: 0,
  address: rowAddress,
  stacks: {},
  nav: { back: [], forward: [] },
  ...patch,
});

const projectTab: ProjectTab = {
  id: "p1",
  kind: "project",
  sessionId: session.id,
  title: "project",
  database: "shop",
  address: { connection: session.slug, database: "shop", target: { kind: "project" }, view: null, compare: null },
  form: null,
  nav: { back: [], forward: [] },
};

describe("table view", () => {
  const view = tabView(tableTab());

  it("names the table and the stage anchor by database and table", () => {
    const tab = tableTab({ database: "shop", table: "wp_posts" });
    expect(view.stage(tab)).toBe("tab:table:shop.wp_posts");
    expect(view.tooltip(tab)).toBe("shop.wp_posts");
  });

  it("lists column matches, the filter and the preview hint in the tooltip", () => {
    const tab = tableTab({
      database: "shop",
      table: "wp_postmeta",
      where: [
        { column: "post_id", value: "7" },
        { column: "meta_value", value: null },
      ],
      filter: "meta_key = 'x'",
      preview: true,
    });
    expect(view.tooltip(tab)).toBe("shop.wp_postmeta · post_id: 7 · meta_value: NULL · meta_key = 'x' · preview (double-click to keep)");
  });

  it("shows a filtered hint only for a typed filter", () => {
    const hint = (filter?: string) => render(<>{view.addressHint?.(tableTab({ filter }))}</>).container.textContent;
    expect(hint("post_status = 'draft'")).toBe("· filtered");
    expect(hint(undefined)).toBe("");
    expect(hint("")).toBe("");
  });
});

describe("value column", () => {
  const openColumn = value({ raw: text("a:1:{i:0;s:1:\"x\";}") });
  const withColumn = () => tableTab({ valueColumn: { kind: "value", value: openColumn, text: "x", database: "db" } });
  const separator = () => screen.getByRole("separator", { name: "Resize value column" });
  const renderPanel = (tab: TableTab) => {
    const Panel = tabView(tab).Panel;
    render(<Panel tab={tab} />);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
    window.innerWidth = 1600;
    mocked.describeTable.mockResolvedValue({ columns: [], indexes: [], primaryKey: [], foreignKeys: [], ddl: "" });
    mocked.browseTable.mockResolvedValue(browsePage());
  });

  it("offers a resize handle only while a value column is open", () => {
    renderPanel(tableTab());
    expect(screen.queryByRole("separator", { name: "Resize value column" })).not.toBeInTheDocument();
    cleanup();
    renderPanel(withColumn());
    expect(separator()).toBeInTheDocument();
  });

  it("marks the resize handle as the Stage anchor value-column:resize", () => {
    renderPanel(withColumn());
    expect(separator()).toHaveAttribute("data-stage", "value-column:resize");
    const layout = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 8, height: 100, top: 0, left: 0, right: 8, bottom: 100, toJSON: () => ({}) });
    try {
      expect(collectAnchors().find((a) => a.id === "value-column:resize")).toBeDefined();
      expect(findAnchor("value-column:resize")).toBe(separator());
    } finally {
      layout.mockRestore();
    }
  });

  it("widens the column with ArrowLeft and persists the width", async () => {
    renderPanel(withColumn());
    expect(separator()).toHaveAttribute("aria-valuenow", "576");
    fireEvent.keyDown(separator(), { key: "ArrowLeft" });
    expect(separator()).toHaveAttribute("aria-valuenow", "592");
    await waitFor(() => expect(mocked.setUiState).toHaveBeenLastCalledWith(session.identity, expect.objectContaining({ valueColumnWidth: 592 })), { timeout: 1500 });
  });

  it("starts at the stored width of the connection, no narrower than the minimum", () => {
    useStore.setState({ uiState: { [session.identity]: { ...EMPTY_UI_STATE, valueColumnWidth: 100 } } });
    renderPanel(withColumn());
    expect(separator()).toHaveAttribute("aria-valuenow", "280");
  });

  it("starts at a stored width within the limits unchanged", () => {
    useStore.setState({ uiState: { [session.identity]: { ...EMPTY_UI_STATE, valueColumnWidth: 700 } } });
    renderPanel(withColumn());
    expect(separator()).toHaveAttribute("aria-valuenow", "700");
  });

  it("returns to the default width on double-click and persists it", async () => {
    useStore.setState({ uiState: { [session.identity]: { ...EMPTY_UI_STATE, valueColumnWidth: 700 } } });
    renderPanel(withColumn());
    fireEvent.doubleClick(separator());
    expect(separator()).toHaveAttribute("aria-valuenow", "576");
    await waitFor(() => expect(mocked.setUiState).toHaveBeenLastCalledWith(session.identity, expect.objectContaining({ valueColumnWidth: 576 })), { timeout: 1500 });
  });
});

describe("object view", () => {
  it("anchors the stage id at the document of the first object column", () => {
    const first: Address = { ...rowAddress, target: { kind: "row", table: "wp_posts", key: "1" } };
    const tab = objectTab({ columns: [objectColumn(first), objectColumn(rowAddress)], active: 1 });
    expect(tabView(tab).stage(tab)).toBe(`tab:object:${documentText(first)}`);
  });

  it("uses the formatted address as tooltip, with the preview hint for a preview tab", () => {
    const plain = objectTab();
    const preview = objectTab({ preview: true });
    expect(tabView(plain).tooltip(plain)).toBe(formatAddress(rowAddress));
    expect(tabView(preview).tooltip(preview)).toBe(`${formatAddress(rowAddress)} · preview (double-click to keep)`);
  });
});

describe("tab icons", () => {
  const draw = (tab: Tab) => render(<>{tabView(tab).icon(tab)}</>).container;
  const icon = (container: HTMLElement) => container.querySelector("[data-icon]")?.getAttribute("data-icon") ?? null;

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore();
    showTableIcons({ wp_posts: "file-text" });
  });

  it("gives a table tab the icon of its table", () => {
    expect(icon(draw(tableTab({ table: "wp_posts" })))).toBe("file-text");
  });

  it("gives an object tab the icon of the table of its first column", () => {
    const other: Address = { ...rowAddress, target: { kind: "row", table: "wp_users", key: "1" } };
    expect(icon(draw(objectTab()))).toBe("file-text");
    expect(icon(draw(objectTab({ columns: [objectColumn(rowAddress), objectColumn(other)], active: 1 })))).toBe("file-text");
  });

  it.each([
    ["a table tab", () => tableTab({ table: "wp_options" })],
    ["an object tab", () => objectTab({ columns: [objectColumn({ ...rowAddress, target: { kind: "row", table: "wp_options", key: "1" } })] })],
  ])("gives %s the default table icon for a table without an icon", (_name, make) => {
    expect(icon(draw(make()))).toBe("table");
  });

  it("falls back to the file glyph for an object tab without a table", () => {
    const container = draw(objectTab({ columns: [objectColumn({ ...rowAddress, target: { kind: "query", id: "q" } })] }));
    expect(icon(container)).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("project and readout views", () => {
  it("anchor the stage id by database and use the formatted address as tooltip", () => {
    expect(tabView(projectTab).stage(projectTab)).toBe("tab:project:shop");
    expect(tabView(projectTab).tooltip(projectTab)).toBe(formatAddress(projectTab.address));

    const readout = readoutTab({ database: "shop" });
    expect(tabView(readout).stage(readout)).toBe("tab:readout:shop");
    expect(tabView(readout).tooltip(readout)).toBe(formatAddress(readout.address));
  });
});

describe("query view", () => {
  it("anchors the stage id by tab id and uses the title as tooltip", () => {
    const tab = queryTab({ id: "q9", title: "Slow orders" });
    expect(tabView(tab).stage(tab)).toBe("tab:query:q9");
    expect(tabView(tab).tooltip(tab)).toBe("Slow orders");
  });
});

describe("tabView", () => {
  it("resolves a tab to the view of its kind", () => {
    const table = tableTab({ database: "shop", table: "wp_posts" });
    const readout = readoutTab({ database: "shop" });
    expect(tabView(table).stage(table)).toBe("tab:table:shop.wp_posts");
    expect(tabView(readout).stage(readout)).toBe("tab:readout:shop");
  });

  it("gives only the query view a summary", () => {
    const tabs: Tab[] = [queryTab(), tableTab(), objectTab(), projectTab, readoutTab()];
    expect(tabs.filter((tab) => tabView(tab).Summary).map((tab) => tab.kind)).toEqual(["query"]);
  });
});
