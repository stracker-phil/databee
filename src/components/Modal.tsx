import { createContext, useContext } from "react";
import { Modal as BurrowModal, type ModalProps } from "@burrow/ui";

/** True inside a sheet that is fading out after it closed; its host keeps it mounted (`usePresentValue`). */
export const LeavingSheet = createContext(false);

interface Props extends Omit<ModalProps, "attributes" | "leaving"> {
  /** Exposes the sheet as its own window to Stage (src/stage/anchors.ts). */
  stageWindow?: string;
}

/** Burrow's sheet with Stage's anchor (`dialog`, or `<window>:sheet`), fading out while `LeavingSheet` says so. */
export function Modal({ stageWindow, ...props }: Props) {
  const leaving = useContext(LeavingSheet);
  const attributes: Record<`data-${string}`, string> = {};
  if (!leaving) attributes["data-stage"] = stageWindow ? `${stageWindow}:sheet` : "dialog";
  if (stageWindow && !leaving) attributes["data-stage-window"] = stageWindow;
  return <BurrowModal {...props} leaving={leaving} attributes={attributes} />;
}
