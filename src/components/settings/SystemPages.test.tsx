import { Toasts, type StatusRow } from "@burrow/ui";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), api: (await import("../../test/apiMock")).createApiMock() }));

import { api, LOG_LEVELS, type AppStatus } from "../../api";
import { resetStore } from "../../state/store";
import { renderWithHosts as render } from "../../test/render";
import { settings } from "../../test/settings";
import { capitalize } from "./form";
import { SettingsWindow } from "./SettingsWindow";

const mocked = vi.mocked(api, true);

const buildRows = (kind: "Debug" | "Release"): StatusRow[] => [
  { label: "Version", value: "1.2.0", tone: "info", anchor: "status-version" },
  kind === "Debug"
    ? { label: "Kind", value: "Debug", tone: "info", anchor: "status-kind", description: "The separate debug app, on demo data." }
    : { label: "Kind", value: "Release", tone: "info", anchor: "status-kind" },
];

const status = ({ kind = "Debug", connections = [], ...patch }: Partial<AppStatus> & { kind?: "Debug" | "Release"; connections?: StatusRow[] } = {}): AppStatus => ({
  groups: [
    { title: "Build", rows: buildRows(kind) },
    { title: "Open connections", rows: connections },
  ],
  version: "1.2.0",
  dataFolder: "~/Library/Application Support/com.example.databee",
  logFolder: "~/Library/Logs/com.example.databee",
  logLevel: "info",
  logLevelFromCli: false,
  ...patch,
});

const connection = (patch: Partial<StatusRow> = {}): StatusRow => ({
  label: "shop · wp",
  description: "root@db.example.com · 11.4.2-MariaDB",
  value: "Connected",
  tone: "ok",
  anchor: "status-connections",
  ...patch,
});

const renderPage = (id: "status" | "about") =>
  render(
    <>
      <SettingsWindow request={{ id }} onOpen={() => {}} />
      <Toasts />
    </>,
  );

describe("Status page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore({ settings: settings() });
    mocked.appStatus.mockResolvedValue(status());
  });

  describe("build", () => {
    it("shows the version and the kind of build from the app status", async () => {
      renderPage("status");
      expect(await screen.findByText("1.2.0")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Debug" })).toBeInTheDocument();
      expect(screen.getByText("The separate debug app, on demo data.")).toBeInTheDocument();
    });

    it("shows a release build without the debug note", async () => {
      mocked.appStatus.mockResolvedValue(status({ kind: "Release" }));
      renderPage("status");
      expect(await screen.findByText("Release")).toBeInTheDocument();
      expect(screen.queryByText("The separate debug app, on demo data.")).not.toBeInTheDocument();
    });
  });

  describe("copying a value", () => {
    it("copies the value on a click and says what was copied", async () => {
      renderPage("status");
      await userEvent.click(await screen.findByRole("button", { name: "1.2.0" }));
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("1.2.0");
      expect(await screen.findByText("Copied Version")).toBeInTheDocument();
    });
  });

  describe("open connections", () => {
    it("says so when no connection is open", async () => {
      renderPage("status");
      expect(await screen.findByText("No open connections.")).toBeInTheDocument();
    });

    it("marks each connection's health with its tone's icon", async () => {
      mocked.appStatus.mockResolvedValue(
        status({ connections: [connection(), connection({ label: "blog", value: "Down: connection refused", tone: "error" })] }),
      );
      renderPage("status");
      await screen.findByText("shop · wp");
      const group = within(screen.getByRole("region", { name: "Open connections" }));
      expect(group.getByRole("img", { name: "OK" })).toBeInTheDocument();
      expect(group.getByRole("img", { name: "Error" })).toBeInTheDocument();
    });

    it("lists each connection with its server and health as Rust reports them", async () => {
      mocked.appStatus.mockResolvedValue(
        status({
          connections: [
            connection(),
            connection({ label: "blog", description: "root@127.0.0.1 · 8.4.0", value: "Down: connection refused", tone: "error" }),
            connection({ label: "cart · wp", description: "app@db.example.com · 11.4.2-MariaDB", value: "Reconnecting…", tone: "warning" }),
          ],
        }),
      );
      renderPage("status");
      await screen.findByText("shop · wp");
      const group = within(screen.getByRole("region", { name: "Open connections" }));
      expect(group.getByText("shop · wp")).toBeInTheDocument();
      expect(group.getByText("root@db.example.com · 11.4.2-MariaDB")).toBeInTheDocument();
      expect(group.getByText("Connected")).toBeInTheDocument();
      expect(group.getByText("blog")).toBeInTheDocument();
      expect(group.getByText("Down: connection refused")).toBeInTheDocument();
      expect(group.getByText("Reconnecting…")).toBeInTheDocument();
      expect(group.queryByText("No open connections.")).not.toBeInTheDocument();
    });

    it("reads the status again on Refresh", async () => {
      renderPage("status");
      await screen.findByText("No open connections.");
      mocked.appStatus.mockResolvedValue(status({ connections: [connection()] }));
      const group = within(screen.getByRole("region", { name: "Open connections" }));
      expect(group.getByText("Reads their health again.")).toBeInTheDocument();
      await userEvent.click(group.getByRole("button", { name: "Refresh" }));
      expect(await screen.findByText("Connected")).toBeInTheDocument();
      expect(screen.queryByText("No open connections.")).not.toBeInTheDocument();
    });
  });

  describe("log level", () => {
    const openMenu = async () => {
      await userEvent.click(screen.getByLabelText("Log level"));
      return screen.getByRole("menu", { name: "Log level" });
    };

    it("shows the saved level on the pop-up button", () => {
      resetStore({ settings: settings({ logLevel: "warn" }) });
      renderPage("status");
      expect(screen.getByLabelText("Log level")).toHaveTextContent("Warn");
    });

    it("lists every level with the saved one checked", async () => {
      renderPage("status");
      const items = within(await openMenu()).getAllByRole("menuitemradio");
      expect(items.map((i) => i.textContent)).toEqual(LOG_LEVELS.map(capitalize));
      expect(items.filter((i) => i.getAttribute("aria-checked") === "true").map((i) => i.textContent)).toEqual(["Info"]);
    });

    it("saves the chosen level in the settings", async () => {
      renderPage("status");
      await userEvent.click(within(await openMenu()).getByRole("menuitemradio", { name: "Debug" }));
      expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ logLevel: "debug" }));
    });

    it("warns that trace logging records SQL", () => {
      resetStore({ settings: settings({ logLevel: "trace" }) });
      renderPage("status");
      expect(screen.getByText(/Trace logs include the SQL text of every query/)).toBeInTheDocument();
    });

    it("does not give the trace warning for another level", () => {
      renderPage("status");
      expect(screen.queryByText(/include the SQL text/)).not.toBeInTheDocument();
    });

    it("notes the level in effect when --log-level sets it for this run", async () => {
      mocked.appStatus.mockResolvedValue(status({ logLevel: "debug", logLevelFromCli: true }));
      renderPage("status");
      expect(await screen.findByText(/This run uses debug from --log-level\./)).toBeInTheDocument();
    });

    it("leaves out the --log-level note otherwise", async () => {
      renderPage("status");
      await screen.findByText("1.2.0");
      expect(screen.queryByText(/--log-level/)).not.toBeInTheDocument();
    });
  });
});

