import { setUsageRecorder, type UsageEvent } from "@burrow/ui";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", async (orig) => ({ ...(await orig<object>()), api: (await import("./test/apiMock")).createApiMock() }));

import App from "./App";
import { api } from "./api";
import { fail } from "./state/requests";
import { resetStore } from "./state/store";
import { connectedStore } from "./test/fixtures";

const mocked = vi.mocked(api, true);

describe("usage log", () => {
  let events: UsageEvent[];

  beforeEach(() => {
    vi.clearAllMocks();
    events = [];
    mocked.usageRecord.mockImplementation(async (event) => {
      events.push(event);
    });
    setUsageRecorder(api.usageRecord);
  });

  afterEach(() => setUsageRecorder(null));

  it("records the connect view when no session is open", async () => {
    resetStore();
    render(<App />);
    await screen.findByRole("heading", { name: "New connection" });
    expect(events).toContainEqual({ event: "view", route: "connect" });
  });

  it("records a command run by its key as via key", async () => {
    connectedStore();
    render(<App />);
    await screen.findByText("wp_options");
    await userEvent.keyboard("{Meta>}t{/Meta}");
    expect(events).toContainEqual({ event: "command", id: "tabs.new", via: "key" });
  });

  it("records the same command chosen in the palette as via palette", async () => {
    connectedStore();
    render(<App />);
    await screen.findByText("wp_options");
    await userEvent.keyboard("{Meta>}k{/Meta}");
    await userEvent.type(await screen.findByLabelText("Search everything"), "New query tab");
    await userEvent.click(await screen.findByRole("option", { name: /New query tab/ }));
    expect(events).toContainEqual({ event: "command", id: "tabs.new", via: "palette" });
    expect(events).not.toContainEqual({ event: "command", id: "tabs.new", via: "key" });
  });

  it("records a failing request as an error event with its kind", () => {
    resetStore();
    act(() => {
      fail({ kind: "password_required", message: "A password is required", code: null }, "Connect");
    });
    expect(events).toContainEqual({ event: "error", kind: "password_required" });
  });
});
