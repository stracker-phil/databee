import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { Modal } from "../components/Modal";
import { useStore } from "../state/store";
import { connectedStore, queryTab } from "../test/fixtures";
import { clearCommands, handleKeydown, installCommands, setOverrides } from "./index";

describe("handleKeydown with a command bound to a key that activates controls", () => {
  const tabCount = () => useStore.getState().tabs.length;

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab()] });
    installCommands();
    window.addEventListener("keydown", handleKeydown, true);
  });

  afterEach(() => {
    window.removeEventListener("keydown", handleKeydown, true);
    clearCommands();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("runs the command on %s while the focus is on no control", async (binding, keys) => {
    setOverrides({ "tabs.new": binding });
    await userEvent.keyboard(keys);
    expect(tabCount()).toBe(2);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("clicks the focused button on %s instead of running the command", async (binding, keys) => {
    setOverrides({ "tabs.new": binding });
    const onClick = vi.fn();
    render(<button onClick={onClick}>Apply</button>);
    screen.getByRole("button", { name: "Apply" }).focus();
    await userEvent.keyboard(keys);
    expect(onClick).toHaveBeenCalled();
    expect(tabCount()).toBe(1);
  });

  it("leaves the default of the key alone when a focused link takes it", () => {
    setOverrides({ "tabs.new": "Enter" });
    render(<a href="https://example.com/docs">Docs</a>);
    const link = screen.getByRole("link", { name: "Docs" });
    link.focus();
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(tabCount()).toBe(1);
  });

  it("still runs the command on ⇧Enter while a button has the focus", async () => {
    setOverrides({ "tabs.new": "Shift+Enter" });
    render(<button>Apply</button>);
    screen.getByRole("button", { name: "Apply" }).focus();
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(tabCount()).toBe(2);
  });
});

describe("handleKeydown while a sheet is open without a store dialog", () => {
  const tabCount = () => useStore.getState().tabs.length;

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [queryTab()] });
    installCommands();
    window.addEventListener("keydown", handleKeydown, true);
  });

  afterEach(() => {
    window.removeEventListener("keydown", handleKeydown, true);
    clearCommands();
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
