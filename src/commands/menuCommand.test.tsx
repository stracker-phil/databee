import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { Modal } from "../components/Modal";
import { useStore } from "../state/store";
import { connectedStore, queryTab, tableTab } from "../test/fixtures";
import { objectDocument } from "../test/objectFixtures";
import { renderWithHosts } from "../test/render";
import { installCommands, runNamedCommand } from "./index";

const mocked = vi.mocked(api, true);

describe("runNamedCommand", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.document.mockResolvedValue(objectDocument());
    connectedStore({ tabs: [queryTab({ saved: { id: "sq1", origin: { kind: "project" }, database: "db", pin: null } })] });
    installCommands();
  });

  it("runs the query variant of a shared item while a saved query tab is active", async () => {
    renderWithHosts(<></>);
    expect(runNamedCommand("object.snapshot")).toBe(true);
    expect(await screen.findByRole("dialog", { name: "Snapshot of Query 1" })).toBeInTheDocument();
  });

  it("runs the object variant of a shared item while an object tab is active", async () => {
    renderWithHosts(<></>);
    await act(() => useStore.getState().handleLaunchEvents([{ type: "open", address: "databee://shop/db/wp_wc_orders/4711", connection: null }]));
    expect(runNamedCommand("object.snapshot")).toBe(true);
    expect(await screen.findByRole("dialog", { name: "Snapshot of wp_wc_orders #4711" })).toBeInTheDocument();
  });

  it("runs a command by its own id", () => {
    expect(runNamedCommand("tabs.new")).toBe(true);
    expect(useStore.getState().tabs).toHaveLength(2);
  });

  it("does not run an item whose scope is not active", () => {
    useStore.setState({ tabs: [tableTab()], activeTabId: "t1" });
    expect(runNamedCommand("object.snapshot")).toBe(false);
    expect(useStore.getState().dialog).toBeNull();
  });

  it("does not run a command whose condition fails", () => {
    useStore.setState({ tabs: [queryTab()], activeTabId: "q1" });
    expect(runNamedCommand("object.snapshot")).toBe(false);
    expect(useStore.getState().dialog).toBeNull();
  });

  it("returns false for an unknown id", () => {
    expect(runNamedCommand("no.such.command")).toBe(false);
  });

  describe("while a sheet is open", () => {
    beforeEach(() => {
      render(
        <Modal onClose={() => {}} label="Sheet">
          <button>Apply</button>
        </Modal>,
      );
    });

    it("does not run an ordinary command for a menu click", () => {
      expect(runNamedCommand("tabs.new")).toBe(false);
      expect(useStore.getState().tabs).toHaveLength(1);
    });

    it("runs a command that is allowed above overlays for a menu click", () => {
      expect(runNamedCommand("view.zoomReset")).toBe(true);
      expect(mocked.runCommand).toHaveBeenCalledWith("view.zoomReset");
    });

    it("runs an ordinary command when asked to run above overlays", () => {
      expect(runNamedCommand("tabs.new", { aboveOverlays: true })).toBe(true);
      expect(useStore.getState().tabs).toHaveLength(2);
    });

    it("runs a command allowed above overlays when asked to run above overlays", () => {
      expect(runNamedCommand("view.zoomReset", { aboveOverlays: true })).toBe(true);
      expect(mocked.runCommand).toHaveBeenCalledWith("view.zoomReset");
    });
  });
});
