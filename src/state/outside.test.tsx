import { act } from "@testing-library/react";
import { shownToasts } from "@burrow/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api, type SavedEntry } from "../api";
import { address, formatAddress } from "../lib/address";
import { connectedStore } from "../test/fixtures";
import { activeObject } from "../test/objectFixtures";
import { session } from "../test/session";
import { useStore } from "./store";

const mocked = vi.mocked(api, true);

describe("handleLaunchEvents open", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
  });

  it("opens the address the launch names", async () => {
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: "databee://shop/db/wp_wc_orders/4711", connection: null }]));
    expect(formatAddress(activeObject().address)).toBe("databee://shop/db/wp_wc_orders/4711");
  });

  it("toasts the reason when the address names a connection that is not open", async () => {
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: "databee://ghost/db/wp_posts", connection: null }]));
    expect(useStore.getState().tabs).toEqual([]);
    expect(shownToasts()).toEqual([expect.objectContaining({ kind: "error", message: "Could not open the address: No open connection is named ghost" })]);
    expect(mocked.document).not.toHaveBeenCalled();
  });
});

describe("opening a saved query", () => {
  const entry: SavedEntry = { id: "stale-sessions", title: "Stale sessions", sql: "DELETE FROM wp_options WHERE option_name LIKE '_transient_%'", pin: null, origin: { kind: "project" }, readOnly: false };
  const queryAddress = formatAddress(address("shop", "db", { kind: "query", id: entry.id }));

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
    mocked.savedQueries.mockResolvedValue([entry]);
  });

  it("opens a query tab with the SQL but does not run it when another process opens it", async () => {
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: queryAddress, connection: null }]));
    const { tabs, activeTabId } = useStore.getState();
    expect(tabs.find((t) => t.id === activeTabId)).toEqual(expect.objectContaining({ kind: "query", sql: entry.sql }));
    expect(mocked.execute).not.toHaveBeenCalled();
  });

  it("runs it at once when it is opened from within the app", async () => {
    await act(() => useStore.getState().openAddress(queryAddress));
    await vi.waitFor(() => expect(mocked.execute).toHaveBeenCalledWith("s1", entry.sql, false));
  });
});

describe("handleLaunchEvents connect followed by open", () => {
  const connect = {
    type: "connect",
    requestId: "r1",
    spec: session.spec,
    hasPassword: false,
    savePassword: false,
  } as const;
  const open = { type: "open", address: "databee://shop/db/wp_wc_orders/4711", connection: null } as const;

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
  });

  it("opens the address once the connect succeeded", async () => {
    mocked.connect.mockResolvedValue(session);
    await act(() => useStore.getState().handleLaunchEvents([connect, open]));
    expect(formatAddress(activeObject().address)).toBe("databee://shop/db/wp_wc_orders/4711");
  });

  it("shows the password dialog and skips the open when the connect needs a password", async () => {
    mocked.connect.mockRejectedValue({ kind: "password_required", message: "A password is required", code: null });
    await act(() => useStore.getState().handleLaunchEvents([connect, open]));
    expect(useStore.getState().dialog).toEqual(expect.objectContaining({ type: "password", spec: session.spec }));
    expect(useStore.getState().tabs).toEqual([]);
    expect(shownToasts()).toEqual([]);
  });

  it("toasts an error event", async () => {
    await act(() => useStore.getState().handleLaunchEvents([{ type: "error", message: "Bad launch request" }]));
    expect(shownToasts()).toEqual([expect.objectContaining({ kind: "error", message: "Bad launch request" })]);
  });
});
