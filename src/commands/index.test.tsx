import { handlePageKeydown, MenuHost, openMenu, useBindingLabel } from "@burrow/ui";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { Modal } from "../components/Modal";
import { useStore } from "../state/store";
import { connectedStore, queryTab } from "../test/fixtures";
import { installCommands } from "./index";

const mocked = vi.mocked(api, true);

const rebind = (keybindings: Record<string, string>) => act(() => useStore.setState({ keybindings }));

describe("handlePageKeydown with a command bound to a key that activates controls", () => {
  const tabCount = () => useStore.getState().tabs.length;

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab()] });
    useStore.setState({ keybindings: {} });
    installCommands();
    window.addEventListener("keydown", handlePageKeydown, true);
  });

  afterEach(() => {
    window.removeEventListener("keydown", handlePageKeydown, true);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("runs the command on %s while the focus is on no control", async (binding, keys) => {
    rebind({ "tabs.new": binding });
    await userEvent.keyboard(keys);
    expect(tabCount()).toBe(2);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("clicks the focused button on %s instead of running the command", async (binding, keys) => {
    rebind({ "tabs.new": binding });
    const onClick = vi.fn();
    render(<button onClick={onClick}>Apply</button>);
    screen.getByRole("button", { name: "Apply" }).focus();
    await userEvent.keyboard(keys);
    expect(onClick).toHaveBeenCalled();
    expect(tabCount()).toBe(1);
  });

  it("leaves the default of the key alone when a focused link takes it", () => {
    rebind({ "tabs.new": "Enter" });
    render(<a href="https://example.com/docs">Docs</a>);
    const link = screen.getByRole("link", { name: "Docs" });
    link.focus();
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(tabCount()).toBe(1);
  });

  it("still runs the command on ⇧↩ while a button has the focus", async () => {
    rebind({ "tabs.new": "Shift+Enter" });
    render(<button>Apply</button>);
    screen.getByRole("button", { name: "Apply" }).focus();
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(tabCount()).toBe(2);
  });
});

describe("handlePageKeydown while a sheet is open without a store dialog", () => {
  const tabCount = () => useStore.getState().tabs.length;

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab()] });
    useStore.setState({ keybindings: {} });
    installCommands();
    window.addEventListener("keydown", handlePageKeydown, true);
  });

  afterEach(() => {
    window.removeEventListener("keydown", handlePageKeydown, true);
  });

  it("runs a window command once no sheet is open", () => {
    fireEvent.keyDown(document.body, { key: "w", metaKey: true });
    expect(tabCount()).toBe(0);
  });

  it("does not run a window command while a sheet is open", () => {
    const { unmount } = render(
      <Modal onClose={() => {}} label="Sheet">
        <button>Apply</button>
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Apply" }), { key: "w", metaKey: true });
    expect(tabCount()).toBe(1);

    unmount();
    fireEvent.keyDown(document.body, { key: "w", metaKey: true });
    expect(tabCount()).toBe(0);
  });

  it("still runs the commands a dialog allows", () => {
    render(
      <Modal onClose={() => {}} label="Sheet">
        <button>Apply</button>
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Apply" }), { key: "?", shiftKey: true });
    expect(useStore.getState().dialog?.type).toBe("shortcuts");
  });

  it("runs nothing for a key that ends an IME composition", () => {
    fireEvent.keyDown(document.body, { key: "w", metaKey: true, isComposing: true });
    expect(tabCount()).toBe(1);
  });
});

describe("handlePageKeydown with held keys and an open menu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab()] });
    useStore.setState({ keybindings: {} });
    installCommands();
    window.addEventListener("keydown", handlePageKeydown, true);
  });

  afterEach(() => {
    window.removeEventListener("keydown", handlePageKeydown, true);
  });

  it("runs a repeatable command again while its key is held", () => {
    fireEvent.keyDown(document.body, { key: "=", metaKey: true, repeat: true });
    expect(mocked.runCommand).toHaveBeenCalledWith("view.zoomIn");
  });

  it("runs a command that is not repeatable on the first press but not while the key is held", () => {
    fireEvent.keyDown(document.body, { key: "t", metaKey: true, repeat: true });
    expect(useStore.getState().tabs).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: "t", metaKey: true });
    expect(useStore.getState().tabs).toHaveLength(2);
  });

  it("runs no command for a key pressed while a menu is open", () => {
    render(<MenuHost />);
    act(() => openMenu([{ text: "Item" }], { x: 10, y: 10 }, "Actions"));
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Item" }), { key: "t", metaKey: true });
    expect(useStore.getState().tabs).toHaveLength(1);
  });
});

describe("the label of a rebound command", () => {
  function Label({ id }: { id: string }) {
    return <kbd>{useBindingLabel(id)}</kbd>;
  }

  beforeEach(() => {
    connectedStore({ tabs: [queryTab()] });
    useStore.setState({ keybindings: {} });
    installCommands();
  });

  it("shows the default binding as macOS writes it", () => {
    render(<Label id="tabs.new" />);
    expect(screen.getByText("⌘T")).toBeInTheDocument();
  });

  it.each([
    ["Alt+Enter", "⌥↩"],
    ["Mod+Shift+K", "⇧⌘K"],
    ["Space", "Space"],
  ])("shows %s as %s once the store rebinds the command", (binding, label) => {
    render(<Label id="tabs.new" />);
    rebind({ "tabs.new": binding });
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
