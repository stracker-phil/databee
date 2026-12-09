import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { shownToasts } from "@burrow/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api, type SavedEntry } from "../api";
import { Dialogs } from "../components/Dialogs";
import { address, formatAddress } from "../lib/address";
import { connectedStore } from "../test/fixtures";
import { renderWithHosts } from "../test/render";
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
    expect(shownToasts()).toEqual([expect.objectContaining({ kind: "error", message: "No open connection is named ghost" })]);
    expect(mocked.document).not.toHaveBeenCalled();
  });
});

describe("opening a saved query", () => {
  const entry: SavedEntry = { id: "stale-sessions", title: "Stale sessions", sql: "DELETE FROM wp_options WHERE option_name LIKE '_transient_%'", pin: null, origin: { kind: "project" }, readOnly: false };
  const queryAddress = formatAddress(address("shop", "db", { kind: "query", id: entry.id }));
  const confirmation = { kind: "confirmation_required", message: "This statement needs confirmation", code: null, reason: "DELETE removes rows" };

  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
    mocked.savedQueries.mockResolvedValue([entry]);
  });

  it("runs it as asked from outside when another process opens it", async () => {
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: queryAddress, connection: null }]));
    await vi.waitFor(() => expect(mocked.execute).toHaveBeenCalledWith("s1", entry.sql, false, true));
  });

  it("runs it as asked from inside when it is opened from within the app", async () => {
    await act(() => useStore.getState().openAddress(queryAddress));
    await vi.waitFor(() => expect(mocked.execute).toHaveBeenCalledWith("s1", entry.sql, false, false));
  });

  it("asks \"Run this query?\" when the server wants confirmation and runs it once confirmed", async () => {
    mocked.execute.mockRejectedValueOnce(confirmation);
    renderWithHosts(<Dialogs />);
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: queryAddress, connection: null }]));

    const dialog = await screen.findByRole("alertdialog", { name: "Run this query?" });
    expect(dialog).toHaveTextContent("DELETE removes rows");
    await userEvent.click(within(dialog).getByRole("button", { name: "Run anyway" }));

    expect(mocked.execute).toHaveBeenLastCalledWith("s1", entry.sql, true, true);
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
