import { askedConfirmation, askedPrompt, confirm, prompt, type PromptQuestion, type Question } from "@burrow/ui";

type Anchored = "attributes" | "cancelAttributes" | "actionAttributes";

/** Stage's `dialog` anchor on the sheet and `dialog:cancel` / `dialog:confirm` on its buttons. */
const stageAnchors = (kind: "confirm" | "prompt") => ({
  attributes: { "data-stage": "dialog", "data-stage-dialog": kind },
  cancelAttributes: { "data-stage": "dialog:cancel" },
  actionAttributes: { "data-stage": "dialog:confirm" },
});

/** Burrow's `confirm()` with Stage's anchors. */
export const askConfirm = (question: Omit<Question, Anchored>) => confirm({ ...question, ...stageAnchors("confirm") });

/** Burrow's `prompt()` with the same anchors. */
export const askPrompt = (question: Omit<PromptQuestion, Anchored>) => prompt({ ...question, ...stageAnchors("prompt") });

/** The kind of question open in this window, for Stage's state. */
export const openQuestion = (): "confirm" | "prompt" | null => (askedConfirmation() ? "confirm" : askedPrompt() ? "prompt" : null);
