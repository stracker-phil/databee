import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import App from "../App";
import { api } from "../api";
import { resetStore } from "../state/store";
import { connectedStore, session } from "../test/fixtures";

const mocked = vi.mocked(api, true);

/** jsdom's PointerEvent may drop coordinates, so these are MouseEvents with a pointer event's type. */
function pointer(handle: HTMLElement, type: "pointerdown" | "pointermove" | "pointerup", y: number) {
  fireEvent(handle, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientY: y }));
}

function drag(handle: HTMLElement, from: number, to: number) {
  pointer(handle, "pointerdown", from);
  pointer(handle, "pointermove", to);
  pointer(handle, "pointerup", to);
}

const persistedHeight = (height: number) =>
  vi.waitFor(() => expect(mocked.setUiState).toHaveBeenLastCalledWith(session.identity, expect.objectContaining({ sqlEditorHeight: height })), { timeout: 1500 });

describe("resizable panes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
    window.innerWidth = 1600;
    window.innerHeight = 1000;
  });

  it("resizes the SQL editor against the results, also with the keyboard", async () => {
    connectedStore();
    render(<App />);
    const handle = screen.getByRole("separator", { name: "Resize editor" });
    expect(handle).toHaveAttribute("aria-valuenow", "140");
    drag(handle, 300, 220);
    expect(handle).toHaveAttribute("aria-valuenow", "60");
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    await persistedHeight(76);
  });

  it("puts the SQL editor back to its default height on a double-click", async () => {
    connectedStore();
    render(<App />);
    const handle = screen.getByRole("separator", { name: "Resize editor" });
    drag(handle, 300, 220);
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(handle).toHaveAttribute("aria-valuenow", "76");
    fireEvent.doubleClick(handle);
    expect(handle).toHaveAttribute("aria-valuenow", "140");
    await persistedHeight(140);
  });
});
