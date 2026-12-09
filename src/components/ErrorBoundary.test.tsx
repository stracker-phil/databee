import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../test/apiMock")).createApiMock() }));

import { api } from "../api";
import { ErrorBoundary } from "./ErrorBoundary";

const mocked = vi.mocked(api, true);

let broken = true;

function Child() {
  if (broken) throw new Error("kaboom");
  return <p>All good</p>;
}

const renderBroken = () =>
  render(
    <ErrorBoundary>
      <Child />
    </ErrorBoundary>,
  );

describe("ErrorBoundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    broken = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the message, and says the log has the error and the connections are still open", () => {
    renderBroken();

    expect(screen.getByRole("alert")).toHaveTextContent("kaboom");
    expect(screen.getByText("The error was written to the log. Your connections are still open.")).toBeInTheDocument();
  });

  it("recovers with Try again", async () => {
    renderBroken();

    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByText("All good")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends the crash report to the log", () => {
    renderBroken();

    expect(mocked.logError).toHaveBeenCalledWith(expect.stringContaining("kaboom"));
  });

  it("opens the log folder from the crash screen", async () => {
    renderBroken();

    await userEvent.click(screen.getByRole("button", { name: "Open log folder" }));

    expect(mocked.openLogFolder).toHaveBeenCalled();
  });
});
