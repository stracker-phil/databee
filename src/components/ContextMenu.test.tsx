import { MenuHost } from "@burrow/ui";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installCommands } from "../commands";
import { useStore } from "../state/store";
import { connectedStore, queryTab, tableTab } from "../test/fixtures";
import { type MenuEntry, showContextMenu } from "./ContextMenu";

const renderMenu = (items: MenuEntry[]) => {
  render(<MenuHost />);
  act(() => showContextMenu({ x: 10, y: 10 }, items));
};

describe("showContextMenu", () => {
  it("runs the clicked item's action and closes", async () => {
    const open = vi.fn();
    const remove = vi.fn();
    renderMenu([
      { label: "Open", action: open },
      { label: "Remove", action: remove },
    ]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    expect(remove).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("renders two items with the same label and runs the one that was clicked", async () => {
    const first = vi.fn();
    const second = vi.fn();
    renderMenu([
      { label: "Copy", action: first },
      "separator",
      { label: "Copy", action: second },
    ]);
    const copies = screen.getAllByRole("menuitem", { name: "Copy" });
    expect(copies).toHaveLength(2);
    await userEvent.click(copies[1]);
    expect(second).toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
  });

  it("does not run a disabled item and shows its tooltip", async () => {
    const action = vi.fn();
    renderMenu([{ label: "Paste", action, disabled: true, title: "Nothing to paste" }]);
    const item = screen.getByRole("menuitem", { name: "Paste" });
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).toHaveAttribute("title", "Nothing to paste");
    await userEvent.click(item);
    expect(action).not.toHaveBeenCalled();
  });

  it("shows an item's detail as a second line", () => {
    renderMenu([{ label: "Rename", action: () => {}, detail: "Changes the table alias" }]);
    expect(screen.getByRole("menuitem", { name: /Rename/ })).toHaveTextContent("Changes the table alias");
  });

  it("opens at the pointer of a context-menu event and suppresses the native menu", () => {
    function Area() {
      return (
        <div role="note" onContextMenu={(e) => showContextMenu(e, [{ label: "Copy", action: () => {} }])}>
          Cell
        </div>
      );
    }
    render(
      <>
        <Area />
        <MenuHost />
      </>,
    );
    const notPrevented = fireEvent.contextMenu(screen.getByRole("note"), { clientX: 5, clientY: 6 });
    expect(notPrevented).toBe(false);
    expect(screen.getByRole("menuitem", { name: "Copy" })).toBeInTheDocument();
  });

  describe("command keys", () => {
    const items: MenuEntry[] = [{ label: "Delete row", action: () => {}, command: "row.delete" }];

    beforeEach(installCommands);

    it("shows the key of the item's command while its scope is active", () => {
      connectedStore({ tabs: [tableTab()] });
      renderMenu(items);
      const item = screen.getByRole("menuitem", { name: "Delete row" });
      expect(item).toHaveTextContent("⌘⌫");
      expect(item).toHaveAttribute("aria-keyshortcuts", "Meta+Backspace");
    });

    it("shows the user's rebinding", () => {
      connectedStore({ tabs: [tableTab()] });
      useStore.setState({ keybindings: { "row.delete": "Mod+Shift+X" } });
      renderMenu(items);
      const item = screen.getByRole("menuitem", { name: "Delete row" });
      expect(item).toHaveTextContent("⇧⌘X");
      expect(item).toHaveAttribute("aria-keyshortcuts", "Shift+Meta+X");
    });

    it("shows no key while the command's scope is inactive", () => {
      connectedStore({ tabs: [queryTab()] });
      renderMenu(items);
      const item = screen.getByRole("menuitem", { name: "Delete row" });
      expect(item).not.toHaveTextContent("⌘");
      expect(item).not.toHaveAttribute("aria-keyshortcuts");
    });
  });
});
