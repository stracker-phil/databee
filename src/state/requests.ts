import { createRequestHelpers, recordUsage } from "@burrow/ui";
import { toAppError } from "../api";
import { useStore } from "./store";

const helpers = createRequestHelpers({
  messageOf: (e) => toAppError(e).message,
  report: (text) => useStore.getState().toast("error", text),
});

/**
 * Shows an error toast (which also logs it) and returns the error. A call refused because the connection is
 * lost gets a short note instead: the toolbar already says why and offers Retry.
 */
export function fail(e: unknown, context: string) {
  const err = toAppError(e);
  recordUsage({ event: "error", kind: err.kind });
  if (err.kind === "connection_lost") useStore.getState().toast("info", `${context}: connection lost`);
  else helpers.fail(err, context);
  return err;
}
