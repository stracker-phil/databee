import type { ReactNode } from "react";
import { WindowRoot as BurrowWindowRoot } from "@burrow/ui";
import { api } from "../api";
import { reportUncaught } from "../state/store";

const TEXTS = {
  crash: { hint: "The error was written to the log. Your connections are still open.", openLog: "Open log folder" },
};

const logCrash = (report: string) => void api.logError(report).catch(() => {});
const openLog = () => void api.openLogFolder();

/** Burrow's window root for both windows: a crash goes to DataBee's log, and the SQL editor keeps its native menu. */
export function WindowRoot({ children }: { children: ReactNode }) {
  return (
    <BurrowWindowRoot onError={reportUncaught} onCrash={logCrash} onOpenLog={openLog} editable=".cm-editor" texts={TEXTS}>
      {children}
    </BurrowWindowRoot>
  );
}
