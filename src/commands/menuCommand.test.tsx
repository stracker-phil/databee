import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { Modal } from "../components/Modal";
import { useStore } from "../state/store";
import { connectedStore, queryTab, tableTab } from "../test/fixtures";
import { objectDocument } from "../test/objectFixtures";
import { renderWithHosts } from "../test/render";
import { installCommands, runMenuCommand } from "./index";

const mocked = vi.mocked(api, true);

describe("runMenuCommand", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.document.mockResolvedValue(objectDocument());
    connectedStore({ tabs: [queryTab({ saved: { id: "sq1", origin: { kind: "project" }, database: "db", pin: null } })] });
    installCommands();
  });

  it("runs the query variant of a shared item while a saved query tab is active", async () => {
    renderWithHosts(<></>);
    expect(runMenuCommand("object.snapshot")).toBe(true);
    expect(await screen.findByRole("dialog", { name: "Snapshot of Query 1" })).toBeInTheDocument();
  });

  it("runs the object variant of a shared item while an object tab is active", async () => {
    renderWithHosts(<></>);
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: "databee://shop/db/wp_wc_orders/4711", connection: null }]));
    expect(runMenuCommand("object.snapshot")).toBe(true);
    expect(await screen.findByRole("dialog", { name: "Snapshot of wp_wc_orders #4711" })).toBeInTheDocument();
  });

  it("runs a command by its own id", () => {
    expect(runMenuCommand("tabs.new")).toBe(true);
    expect(useStore.getState().tabs).toHaveLength(2);
  });

  it("does not run an item whose scope is not active", () => {
    useStore.setState({ tabs: [tableTab()], activeTabId: "t1" });
    expect(runMenuCommand("object.snapshot")).toBe(false);
    expect(useStore.getState().dialog).toBeNull();
  });

  it("does not run a command whose condition fails", () => {
    useStore.setState({ tabs: [queryTab()], activeTabId: "q1" });
    expect(runMenuCommand("object.snapshot")).toBe(false);
    expect(useStore.getState().dialog).toBeNull();
  });

  it("returns false for an unknown id", () => {
    expect(runMenuCommand("no.such.command")).toBe(false);
  });

  it("yields to an open sheet except for the commands that stay allowed", () => {
    render(
      <Modal onClose={() => {}} label="Sheet">
        <button>Apply</button>
      </Modal>,
    );
    expect(runMenuCommand("tabs.new")).toBe(false);
    expect(useStore.getState().tabs).toHaveLength(1);
    expect(runMenuCommand("view.zoomReset")).toBe(true);
  });
});
