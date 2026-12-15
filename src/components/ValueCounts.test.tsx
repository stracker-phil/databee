import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { text, value } from "../test/fixtures";
import { renderWithHosts as render } from "../test/render";
import { ValueCountsPopover, type ValueCountsTarget } from "./ValueCounts";

const mocked = vi.mocked(api, true);

const target: ValueCountsTarget = { sessionId: "s1", database: "db", table: "wp_wc_orders", column: "status", equals: [], x: 10, y: 10 };
const dialogName = "Value counts of wp_wc_orders.status";

describe("ValueCountsPopover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.valueCounts.mockResolvedValue([{ value: value({ raw: text("wc-failed") }), count: 3 }]);
  });

  afterEach(() => {
    document.documentElement.style.removeProperty("--motion-base");
    vi.useRealTimers();
  });

  it("shows the dialog for a target and passes the target and clicked value to onPick", async () => {
    const onPick = vi.fn();
    render(<ValueCountsPopover target={target} onPick={onPick} onClose={() => {}} />);

    expect(screen.getByRole("dialog", { name: dialogName })).toBeInTheDocument();
    const list = await screen.findByRole("listbox", { name: "Values" });
    await userEvent.click(within(list).getByRole("option", { name: /wc-failed/ }));

    expect(onPick).toHaveBeenCalledWith(target, "wc-failed");
  });

  it("lists the counted values with their counts as options", async () => {
    render(<ValueCountsPopover target={target} onPick={() => {}} onClose={() => {}} />);
    const option = await screen.findByRole("option", { name: /wc-failed/ });
    expect(option).toHaveTextContent("3");
  });

  it("asks to close on Escape", async () => {
    const onClose = vi.fn();
    render(<ValueCountsPopover target={target} onPick={() => {}} onClose={onClose} />);
    await screen.findByRole("option", { name: /wc-failed/ });
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing without a target", () => {
    render(<ValueCountsPopover target={null} onPick={() => {}} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("removes the dialog at once when the target turns null without a motion duration", () => {
    const { rerender } = render(<ValueCountsPopover target={target} onPick={() => {}} onClose={() => {}} />);
    rerender(<ValueCountsPopover target={null} onPick={() => {}} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the dialog inert while it fades out, then removes it", async () => {
    document.documentElement.style.setProperty("--motion-base", "150ms");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { rerender } = render(<ValueCountsPopover target={target} onPick={() => {}} onClose={() => {}} />);
    rerender(<ValueCountsPopover target={null} onPick={() => {}} onClose={() => {}} />);

    const dialog = screen.getByRole("dialog", { name: dialogName, hidden: true });
    expect(dialog).toHaveAttribute("inert");
    expect(dialog).toHaveAttribute("data-leaving");

    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  });
});
