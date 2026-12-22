import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { installCommands } from "../commands";
import { useStore, type TableTab } from "../state/store";
import { connectedStore, queryTab, tableTab } from "../test/fixtures";
import { TabBar, TabPanels } from "./Tabs";

const tabNamed = (title: RegExp) => screen.getByRole("tab", { name: title });

describe("TabPanels empty state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
    installCommands();
  });

  it("says no tab is open and hints at the default shortcut for a new query tab", () => {
    render(<TabPanels />);
    expect(screen.getByText("No open tabs")).toBeInTheDocument();
    expect(screen.getByText(/press ⌘T for a new query/)).toBeInTheDocument();
  });

  it("follows a rebinding of tabs.new", async () => {
    render(<TabPanels />);
    act(() => useStore.setState({ keybindings: { "tabs.new": "Mod+Shift+N" } }));
    expect(screen.getByText(/press ⇧⌘N for a new query/)).toBeInTheDocument();
  });

  it("points at the plus button when tabs.new is unbound", async () => {
    render(<TabPanels />);
    act(() => useStore.setState({ keybindings: { "tabs.new": null } }));
    expect(screen.getByText(/click \+ for a new query/)).toBeInTheDocument();
  });
});

describe("TabBar", () => {
  const previewTab: TableTab = tableTab({ preview: true });

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab({ id: "q1", title: "Query 1" }), queryTab({ id: "q2", title: "Query 2" })] });
    installCommands();
  });

  it("closes a tab on middle-click", () => {
    render(<TabBar />);
    fireEvent(tabNamed(/Query 2/), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(screen.queryByRole("tab", { name: /Query 2/ })).not.toBeInTheDocument();
    expect(tabNamed(/Query 1/)).toBeInTheDocument();
  });

  it("keeps a tab open when another mouse button is released on it", () => {
    render(<TabBar />);
    fireEvent(tabNamed(/Query 2/), new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(tabNamed(/Query 2/)).toBeInTheDocument();
  });

  it("marks a preview tab and keeps it on double-click", async () => {
    useStore.setState({ tabs: [previewTab], activeTabId: previewTab.id });
    render(<TabBar />);
    expect(tabNamed(/wp_posts/)).toHaveAttribute("data-tooltip", expect.stringContaining("preview (double-click to keep)"));
    await userEvent.dblClick(tabNamed(/wp_posts/));
    expect(tabNamed(/wp_posts/)).toHaveAttribute("data-tooltip", "db.wp_posts");
  });

  it("makes only the active tab reachable with Tab", () => {
    render(<TabBar />);
    expect(tabNamed(/Query 1/)).toHaveAttribute("tabindex", "0");
    expect(tabNamed(/Query 2/)).toHaveAttribute("tabindex", "-1");
  });

  it("activates and focuses the next tab on ArrowRight", async () => {
    render(<TabBar />);
    await userEvent.tab();
    expect(tabNamed(/Query 1/)).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(tabNamed(/Query 2/)).toHaveAttribute("aria-selected", "true");
    expect(tabNamed(/Query 2/)).toHaveFocus();
    expect(tabNamed(/Query 2/)).toHaveAttribute("tabindex", "0");
  });

  describe("when the tabs overflow the bar", () => {
    const BAR_WIDTH = 200;
    const TAB_WIDTH = 100;
    let rects: MockInstance<() => DOMRect>;
    let matches: MockInstance<(selectors: string) => boolean>;
    let hovered: Element | null;

    beforeEach(() => {
      hovered = null;
      const originalMatches = Element.prototype.matches;
      matches = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selectors: string) {
        return selectors === ":hover" ? this === hovered : originalMatches.call(this, selectors);
      });
      connectedStore({ tabs: [1, 2, 3, 4].map((n) => queryTab({ id: `q${n}`, title: `Query ${n}` })) });
      const original = HTMLElement.prototype.getBoundingClientRect;
      rects = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const bar = this.closest<HTMLElement>('[role="tablist"]');
        if (this === bar) return new DOMRect(0, 0, BAR_WIDTH, 30);
        const index = bar ? Array.from(bar.querySelectorAll('[role="tab"]')).indexOf(this) : -1;
        if (index < 0) return original.call(this);
        return new DOMRect(index * TAB_WIDTH - bar!.scrollLeft, 0, TAB_WIDTH, 30);
      });
    });

    afterEach(() => {
      rects.mockRestore();
      matches.mockRestore();
    });

    it("keeps the scroll position when the activated tab right of the visible part is under the pointer", async () => {
      render(<TabBar />);
      hovered = tabNamed(/Query 4/);
      await userEvent.click(hovered);
      expect(screen.getByRole("tablist").scrollLeft).toBe(0);
    });

    it("scrolls until the right edge of an activated tab right of the visible part meets the bar's", async () => {
      render(<TabBar />);
      await userEvent.click(tabNamed(/Query 4/));
      expect(screen.getByRole("tablist").scrollLeft).toBe(4 * TAB_WIDTH - BAR_WIDTH);
    });

    it("scrolls until the left edge of an activated tab left of the visible part meets the bar's", async () => {
      render(<TabBar />);
      screen.getByRole("tablist").scrollLeft = 250;
      await userEvent.click(tabNamed(/Query 2/));
      expect(screen.getByRole("tablist").scrollLeft).toBe(TAB_WIDTH);
    });

    it("leaves the scroll position alone when the activated tab is already visible", async () => {
      render(<TabBar />);
      screen.getByRole("tablist").scrollLeft = 50;
      await userEvent.click(tabNamed(/Query 2/));
      expect(screen.getByRole("tablist").scrollLeft).toBe(50);
    });
  });

  describe("with tabs of two sessions", () => {
    beforeEach(() => {
      connectedStore({
        tabs: [queryTab({ id: "q1", title: "Query 1" }), queryTab({ id: "q2", title: "Blog query", sessionId: "s2" }), queryTab({ id: "q3", title: "Query 3" })],
      });
    });

    it("activates a tab of the same session after closing the active one", async () => {
      render(<TabBar />);
      await userEvent.click(screen.getByRole("button", { name: "Close Query 1" }));
      expect(tabNamed(/Query 3/)).toHaveAttribute("aria-selected", "true");
    });

    it("activates no tab when the closed one was the last of its session", async () => {
      connectedStore({ tabs: [queryTab({ id: "q1", title: "Query 1" }), queryTab({ id: "q2", title: "Blog query", sessionId: "s2" })] });
      render(<TabBar />);
      await userEvent.click(screen.getByRole("button", { name: "Close Query 1" }));
      expect(useStore.getState().activeTabId).toBeNull();
    });
  });
});
