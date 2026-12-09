import type { ReactNode } from "react";
import { ErrorBoundary as BurrowErrorBoundary } from "@burrow/ui";
import { api } from "../api";

const TEXTS = { hint: "The error was written to the log. Your connections are still open.", openLog: "Open log folder" };

const logCrash = (report: string) => void api.logError(report).catch(() => {});
const openLog = () => void api.openLogFolder();

/** Burrow's crash screen, writing the crash to DataBee's log and offering its folder. */
export function ErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <BurrowErrorBoundary onCrash={logCrash} onOpenLog={openLog} texts={TEXTS}>
      {children}
    </BurrowErrorBoundary>
  );
}
