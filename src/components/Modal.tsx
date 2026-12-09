import { Modal as BurrowModal, type ModalProps } from "@burrow/ui";

interface Props extends Omit<ModalProps, "attributes"> {
  /** Exposes the sheet as its own window to Stage (src/stage/anchors.ts). */
  stageWindow?: string;
}

/** Burrow's sheet with Stage's anchor (`dialog`, or `<window>:sheet`). */
export function Modal({ stageWindow, ...props }: Props) {
  const attributes: Record<`data-${string}`, string> = { "data-stage": stageWindow ? `${stageWindow}:sheet` : "dialog" };
  if (stageWindow) attributes["data-stage-window"] = stageWindow;
  return <BurrowModal {...props} attributes={attributes} />;
}