describe("Status page usage log", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore({ settings: settings() });
    mocked.appStatus.mockResolvedValue(status());
  });

  it("shows the Record usage switch on when the setting is on", () => {
    renderPage("status");
    expect(screen.getByRole("switch", { name: "Record usage" })).toBeChecked();
  });

  it("shows the Record usage switch off when the setting is off", () => {
    resetStore({ settings: settings({ recordUsage: false }) });
    renderPage("status");
    expect(screen.getByRole("switch", { name: "Record usage" })).not.toBeChecked();
  });

  it("saves recordUsage false when the switch is turned off", async () => {
    renderPage("status");
    await userEvent.click(screen.getByRole("switch", { name: "Record usage" }));
    expect(mocked.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ recordUsage: false }));
  });

  it("runs Show Usage Log as the command help.showUsageLog", async () => {
    renderPage("status");
    await userEvent.click(screen.getByRole("button", { name: "Show Usage Log" }));
    expect(mocked.runCommand).toHaveBeenCalledWith("help.showUsageLog");
  });
});

describe("About page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore({ settings: settings() });
    mocked.appStatus.mockResolvedValue(status());
  });

  it("shows the app's name, the version, the data folder's path and the license", async () => {
    renderPage("about");
    expect(await screen.findByText("1.2.0")).toBeInTheDocument();
    expect(screen.getByText("DataBee")).toBeInTheDocument();
    expect(screen.getByText("~/Library/Application Support/com.example.databee")).toBeInTheDocument();
    expect(screen.getByText("MIT")).toBeInTheDocument();
  });

  it("shows the log folder's path", async () => {
    renderPage("about");
    expect(await screen.findByText("~/Library/Logs/com.example.databee")).toBeInTheDocument();
    expect(screen.getByText("Logs")).toBeInTheDocument();
  });

  it.each([
    ["Show Data Folder", "help.showDataFolder"],
    ["Open Log Folder", "help.openLogFolder"],
  ])("runs %s as the command %s", async (button, command) => {
    renderPage("about");
    await userEvent.click(screen.getByRole("button", { name: button }));
    expect(mocked.runCommand).toHaveBeenCalledWith(command);
  });

  it("opens the source code in the browser", async () => {
    renderPage("about");
    await userEvent.click(screen.getByRole("button", { name: "Open in Browser" }));
    expect(mocked.openUrl).toHaveBeenCalledWith("https://github.com/stracker-phil/databee");
  });
});
