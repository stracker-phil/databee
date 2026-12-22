import { shownToasts } from "@burrow/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api } from "../../api";
import { resetStore, useStore } from "../store";

const mocked = vi.mocked(api, true);
const store = () => useStore.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const saved = (patch: object) => expect.objectContaining(patch);

/** What macOS does to a window that closes or an app that quits. */
const hideBy = {
  visibilitychange: () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  },
  pagehide: () => void window.dispatchEvent(new Event("pagehide")),
};

describe("saving the view state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resetStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("saves the latest state 500 ms after the last change", async () => {
    store().setPaneSize("debounced", "sqlEditorHeight", 100);
    await wait(400);
    store().setPaneSize("debounced", "sqlEditorHeight", 200);
    await wait(499);
    expect(mocked.setUiState).not.toHaveBeenCalled();

    await wait(1);

    expect(mocked.setUiState).toHaveBeenLastCalledWith("debounced", saved({ sqlEditorHeight: 200 }));
  });

  it.each(["visibilitychange", "pagehide"] as const)("saves a waiting change at once on %s", async (event) => {
    store().setPaneSize(`hidden-by-${event}`, "sqlEditorHeight", 120);

    hideBy[event]();
    await wait(0);

    expect(mocked.setUiState).toHaveBeenCalledWith(`hidden-by-${event}`, saved({ sqlEditorHeight: 120 }));
  });

  it("saves the changes of two connections", async () => {
    store().setPaneSize("shop", "sqlEditorHeight", 130);
    store().setPaneSize("blog", "valueColumnWidth", 500);

    await wait(500);

    expect(mocked.setUiState).toHaveBeenCalledWith("shop", saved({ sqlEditorHeight: 130 }));
    expect(mocked.setUiState).toHaveBeenCalledWith("blog", saved({ valueColumnWidth: 500 }));
  });

  it("shows an error toast when saving fails", async () => {
    mocked.setUiState.mockRejectedValueOnce({ kind: "io", message: "disk full", code: null });
    store().setPaneSize("failing", "sqlEditorHeight", 140);

    await wait(500);

    expect(shownToasts()).toEqual([expect.objectContaining({ kind: "error", message: "Could not save view state: disk full" })]);
  });
});
