import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { WindowRoot } from "./WindowRoot";

const mocked = vi.mocked(api, true);

let broken = false;

function Child() {
  if (broken) throw new Error("kaboom");
  return (
    <>
      <p>All good</p>
      <div className="cm-editor">
        <span>SELECT 1</span>
      </div>
    </>
  );
}

const renderRoot = () =>
  render(
    <WindowRoot>
      <Child />
    </WindowRoot>,
  );

describe("WindowRoot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    broken = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  describe("a crashed page", () => {
    beforeEach(() => {
      broken = true;
    });

    it("shows the message, and says the log has the error and the connections are still open", () => {
      renderRoot();

      expect(screen.getByRole("alert")).toHaveTextContent("kaboom");
      expect(screen.getByText("The error was written to the log. Your connections are still open.")).toBeInTheDocument();
    });

    it("recovers with Try again", async () => {
      renderRoot();

      broken = false;
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));

      expect(screen.getByText("All good")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("sends the crash report to the log", () => {
      renderRoot();

      expect(mocked.logError).toHaveBeenCalledWith(expect.stringContaining("kaboom"));
    });

    it("opens the log folder from the crash screen", async () => {
      renderRoot();

      await userEvent.click(screen.getByRole("button", { name: "Open log folder" }));

      expect(mocked.openLogFolder).toHaveBeenCalled();
    });
  });

  it.each([
    ["a window error", () => new ErrorEvent("error", { message: "seed list unreadable" })],
    ["an unhandled rejection", () => Object.assign(new Event("unhandledrejection"), { reason: new Error("seed list unreadable") })],
  ])("shows an error toast for %s", async (_what, event) => {
    renderRoot();

    act(() => void window.dispatchEvent(event()));

    expect(await screen.findByRole("alert")).toHaveTextContent("seed list unreadable");
  });

  it.each([
    ["keeps the WebView's menu shut outside text", "All good", false],
    ["leaves the SQL editor its native menu", "SELECT 1", true],
  ])("%s", (_behavior, target, menuOpens) => {
    renderRoot();

    expect(fireEvent.contextMenu(screen.getByText(target))).toBe(menuOpens);
  });
});
