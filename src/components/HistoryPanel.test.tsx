import { shownToasts } from "@burrow/ui";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api, type HistoryEntry } from "../api";
import { useStore } from "../state/store";
import { connectedStore, session } from "../test/fixtures";
import { renderWithHosts as render } from "../test/render";
import { HistoryPanel } from "./HistoryPanel";

const mocked = vi.mocked(api, true);
const account = "root@127.0.0.1:32768";

const entry = (sql: string): HistoryEntry => ({ account, database: "db", sql, truncated: false, executedAt: new Date().toISOString(), elapsedMs: 3, error: null });

const list = () => screen.getByRole("listbox", { name: "Query history" });
const option = (sql: string) => screen.getByRole("option", { name: new RegExp(sql) });
const selected = () => screen.queryAllByRole("option", { selected: true }).map((o) => o.querySelector(".sql")?.textContent);
const openedSql = () => useStore.getState().tabs.flatMap((tab) => (tab.kind === "query" ? [tab.sql] : []));

async function show() {
  render(<HistoryPanel />);
  await screen.findByRole("listbox", { name: "Query history" });
}

describe("HistoryPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectedStore({ tabs: [] });
    mocked.listHistory.mockImplementation(async () => [entry("SELECT 1"), entry("SELECT 2"), entry("SELECT 3")]);
  });

  it("lists the queries run on the session's server", async () => {
    await show();
    expect(mocked.listHistory).toHaveBeenCalledWith(account);
    expect(within(list()).getAllByRole("option")).toHaveLength(3);
    expect(screen.getByText("3 queries")).toBeInTheDocument();
  });

  it("says where queries will appear and disables Clear history while there are none", async () => {
    mocked.listHistory.mockResolvedValue([]);
    render(<HistoryPanel />);
    expect(await screen.findByText("Queries you run on this server appear here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear history" })).toBeDisabled();
  });

  it("shows why the history could not be loaded", async () => {
    mocked.listHistory.mockRejectedValue({ kind: "io", message: "history is unreadable", code: null });
    render(<HistoryPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the history: history is unreadable");
  });

  describe("selecting and opening", () => {
    it("only selects an entry on click", async () => {
      await show();
      await userEvent.click(option("SELECT 2"));
      expect(selected()).toEqual(["SELECT 2"]);
      expect(openedSql()).toEqual([]);
    });

    it("moves the selection with the arrow keys and stops at both ends", async () => {
      await show();
      await userEvent.click(option("SELECT 1"));
      await userEvent.keyboard("{ArrowUp}");
      expect(selected()).toEqual(["SELECT 1"]);
      await userEvent.keyboard("{ArrowDown}");
      expect(selected()).toEqual(["SELECT 2"]);
      await userEvent.keyboard("{ArrowDown}{ArrowDown}");
      expect(selected()).toEqual(["SELECT 3"]);
    });

    it("opens the selected query in a new tab on Return", async () => {
      await show();
      await userEvent.click(option("SELECT 2"));
      await userEvent.keyboard("{Enter}");
      expect(openedSql()).toEqual(["SELECT 2"]);
      expect(useStore.getState().tabs.at(-1)!.sessionId).toBe(session.id);
    });

    it("opens nothing on Return without a selection", async () => {
      await show();
      act(() => list().focus());
      await userEvent.keyboard("{Enter}");
      expect(openedSql()).toEqual([]);
    });

    it("opens a query on double-click", async () => {
      await show();
      await userEvent.dblClick(option("SELECT 3"));
      expect(openedSql()).toEqual(["SELECT 3"]);
    });

    it("drops the selection when the history is reloaded", async () => {
      await show();
      await userEvent.click(option("SELECT 2"));
      act(() => useStore.setState((s) => ({ historyVersion: s.historyVersion + 1 })));
      await waitFor(() => expect(selected()).toEqual([]));
      expect(within(list()).getAllByRole("option")).toHaveLength(3);
    });
  });

  describe("clearing", () => {
    async function ask() {
      await show();
      await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
      return within(await screen.findByRole("alertdialog", { name: "Clear the query history?" }));
    }

    it("keeps the history when the question is cancelled", async () => {
      const question = await ask();
      await userEvent.click(question.getByRole("button", { name: "Cancel" }));
      expect(mocked.clearHistory).not.toHaveBeenCalled();
      expect(within(list()).getAllByRole("option")).toHaveLength(3);
    });

    it("clears the server's history and reloads once confirmed", async () => {
      const question = await ask();
      mocked.listHistory.mockResolvedValue([]);
      await userEvent.click(question.getByRole("button", { name: "Clear history" }));
      expect(mocked.clearHistory).toHaveBeenCalledWith(account);
      expect(await screen.findByText("Queries you run on this server appear here.")).toBeInTheDocument();
    });

    it("toasts and keeps the list when clearing fails", async () => {
      mocked.clearHistory.mockRejectedValueOnce({ kind: "io", message: "disk is full", code: null });
      const question = await ask();
      await userEvent.click(question.getByRole("button", { name: "Clear history" }));
      await waitFor(() => expect(shownToasts().at(-1)?.message).toContain("Could not clear history: disk is full"));
      expect(within(list()).getAllByRole("option")).toHaveLength(3);
    });
  });
});
