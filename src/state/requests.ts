import { createErrorReporting, recordUsage } from "@burrow/ui";
import { api, toAppError } from "../api";
import { useStore } from "./store";

const reporting = createErrorReporting({ readError: toAppError, log: api.logError });

export const { reportUncaught } = reporting;

/**
 * Shows an error toast and returns the error; for a lost connection only a short note, as the toolbar offers
 * Retry. `context` goes to the log, so it names no table, value or address.
 */
export function fail(e: unknown, context: string) {
  const err = toAppError(e);
  if (err.kind === "connection_lost") {
    recordUsage({ event: "error", kind: err.kind });
    useStore.getState().toast("info", `${context}: connection lost`);
  } else reporting.showError(err, context);
  return err;
}
