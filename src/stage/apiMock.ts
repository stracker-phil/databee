import { createEventHub, mockApi } from "@burrow/ui/testing";
import type { stageApi } from "./api";
import type { StageActRequest, StageSettings, StageStatus } from "./types";

const status: StageStatus = {
  enabled: true,
  running: true,
  error: null,
  url: "http://127.0.0.1:27184/v1/stage",
  registerCommand: "stage register http://127.0.0.1:27184/v1/stage --token token-123",
  lastRequest: null,
};

const settings: StageSettings = { enabled: true, port: 27184, token: "token-123" };

/** Rust's Stage events by their Tauri names; `collect` and `info` carry the request id, as the handlers receive it. */
interface StageEvents {
  "stage:collect": string;
  "stage:info": string;
  "stage:act": StageActRequest;
}

/** Emit what Rust would send, e.g. `stageEvents.emit("stage:collect", "c1")`. */
export const stageEvents = createEventHub<StageEvents>();

/** A `stageApi` where every call resolves to a valid default; override per test with mockResolvedValue. */
export function createStageApiMock() {
  return mockApi<typeof stageApi>({
    status: async () => status,
    settings: async () => settings,
    updateSettings: async (s) => s,
    newToken: async () => ({ ...settings, token: "token-new" }),
    onCollect: stageEvents.on("stage:collect"),
    onInfo: stageEvents.on("stage:info"),
    onAct: stageEvents.on("stage:act"),
    anchors: async () => undefined,
    done: async () => undefined,
    info: async () => undefined,
  });
}
